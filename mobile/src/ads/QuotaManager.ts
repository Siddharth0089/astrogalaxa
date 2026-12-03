import AsyncStorage from "@react-native-async-storage/async-storage";
import { getIsAdFreeUser } from "./adConfig";
import type { KeyValueStorage } from "./AdFrequencyController";

export type QuotaFeature = "compatibility_check" | "ai_question" | "live_message";
export type RewardUnlockTarget =
  | "tarot_spread"
  | "compatibility_check"
  | "ai_question"
  | "live_message";

export const FREE_DAILY_LIMITS: Record<QuotaFeature, number> = {
  compatibility_check: 2,
  ai_question: 5,
  live_message: 5,
};

export interface FeatureQuotaSnapshot {
  feature: QuotaFeature;
  dateKey: string;
  freeLimit: number;
  usedToday: number;
  bonusCreditsToday: number;
  remainingToday: number;
  unlimited: boolean;
}

/**
 * Backend synchronization hook interface.
 * Implement/extend these hooks to persist or verify quotas server-side.
 */
export interface QuotaBackendSyncAdapter {
  syncRewardUnlock?(payload: {
    target: RewardUnlockTarget;
    mode?: "daily" | "threeCard" | "yesNo";
    creditsGranted: number;
  }): Promise<void>;
  syncFeatureUsage?(payload: {
    feature: QuotaFeature;
    dateKey: string;
    usedToday: number;
    bonusCreditsToday: number;
  }): Promise<void>;
}

type FeatureDailyRecord = {
  dateKey: string;
  usedToday: number;
  bonusCreditsToday: number;
};

type PersistedQuotaState = Record<QuotaFeature, FeatureDailyRecord>;

const STORAGE_PREFIX = "astro_galaxa_quota_v1:";

