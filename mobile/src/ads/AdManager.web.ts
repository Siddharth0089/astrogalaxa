import {
  getIsAdFreeUser,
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

/**
 * Web-safe fallback so Metro Web preview/exports never attempt to bundle
 * native AdMob Android/iOS binaries.
 */
class WebAdManagerService {
  private readonly frequencyController = new AdFrequencyController();

  isAdFreeUser(): boolean {
    return getIsAdFreeUser();
  }

  setIsAdFreeUser(adFree: boolean): void {
    setAdFreeUser(adFree);
  }

  subscribeState(listener: () => void): () => void {
    return subscribeAdFreeUser(() => listener());
  }

  getConsentState() {
    return {
      sdkInitialized: false,
      canRequestAds: false,
      nonPersonalizedOnly: true,
      privacyOptionsRequired: false,
      rewardedLoaded: false,
      rewardedLoading: false,
      interstitialLoaded: false,
      interstitialLoading: false,
    };
  }

  getRequestOptions() {
    return { requestNonPersonalizedAdsOnly: true };
  }

  async initialize(): Promise<void> {
    await this.frequencyController.hydrate();
  }

  async openPrivacyOptions(): Promise<boolean> {
    return false;
  }

  setAdEventReporter(_reporter: unknown): void {}

  setFrequencyRules(_rules: unknown): void {}

  reportBannerImpression(_screen?: string): void {}

  preloadRewarded(_resetRetries = false): void {}

  preloadInterstitial(_resetRetries = false): void {}

  async showRewardedAd(
    options: ShowRewardedAdOptions,
  ): Promise<"shown" | "ad_free_unlocked" | "unavailable"> {
    if (getIsAdFreeUser()) {
      await options.onRewardEarned({ type: "ad_free_entitlement", amount: 1 });
      return "ad_free_unlocked";
    }
    options.onAdUnavailable?.("Video ads are available on Android devices.");
    return "unavailable";
  }

  async maybeShowInterstitialAfterCompletion(
    _source: InterstitialSource,
  ): Promise<boolean> {
    await this.frequencyController.recordCompletedReadingOrReport();
    return false;
  }
}

export const adManager = new WebAdManagerService();
