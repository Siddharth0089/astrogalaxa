import AsyncStorage from "@react-native-async-storage/async-storage";

export const INTERSTITIAL_COOLDOWN_MS = 4 * 60 * 1000; // 4 minutes
export const INTERSTITIAL_ACTION_THRESHOLD = 2; // Every 2nd completed reading/report (skip 1st)
export const REWARDED_GRACE_PERIOD_MS = 5 * 60 * 1000; // 5 minutes post-rewarded ad

const STORAGE_KEY = "astro_galaxa_ad_frequency_v1";

export type FrequencySkipReason =
  | "eligible"
  | "action_threshold_not_met"
  | "interstitial_cooldown"
  | "rewarded_grace_period";

export type FrequencyDecision = {
  allowed: boolean;
  reason: FrequencySkipReason;
  sessionCompletedCount: number;
  cooldownRemainingMs: number;
  graceRemainingMs: number;
};

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

type PersistedTimestamps = {
  lastInterstitialShownAt: number | null;
  lastRewardedAdCompletedAt: number | null;
};

/**
 * Enforces interstitial frequency caps across restarts:
 * 1) 4-minute cooldown between interstitial impressions.
 * 2) Minimum 2 completed readings/reports per session (skips 1st, allows 2nd/4th/6th...).
 * 3) 5-minute post-rewarded grace period after any earned rewarded video.
 */
export class AdFrequencyController {
  private lastInterstitialShownAt: number | null = null;
  private lastRewardedAdCompletedAt: number | null = null;
  private sessionCompletedCount = 0;
  private hydrated = false;
  private cooldownMs = INTERSTITIAL_COOLDOWN_MS;
  private actionThreshold = INTERSTITIAL_ACTION_THRESHOLD;
  private rewardedGraceMs = REWARDED_GRACE_PERIOD_MS;
  private readonly storage: KeyValueStorage;
  private readonly now: () => number;

  constructor(options?: { storage?: KeyValueStorage; now?: () => number }) {
    this.storage = options?.storage ?? AsyncStorage;
    this.now = options?.now ?? (() => Date.now());
  }

  setRules(rules: {
    cooldownMs?: number;
    actionThreshold?: number;
    rewardedGraceMs?: number;
  }): void {
    if (typeof rules.cooldownMs === "number" && rules.cooldownMs >= 30_000) {
      this.cooldownMs = rules.cooldownMs;
    }
    if (typeof rules.actionThreshold === "number" && rules.actionThreshold >= 1) {
      this.actionThreshold = Math.round(rules.actionThreshold);
    }
    if (typeof rules.rewardedGraceMs === "number" && rules.rewardedGraceMs >= 0) {
      this.rewardedGraceMs = rules.rewardedGraceMs;
    }
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    this.hydrated = true;
    try {
      const raw = await this.storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedTimestamps>;
      this.lastInterstitialShownAt =
        typeof parsed.lastInterstitialShownAt === "number" &&
        Number.isFinite(parsed.lastInterstitialShownAt)
          ? parsed.lastInterstitialShownAt
          : null;
      this.lastRewardedAdCompletedAt =
        typeof parsed.lastRewardedAdCompletedAt === "number" &&
        Number.isFinite(parsed.lastRewardedAdCompletedAt)
          ? parsed.lastRewardedAdCompletedAt
          : null;
    } catch {
      // Fall back to clean timestamps if storage is unreadable
    }
  }

  private async persist(): Promise<void> {
    const payload: PersistedTimestamps = {
      lastInterstitialShownAt: this.lastInterstitialShownAt,
      lastRewardedAdCompletedAt: this.lastRewardedAdCompletedAt,
    };
    try {
      await this.storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage writes should never block UI navigation
    }
  }

  async recordCompletedReadingOrReport(): Promise<FrequencyDecision> {
    await this.hydrate();
    this.sessionCompletedCount += 1;
    return this.canShowInterstitial();
  }

  canShowInterstitial(): FrequencyDecision {
    const timestamp = this.now();

    const graceElapsed =
      this.lastRewardedAdCompletedAt === null
        ? Infinity
        : Math.max(0, timestamp - this.lastRewardedAdCompletedAt);
    const graceRemainingMs =
      graceElapsed < this.rewardedGraceMs
        ? this.rewardedGraceMs - graceElapsed
        : 0;

    const cooldownElapsed =
      this.lastInterstitialShownAt === null
        ? Infinity
        : Math.max(0, timestamp - this.lastInterstitialShownAt);
    const cooldownRemainingMs =
      cooldownElapsed < this.cooldownMs
        ? this.cooldownMs - cooldownElapsed
        : 0;

    const thresholdMet =
      this.sessionCompletedCount >= this.actionThreshold &&
      this.sessionCompletedCount % this.actionThreshold === 0;

    if (graceRemainingMs > 0) {
      return {
        allowed: false,
        reason: "rewarded_grace_period",
        sessionCompletedCount: this.sessionCompletedCount,
        cooldownRemainingMs,
        graceRemainingMs,
      };
    }

    if (cooldownRemainingMs > 0) {
      return {
        allowed: false,
        reason: "interstitial_cooldown",
        sessionCompletedCount: this.sessionCompletedCount,
        cooldownRemainingMs,
        graceRemainingMs,
      };
    }

    if (!thresholdMet) {
      return {
        allowed: false,
        reason: "action_threshold_not_met",
        sessionCompletedCount: this.sessionCompletedCount,
        cooldownRemainingMs,
        graceRemainingMs,
      };
    }

    return {
      allowed: true,
      reason: "eligible",
      sessionCompletedCount: this.sessionCompletedCount,
      cooldownRemainingMs: 0,
      graceRemainingMs: 0,
    };
  }

  async recordInterstitialShown(): Promise<void> {
    await this.hydrate();
    this.lastInterstitialShownAt = this.now();
    await this.persist();
  }

  async recordRewardedAdEarned(): Promise<void> {
    await this.hydrate();
    this.lastRewardedAdCompletedAt = this.now();
    await this.persist();
  }

  getState() {
    return {
      sessionCompletedCount: this.sessionCompletedCount,
      lastInterstitialShownAt: this.lastInterstitialShownAt,
      lastRewardedAdCompletedAt: this.lastRewardedAdCompletedAt,
      hydrated: this.hydrated,
    };
  }
}
