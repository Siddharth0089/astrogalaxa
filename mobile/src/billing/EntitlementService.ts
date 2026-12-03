import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { setAdFreeUser } from "../ads/adConfig";
import type { BillingEntitlements } from "../types";

export interface EntitlementStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
}

const STORAGE_PREFIX = "astro_galaxa_entitlements_v1:";

export const DEFAULT_ENTITLEMENTS: BillingEntitlements = {
  creditsBalance: 0,
  isPremium: false,
  premiumExpiresAt: null,
  premiumProductId: null,
  premiumBasePlanId: null,
  unlockedReports: [],
  isAdFreeUser: false,
  aiDailyLimit: 5,
  freeLimits: {
    tarotDailySpreadUsed: false,
    kundliDailyMatchUsed: 0,
    kundliDailyMatchLimit: 2,
  },
};

export type EntitlementsFetcher = () => Promise<BillingEntitlements>;

type Listener = (snapshot: BillingEntitlements) => void;

export function normalizeEntitlements(
  raw?: Partial<BillingEntitlements> | null,
): BillingEntitlements {
  const isPremium = Boolean(raw?.isPremium);
  const isAdFreeUser = Boolean(raw?.isAdFreeUser ?? isPremium);
  return {
    creditsBalance: Math.max(0, Number(raw?.creditsBalance ?? 0) || 0),
    isPremium,
    premiumExpiresAt: raw?.premiumExpiresAt ?? null,
    premiumProductId: raw?.premiumProductId ?? null,
    premiumBasePlanId: raw?.premiumBasePlanId ?? null,
    unlockedReports: Array.isArray(raw?.unlockedReports)
      ? raw.unlockedReports.filter((item): item is string => typeof item === "string")
      : [],
    isAdFreeUser,
    aiDailyLimit: Math.max(1, Number(raw?.aiDailyLimit ?? (isPremium ? 50 : 5)) || 5),
    freeLimits: raw?.freeLimits,
    dailyUsage: raw?.dailyUsage,
  };
}

export class EntitlementService {
  private readonly storage: EntitlementStorage;
  private fetcher: EntitlementsFetcher | null;
  private readonly listeners = new Set<Listener>();
  private userScope = "default";
  private snapshot: BillingEntitlements = { ...DEFAULT_ENTITLEMENTS };
  private refreshPromise: Promise<BillingEntitlements> | null = null;

  constructor(options?: {
    storage?: EntitlementStorage;
    fetcher?: EntitlementsFetcher | null;
  }) {
    this.storage = options?.storage ?? AsyncStorage;
    this.fetcher = options?.fetcher ?? null;
  }

  setBackendFetcher(fetcher: EntitlementsFetcher | null): void {
    this.fetcher = fetcher;
  }

  private getStorageKey(scope: string): string {
    return `${STORAGE_PREFIX}${scope || "default"}`;
  }

  getUserScope(): string {
    return this.userScope;
  }

  getSnapshot(): BillingEntitlements {
    return this.snapshot;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private commit(next: BillingEntitlements): void {
    this.snapshot = next;
    // Direct Phase 1 hook: hide Banner/Interstitials & skip Rewarded ads immediately when premium is active.
    setAdFreeUser(Boolean(next.isPremium || next.isAdFreeUser));
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  async hydrate(userScope = "default"): Promise<BillingEntitlements> {
    this.userScope = userScope || "default";
    try {
      const raw = await this.storage.getItem(this.getStorageKey(this.userScope));
      if (!raw) {
        this.commit({ ...DEFAULT_ENTITLEMENTS });
        return this.snapshot;
      }
      const parsed = JSON.parse(raw) as Partial<BillingEntitlements>;
      const normalized = normalizeEntitlements(parsed);
      this.commit(normalized);
      return normalized;
    } catch {
      this.commit({ ...DEFAULT_ENTITLEMENTS });
      return this.snapshot;
    }
  }

  async applyServerEntitlements(
    raw: Partial<BillingEntitlements>,
    userScope?: string,
  ): Promise<BillingEntitlements> {
    if (userScope) {
      this.userScope = userScope;
    }
    const normalized = normalizeEntitlements(raw);
    this.commit(normalized);
    try {
      await this.storage.setItem(
        this.getStorageKey(this.userScope),
        JSON.stringify(normalized),
      );
    } catch {
      // Non-fatal persistence failure.
    }
    return normalized;
  }

  async refresh(userScope?: string): Promise<BillingEntitlements> {
    if (userScope) {
      this.userScope = userScope;
    }
    if (!this.fetcher) {
      return this.snapshot;
    }
    if (this.refreshPromise) {
      return this.refreshPromise;
    }
    const activeFetcher = this.fetcher;
    this.refreshPromise = activeFetcher()
      .then((res) => this.applyServerEntitlements(res))
      .catch(() => this.snapshot)
      .finally(() => {
        this.refreshPromise = null;
      });
    return this.refreshPromise;
  }

  async clear(userScope?: string): Promise<void> {
    const scope = userScope || this.userScope || "default";
    this.userScope = "default";
    this.commit({ ...DEFAULT_ENTITLEMENTS });
    try {
      if (this.storage.removeItem) {
        await this.storage.removeItem(this.getStorageKey(scope));
      } else {
        await this.storage.setItem(this.getStorageKey(scope), "");
      }
    } catch {
      // Ignore storage deletion failures.
    }
  }

  hasUnlockedReport(reportId: string): boolean {
    return this.snapshot.unlockedReports.includes(reportId);
  }
}

export const entitlementService = new EntitlementService();

export function useEntitlements(): BillingEntitlements {
  const [state, setState] = useState<BillingEntitlements>(() =>
    entitlementService.getSnapshot(),
  );

  useEffect(() => {
    return entitlementService.subscribe(setState);
  }, []);

  return state;
}