export function formatLocalDateKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export class QuotaManager {
  private readonly storage: KeyValueStorage;
  private readonly now: () => Date;
  private syncAdapter: QuotaBackendSyncAdapter | null;
  private dailyLimitOverrides: Partial<Record<QuotaFeature, number>> = {};

  constructor(options?: {
    storage?: KeyValueStorage;
    now?: () => Date;
    syncAdapter?: QuotaBackendSyncAdapter | null;
  }) {
    this.storage = options?.storage ?? AsyncStorage;
    this.now = options?.now ?? (() => new Date());
    this.syncAdapter = options?.syncAdapter ?? null;
  }

  setDailyLimits(limits: Partial<Record<QuotaFeature, number>>): void {
    this.dailyLimitOverrides = { ...this.dailyLimitOverrides, ...limits };
  }

  setBackendSyncAdapter(adapter: QuotaBackendSyncAdapter | null): void {
    this.syncAdapter = adapter;
  }

  private getStorageKey(userScope = "default"): string {
    const cleanScope = userScope.trim().toLowerCase() || "default";
    return `${STORAGE_PREFIX}${cleanScope}`;
  }

  private createFreshRecord(
    feature: QuotaFeature,
    dateKey: string,
    existing?: Partial<FeatureDailyRecord>,
  ): FeatureDailyRecord {
    if (existing && existing.dateKey === dateKey) {
      return {
        dateKey,
        usedToday: Math.max(0, Number(existing.usedToday) || 0),
        bonusCreditsToday: Math.max(0, Number(existing.bonusCreditsToday) || 0),
      };
    }
    return {
      dateKey,
      usedToday: 0,
      bonusCreditsToday: 0,
    };
  }

  private async readState(userScope?: string): Promise<PersistedQuotaState> {
    const today = formatLocalDateKey(this.now());
    try {
      const raw = await this.storage.getItem(this.getStorageKey(userScope));
      const parsed = raw ? (JSON.parse(raw) as Partial<PersistedQuotaState>) : {};
      return {
        compatibility_check: this.createFreshRecord(
          "compatibility_check",
          today,
          parsed.compatibility_check,
        ),
        ai_question: this.createFreshRecord(
          "ai_question",
          today,
          parsed.ai_question,
        ),
        live_message: this.createFreshRecord(
          "live_message",
          today,
          parsed.live_message,
        ),
      };
    } catch {
      return {
        compatibility_check: this.createFreshRecord("compatibility_check", today),
        ai_question: this.createFreshRecord("ai_question", today),
        live_message: this.createFreshRecord("live_message", today),
      };
    }
  }

  private async writeState(
    state: PersistedQuotaState,
    userScope?: string,
  ): Promise<void> {
    try {
      await this.storage.setItem(
        this.getStorageKey(userScope),
        JSON.stringify(state),
      );
    } catch {
      // Ignore storage persistence errors gracefully
    }
  }

  async getSnapshot(
    feature: QuotaFeature,
    userScope?: string,
  ): Promise<FeatureQuotaSnapshot> {
    const state = await this.readState(userScope);
    const rec = state[feature];
    const freeLimit = this.dailyLimitOverrides[feature] ?? FREE_DAILY_LIMITS[feature];
    const unlimited = getIsAdFreeUser();
    const totalAvailable = freeLimit + rec.bonusCreditsToday;
    const remainingToday = unlimited
      ? Number.POSITIVE_INFINITY
      : Math.max(0, totalAvailable - rec.usedToday);

    return {
      feature,
      dateKey: rec.dateKey,
      freeLimit,
      usedToday: rec.usedToday,
      bonusCreditsToday: rec.bonusCreditsToday,
      remainingToday,
      unlimited,
    };
  }

  async canConsume(feature: QuotaFeature, userScope?: string): Promise<boolean> {
    if (getIsAdFreeUser()) return true;
    const snap = await this.getSnapshot(feature, userScope);
    return snap.remainingToday >= 1;
  }

  async consumeCredit(
    feature: QuotaFeature,
    userScope?: string,
  ): Promise<FeatureQuotaSnapshot> {
    const state = await this.readState(userScope);
    if (!getIsAdFreeUser()) {
      state[feature] = {
        ...state[feature],
        usedToday: state[feature].usedToday + 1,
      };
      await this.writeState(state, userScope);
      void this.syncAdapter
        ?.syncFeatureUsage?.({
          feature,
          dateKey: state[feature].dateKey,
          usedToday: state[feature].usedToday,
          bonusCreditsToday: state[feature].bonusCreditsToday,
        })
        .catch(() => {});
    }
    return this.getSnapshot(feature, userScope);
  }

  async grantBonusCredit(
    feature: QuotaFeature,
    amount = 1,
    userScope?: string,
  ): Promise<FeatureQuotaSnapshot> {
    const state = await this.readState(userScope);
    state[feature] = {
      ...state[feature],
      bonusCreditsToday: state[feature].bonusCreditsToday + Math.max(1, amount),
    };
    await this.writeState(state, userScope);
    void this.syncAdapter
      ?.syncRewardUnlock?.({
        target: feature,
        creditsGranted: Math.max(1, amount),
      })
      .catch(() => {});
    return this.getSnapshot(feature, userScope);
  }

  async syncServerSnapshot(
    updates: Partial<
      Record<
        QuotaFeature,
        { usedToday?: number; freeLimit?: number; bonusCreditsToday?: number }
      >
    >,
    userScope?: string,
  ): Promise<void> {
    const state = await this.readState(userScope);
    let dirty = false;

    for (const feature of ["compatibility_check", "ai_question", "live_message"] as const) {
      const entry = updates[feature];
      if (!entry) continue;
      if (typeof entry.freeLimit === "number" && Number.isFinite(entry.freeLimit)) {
        this.dailyLimitOverrides[feature] = Math.max(1, Math.floor(entry.freeLimit));
      }
      const nextUsed =
        typeof entry.usedToday === "number" && Number.isFinite(entry.usedToday)
          ? Math.max(0, Math.floor(entry.usedToday))
          : state[feature].usedToday;
      const nextBonus =
        typeof entry.bonusCreditsToday === "number" && Number.isFinite(entry.bonusCreditsToday)
          ? Math.max(state[feature].bonusCreditsToday, Math.floor(entry.bonusCreditsToday))
          : state[feature].bonusCreditsToday;

      if (
        nextUsed !== state[feature].usedToday ||
        nextBonus !== state[feature].bonusCreditsToday
      ) {
        state[feature] = {
          ...state[feature],
          usedToday: nextUsed,
          bonusCreditsToday: nextBonus,
        };
        dirty = true;
      }
    }

    if (dirty) {
      await this.writeState(state, userScope);
    }
  }
}

export const quotaManager = new QuotaManager();
