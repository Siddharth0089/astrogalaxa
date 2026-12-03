import { Platform } from "react-native";
import {
  calculateBackoffDelayMs,
  getIsAdFreeUser,
  isAdFormatEnabled,
  isDebugAdEnvironment,
  MAX_RETRY_ATTEMPTS,
  resolveAdUnitId,
  setAdFreeUser,
  subscribeAdFreeUser,
} from "./adConfig";
import { AdFrequencyController } from "./AdFrequencyController";

export type RewardEarnedPayload = {
  type: string;
  amount: number;
};

export type ShowRewardedAdOptions = {
  onRewardEarned: (reward: RewardEarnedPayload) => void | Promise<void>;
  onAdDismissedWithoutReward?: () => void;
  onAdUnavailable?: (reason: string) => void;
};

export type InterstitialSource =
  | "tarot_reading"
  | "compatibility_report"
  | "chart_report";

export type AdTelemetryEventPayload = {
  eventType:
    | "ad_impression"
    | "ad_reward_dismissed"
    | "ad_unavailable"
    | "ad_interstitial_shown"
    | "ad_interstitial_skipped";
  format: "banner" | "interstitial" | "rewarded";
  screen?: string;
  reason?: string;
};

export type AdEventReporter = (payload: AdTelemetryEventPayload) => void | Promise<void>;

type AdSdk = typeof import("react-native-google-mobile-ads");

const REWARDED_WAIT_TIMEOUT_MS = 6_000;

function logAdManager(event: string, data?: Record<string, unknown>) {
  if (!isDebugAdEnvironment()) return;
  if (data) {
    console.log(`[AdManager] ${event}`, data);
  } else {
    console.log(`[AdManager] ${event}`);
  }
}

function loadGoogleMobileAdsModule(): AdSdk | null {
  if (Platform.OS === "web") return null;
  try {
    // Require lazily so Metro Web / non-native runtimes (e.g. Expo Go) degrade gracefully
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-google-mobile-ads") as AdSdk;
  } catch (err) {
    logAdManager("native_module_unavailable", {
      message: err instanceof Error ? err.message : "Module not linked",
    });
    return null;
  }
}

class AdManagerService {
  private readonly frequencyController = new AdFrequencyController();
  private sdk: AdSdk | null = null;
  private initPromise: Promise<void> | null = null;
  private sdkInitialized = false;
  private canRequestAds = false;
  private nonPersonalizedOnly = true;
  private privacyOptionsRequired = false;

  private rewardedAd: ReturnType<AdSdk["RewardedAd"]["createForAdRequest"]> | null = null;
  private rewardedLoaded = false;
  private rewardedLoading = false;
  private rewardedRetries = 0;
  private rewardedRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private rewardedShowing = false;
  private rewardedUnsubs: (() => void)[] = [];
  private pendingShowOptions: ShowRewardedAdOptions | null = null;
  private pendingRewardEarned = false;

  private interstitialAd: ReturnType<AdSdk["InterstitialAd"]["createForAdRequest"]> | null = null;
  private interstitialLoaded = false;
  private interstitialLoading = false;
  private interstitialRetries = 0;
  private interstitialRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private interstitialShowing = false;
  private interstitialUnsubs: (() => void)[] = [];

  private stateListeners = new Set<() => void>();
  private eventReporter: AdEventReporter | null = null;

  constructor() {
    subscribeAdFreeUser((adFree) => {
      logAdManager("entitlement_changed", { isAdFreeUser: adFree });
      if (adFree) {
        this.clearRetryTimers();
      } else if (this.sdkInitialized && this.canRequestAds) {
        this.preloadRewarded();
        this.preloadInterstitial();
      }
      this.emitState();
    });
  }

  setAdEventReporter(reporter: AdEventReporter | null): void {
    this.eventReporter = reporter;
  }

  setFrequencyRules(rules: {
    cooldownMs?: number;
    actionThreshold?: number;
    rewardedGraceMs?: number;
  }): void {
    this.frequencyController.setRules(rules);
  }

  reportBannerImpression(screen?: string): void {
    void this.eventReporter?.({
      eventType: "ad_impression",
      format: "banner",
      screen,
    });
  }

  private emitState() {
    this.stateListeners.forEach((fn) => fn());
  }

  subscribeState(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  isAdFreeUser(): boolean {
    return getIsAdFreeUser();
  }

  setIsAdFreeUser(adFree: boolean): void {
    setAdFreeUser(adFree);
  }

  getConsentState() {
    return {
      sdkInitialized: this.sdkInitialized,
      canRequestAds: this.canRequestAds,
      nonPersonalizedOnly: this.nonPersonalizedOnly,
      privacyOptionsRequired: this.privacyOptionsRequired,
      rewardedLoaded: this.rewardedLoaded,
      rewardedLoading: this.rewardedLoading,
      interstitialLoaded: this.interstitialLoaded,
      interstitialLoading: this.interstitialLoading,
    };
  }

  getRequestOptions() {
    return {
      requestNonPersonalizedAdsOnly: this.nonPersonalizedOnly,
    };
  }

  async initialize(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.performInitialize();
    return this.initPromise;
  }

  private async performInitialize(): Promise<void> {
    await this.frequencyController.hydrate();

    const platform = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";
    logAdManager("init_start", {
      platform,
      usingTestIds: isDebugAdEnvironment(),
      isAdFreeUser: getIsAdFreeUser(),
    });

    if (platform === "web") return;

    const sdk = loadGoogleMobileAdsModule();
    if (!sdk) return;
    this.sdk = sdk;

    await this.syncConsentAndStartSdk(sdk);
  }

  private async syncConsentAndStartSdk(sdk: AdSdk): Promise<void> {
    const { AdsConsent, AdsConsentPrivacyOptionsRequirementStatus } = sdk;

    try {
      const consentInfo = await AdsConsent.gatherConsent();
      this.canRequestAds = Boolean(consentInfo.canRequestAds);
      this.privacyOptionsRequired =
        consentInfo.privacyOptionsRequirementStatus ===
        AdsConsentPrivacyOptionsRequirementStatus.REQUIRED;

      try {
        const choices = await AdsConsent.getUserChoices();
        this.nonPersonalizedOnly =
          choices.selectPersonalisedAds === false ||
          choices.createAPersonalisedAdsProfile === false;
      } catch {
        this.nonPersonalizedOnly = true;
      }

      logAdManager("consent_resolved", {
        status: consentInfo.status,
        canRequestAds: this.canRequestAds,
        nonPersonalizedOnly: this.nonPersonalizedOnly,
        privacyOptionsRequired: this.privacyOptionsRequired,
      });
    } catch (err) {
      logAdManager("consent_gather_failed", {
        message: err instanceof Error ? err.message : "unknown",
      });
      try {
        const previous = await AdsConsent.getConsentInfo();
        this.canRequestAds = Boolean(previous.canRequestAds);
        this.privacyOptionsRequired =
          previous.privacyOptionsRequirementStatus ===
          AdsConsentPrivacyOptionsRequirementStatus.REQUIRED;
      } catch {
        this.canRequestAds = false;
      }
    }

    this.emitState();

    if (!this.canRequestAds) {
      logAdManager("cooldown_skipped", { reason: "consent_not_granted" });
      return;
    }

    if (!this.sdkInitialized) {
      try {
        await sdk.default().initialize();
        this.sdkInitialized = true;
        logAdManager("sdk_initialized", {
          usingTestIds: isDebugAdEnvironment(),
        });
      } catch (err) {
        logAdManager("sdk_init_failed", {
          message: err instanceof Error ? err.message : "unknown",
        });
        return;
      }
    }

    this.emitState();

    if (!getIsAdFreeUser()) {
      this.preloadRewarded();
      this.preloadInterstitial();
    }
  }

  async openPrivacyOptions(): Promise<boolean> {
    if (!this.sdk) return false;
    try {
      const { AdsConsent, AdsConsentPrivacyOptionsRequirementStatus } = this.sdk;
      const updated = await AdsConsent.showPrivacyOptionsForm();
      this.canRequestAds = Boolean(updated.canRequestAds);
      this.privacyOptionsRequired =
        updated.privacyOptionsRequirementStatus ===
        AdsConsentPrivacyOptionsRequirementStatus.REQUIRED;
      try {
        const choices = await AdsConsent.getUserChoices();
        this.nonPersonalizedOnly =
          choices.selectPersonalisedAds === false ||
          choices.createAPersonalisedAdsProfile === false;
      } catch {
        // Preserve previous preference read
      }
      logAdManager("privacy_options_updated", {
        canRequestAds: this.canRequestAds,
        nonPersonalizedOnly: this.nonPersonalizedOnly,
      });
      this.emitState();
      return true;
    } catch (err) {
      logAdManager("privacy_options_error", {
        message: err instanceof Error ? err.message : "unknown",
      });
      return false;
    }
  }

  private clearRetryTimers() {
    if (this.rewardedRetryTimer) {
      clearTimeout(this.rewardedRetryTimer);
      this.rewardedRetryTimer = null;
    }
    if (this.interstitialRetryTimer) {
      clearTimeout(this.interstitialRetryTimer);
      this.interstitialRetryTimer = null;
    }
  }

  private cleanupRewardedListeners() {
    this.rewardedUnsubs.forEach((unsub) => unsub());
    this.rewardedUnsubs = [];
  }

  private cleanupInterstitialListeners() {
    this.interstitialUnsubs.forEach((unsub) => unsub());
    this.interstitialUnsubs = [];
  }

  preloadRewarded(resetRetries = false): void {
    if (resetRetries) this.rewardedRetries = 0;
    if (getIsAdFreeUser()) return;
    if (!this.sdk || !this.sdkInitialized || !this.canRequestAds) return;
    if (this.rewardedLoaded || this.rewardedLoading) return;

    const platform = Platform.OS === "ios" ? "ios" : "android";
    const unitId = resolveAdUnitId("rewarded", { platform });
    if (!unitId) {
      logAdManager("rewarded_unit_missing", { platform });
      return;
    }

    if (this.rewardedRetryTimer) {
      clearTimeout(this.rewardedRetryTimer);
      this.rewardedRetryTimer = null;
    }

    this.cleanupRewardedListeners();
    this.rewardedLoading = true;
    this.rewardedLoaded = false;
    this.emitState();

    const { RewardedAd, RewardedAdEventType, AdEventType } = this.sdk;
    const ad = RewardedAd.createForAdRequest(unitId, this.getRequestOptions());
    this.rewardedAd = ad;

    logAdManager("load", { format: "rewarded", unitId, attempt: this.rewardedRetries });

    this.rewardedUnsubs.push(
      ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
        this.rewardedLoading = false;
        this.rewardedLoaded = true;
        this.rewardedRetries = 0;
        logAdManager("loaded", { format: "rewarded" });
        this.emitState();
      }),
      ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, (reward) => {
        this.pendingRewardEarned = true;
        logAdManager("reward_earned", {
          type: reward?.type ?? "unlock",
          amount: reward?.amount ?? 1,
        });
        void this.frequencyController.recordRewardedAdEarned();
        const opts = this.pendingShowOptions;
        if (opts) {
          void Promise.resolve(
            opts.onRewardEarned({
              type: reward?.type ?? "unlock",
              amount: reward?.amount ?? 1,
            }),
          );
        }
      }),
      ad.addAdEventListener(AdEventType.CLOSED, () => {
        const earned = this.pendingRewardEarned;
        const opts = this.pendingShowOptions;
        this.pendingRewardEarned = false;
        this.pendingShowOptions = null;
        this.rewardedShowing = false;
        this.rewardedLoaded = false;
        this.rewardedLoading = false;
        if (!earned) {
          logAdManager("dismissed_without_reward");
          void this.eventReporter?.({
            eventType: "ad_reward_dismissed",
            format: "rewarded",
          });
          opts?.onAdDismissedWithoutReward?.();
        }
        this.emitState();
        this.preloadRewarded(true);
      }),
      ad.addAdEventListener(AdEventType.ERROR, (error) => {
        this.rewardedLoading = false;
        this.rewardedLoaded = false;
        if (this.rewardedShowing) {
          const opts = this.pendingShowOptions;
          this.rewardedShowing = false;
          this.pendingRewardEarned = false;
          this.pendingShowOptions = null;
          opts?.onAdUnavailable?.(error?.message || "Ad failed to display");
        }
        this.emitState();
        logAdManager("load_failed", {
          format: "rewarded",
          message: error?.message ?? "unknown",
          retry: this.rewardedRetries,
        });
        this.scheduleRewardedRetry();
      }),
    );

    ad.load();
  }

  private scheduleRewardedRetry() {
    if (this.rewardedRetries >= MAX_RETRY_ATTEMPTS) {
      logAdManager("retry_cap_reached", { format: "rewarded" });
      return;
    }
    const delay = calculateBackoffDelayMs(this.rewardedRetries);
    this.rewardedRetries += 1;
    this.rewardedRetryTimer = setTimeout(() => {
      this.rewardedRetryTimer = null;
      this.preloadRewarded();
    }, delay);
  }

  preloadInterstitial(resetRetries = false): void {
    if (resetRetries) this.interstitialRetries = 0;
    if (getIsAdFreeUser()) return;
    if (!this.sdk || !this.sdkInitialized || !this.canRequestAds) return;
    if (this.interstitialLoaded || this.interstitialLoading) return;

    const platform = Platform.OS === "ios" ? "ios" : "android";
    const unitId = resolveAdUnitId("interstitial", { platform });
    if (!unitId) {
      logAdManager("interstitial_unit_missing", { platform });
      return;
    }

    if (this.interstitialRetryTimer) {
      clearTimeout(this.interstitialRetryTimer);
      this.interstitialRetryTimer = null;
    }

    this.cleanupInterstitialListeners();
    this.interstitialLoading = true;
    this.interstitialLoaded = false;
    this.emitState();

    const { InterstitialAd, AdEventType } = this.sdk;
    const ad = InterstitialAd.createForAdRequest(unitId, this.getRequestOptions());
    this.interstitialAd = ad;

    logAdManager("load", {
      format: "interstitial",
      unitId,
      attempt: this.interstitialRetries,
    });

    this.interstitialUnsubs.push(
      ad.addAdEventListener(AdEventType.LOADED, () => {
        this.interstitialLoading = false;
        this.interstitialLoaded = true;
        this.interstitialRetries = 0;
        logAdManager("loaded", { format: "interstitial" });
        this.emitState();
      }),
      ad.addAdEventListener(AdEventType.CLOSED, () => {
        this.interstitialShowing = false;
        this.interstitialLoaded = false;
        this.interstitialLoading = false;
        this.emitState();
        this.preloadInterstitial(true);
      }),
      ad.addAdEventListener(AdEventType.ERROR, (error) => {
        this.interstitialLoading = false;
        this.interstitialLoaded = false;
        this.interstitialShowing = false;
        this.emitState();
        logAdManager("load_failed", {
          format: "interstitial",
          message: error?.message ?? "unknown",
          retry: this.interstitialRetries,
        });
        this.scheduleInterstitialRetry();
      }),
    );

    ad.load();
  }

  private scheduleInterstitialRetry() {
    if (this.interstitialRetries >= MAX_RETRY_ATTEMPTS) {
      logAdManager("retry_cap_reached", { format: "interstitial" });
      return;
    }
    const delay = calculateBackoffDelayMs(this.interstitialRetries);
    this.interstitialRetries += 1;
    this.interstitialRetryTimer = setTimeout(() => {
      this.interstitialRetryTimer = null;
      this.preloadInterstitial();
    }, delay);
  }

  /**
   * Presents a preloaded Rewarded Video ad.
   * Grants unlock ONLY inside `RewardedAdEventType.EARNED_REWARD`.
   */
  async showRewardedAd(
    options: ShowRewardedAdOptions,
  ): Promise<"shown" | "ad_free_unlocked" | "unavailable"> {
    if (!isAdFormatEnabled("rewarded")) {
      logAdManager("reward_earned", { source: "ad_free_or_disabled_config" });
      await options.onRewardEarned({ type: "ad_free_entitlement", amount: 1 });
      return "ad_free_unlocked";
    }

    await this.initialize();

    if (!this.sdk || !this.sdkInitialized || !this.canRequestAds) {
      logAdManager("load_failed", {
        format: "rewarded",
        reason: "sdk_or_consent_unavailable",
      });
      void this.eventReporter?.({
        eventType: "ad_unavailable",
        format: "rewarded",
        reason: "sdk_or_consent_unavailable",
      });
      options.onAdUnavailable?.("No video available right now, please try again shortly");
      return "unavailable";
    }

    if (this.rewardedShowing) {
      return "unavailable";
    }

    if (!this.rewardedLoaded) {
      this.preloadRewarded(true);
      const ready = await this.waitForRewardedLoad(REWARDED_WAIT_TIMEOUT_MS);
      if (!ready) {
        logAdManager("load_failed", {
          format: "rewarded",
          reason: "timed_out_waiting_for_fill",
        });
        void this.eventReporter?.({
          eventType: "ad_unavailable",
          format: "rewarded",
          reason: "timed_out_waiting_for_fill",
        });
        options.onAdUnavailable?.("No video available right now, please try again shortly");
        return "unavailable";
      }
    }

    if (!this.rewardedAd || !this.rewardedLoaded) {
      options.onAdUnavailable?.("No video available right now, please try again shortly");
      return "unavailable";
    }

    this.rewardedShowing = true;
    this.pendingRewardEarned = false;
    this.pendingShowOptions = options;
    logAdManager("show", { format: "rewarded" });

    try {
      await this.rewardedAd.show();
      return "shown";
    } catch (err) {
      this.rewardedShowing = false;
      this.pendingShowOptions = null;
      this.pendingRewardEarned = false;
      this.rewardedLoaded = false;
      logAdManager("show_failed", {
        format: "rewarded",
        message: err instanceof Error ? err.message : "unknown",
      });
      this.preloadRewarded(true);
      options.onAdUnavailable?.("No video available right now, please try again shortly");
      return "unavailable";
    }
  }

  private waitForRewardedLoad(timeoutMs: number): Promise<boolean> {
    if (this.rewardedLoaded) return Promise.resolve(true);
    return new Promise((resolve) => {
      const start = Date.now();
      let settled = false;
      const timer = setInterval(() => {
        if (settled) return;
        if (this.rewardedLoaded) {
          settled = true;
          clearInterval(timer);
          resolve(true);
          return;
        }
        if (!this.rewardedLoading || Date.now() - start >= timeoutMs) {
          settled = true;
          clearInterval(timer);
          resolve(false);
        }
      }, 200);
    });
  }

  /**
   * Triggers a frequency-capped interstitial ONLY at natural exits after
   * completed readings or compatibility/chart reports. Never blocks navigation.
   */
  async maybeShowInterstitialAfterCompletion(
    source: InterstitialSource,
  ): Promise<boolean> {
    const decision =
      await this.frequencyController.recordCompletedReadingOrReport();

    if (!isAdFormatEnabled("interstitial")) {
      logAdManager("cooldown_skipped", { source, reason: "ad_free_user" });
      return false;
    }

    if (!decision.allowed) {
      logAdManager("cooldown_skipped", {
        source,
        reason: decision.reason,
        sessionCompletedCount: decision.sessionCompletedCount,
        cooldownRemainingMs: decision.cooldownRemainingMs,
        graceRemainingMs: decision.graceRemainingMs,
      });
      void this.eventReporter?.({
        eventType: "ad_interstitial_skipped",
        format: "interstitial",
        screen: source,
        reason: decision.reason,
      });
      return false;
    }

    if (!this.sdkInitialized || !this.canRequestAds) {
      logAdManager("cooldown_skipped", {
        source,
        reason: "sdk_not_ready",
      });
      return false;
    }

    if (!this.interstitialLoaded || !this.interstitialAd || this.interstitialShowing) {
      logAdManager("cooldown_skipped", {
        source,
        reason: "interstitial_not_loaded",
      });
      void this.eventReporter?.({
        eventType: "ad_interstitial_skipped",
        format: "interstitial",
        screen: source,
        reason: "interstitial_not_loaded",
      });
      this.preloadInterstitial();
      return false;
    }

    this.interstitialShowing = true;
    logAdManager("show", {
      format: "interstitial",
      source,
      sessionCompletedCount: decision.sessionCompletedCount,
    });

    try {
      await this.frequencyController.recordInterstitialShown();
      await this.interstitialAd.show();
      void this.eventReporter?.({
        eventType: "ad_interstitial_shown",
        format: "interstitial",
        screen: source,
      });
      return true;
    } catch (err) {
      this.interstitialShowing = false;
      this.interstitialLoaded = false;
      logAdManager("show_failed", {
        format: "interstitial",
        message: err instanceof Error ? err.message : "unknown",
      });
      this.preloadInterstitial(true);
      return false;
    }
  }
}

export const adManager = new AdManagerService();
