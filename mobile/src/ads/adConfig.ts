export type AdFormat = "banner" | "interstitial" | "rewarded";
export type AdPlatform = "android" | "ios" | "web";

/**
 * Official Google Mobile Ads Android Test IDs for debug & development builds.
 * Never ship production unit IDs inside debug builds.
 */
export const GOOGLE_ANDROID_TEST_IDS = {
  APP_ID: "ca-app-pub-3940256099942544~3347511713",
  ADAPTIVE_BANNER: "ca-app-pub-3940256099942544/9214589741",
  INTERSTITIAL: "ca-app-pub-3940256099942544/1033173712",
  REWARDED: "ca-app-pub-3940256099942544/5224354917",
} as const;

export const GOOGLE_IOS_TEST_IDS = {
  APP_ID: "ca-app-pub-3940256099942544~1458002511",
  ADAPTIVE_BANNER: "ca-app-pub-3940256099942544/2435281174",
  INTERSTITIAL: "ca-app-pub-3940256099942544/4411468910",
  REWARDED: "ca-app-pub-3940256099942544/1712485313",
} as const;

type EnvSource = Record<string, string | undefined>;

function readRuntimeEnv(env?: EnvSource): EnvSource {
  if (env) return env;
  if (typeof process !== "undefined" && process.env) {
    return process.env as EnvSource;
  }
  return {};
}

export function isDebugAdEnvironment(
  env?: EnvSource,
  isDevFlag: boolean = typeof __DEV__ !== "undefined"
    ? __DEV__
    : readRuntimeEnv(env).NODE_ENV !== "production",
): boolean {
  const source = readRuntimeEnv(env);
  if (isDevFlag) return true;
  return source.EXPO_PUBLIC_ADMOB_USE_TEST_IDS === "true";
}

function cleanUnitId(raw?: string): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (!/^ca-app-pub-\d+\/\d+$/.test(value)) return null;
  return value;
}

/**
 * Resolves the active AdMob unit ID for the requested format and platform.
 * Debug / development builds strictly return Google's official Test IDs.
 * Release builds read production unit IDs from EXPO_PUBLIC_ADMOB_* env vars.
 */
export function resolveAdUnitId(
  format: AdFormat,
  options?: {
    platform?: AdPlatform;
    env?: EnvSource;
    isDev?: boolean;
  },
): string | null {
  const platform = options?.platform ?? "android";
  if (platform === "web") return null;

  const source = readRuntimeEnv(options?.env);
  const useTestIds = isDebugAdEnvironment(source, options?.isDev);

  if (useTestIds) {
    const testMap =
      platform === "ios" ? GOOGLE_IOS_TEST_IDS : GOOGLE_ANDROID_TEST_IDS;
    if (format === "banner") return testMap.ADAPTIVE_BANNER;
    if (format === "interstitial") return testMap.INTERSTITIAL;
    return testMap.REWARDED;
  }

  if (platform === "ios") {
    if (format === "banner") {
      return cleanUnitId(source.EXPO_PUBLIC_ADMOB_IOS_BANNER_ID);
    }
    if (format === "interstitial") {
      return cleanUnitId(source.EXPO_PUBLIC_ADMOB_IOS_INTERSTITIAL_ID);
    }
    return cleanUnitId(source.EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID);
  }

  if (format === "banner") {
    return cleanUnitId(source.EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID);
  }
  if (format === "interstitial") {
    return cleanUnitId(source.EXPO_PUBLIC_ADMOB_ANDROID_INTERSTITIAL_ID);
  }
  return cleanUnitId(source.EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_ID);
}

/**
 * Centralized monetization entitlement state (`isAdFreeUser`).
 * Default is `false`. Connect future subscription / "Remove Ads" purchase
 * verification here via `setAdFreeUser(true)`.
 */
export type RuntimeAdControls = {
  adsEnabledGlobal: boolean;
  bannerAdsEnabled: boolean;
  interstitialAdsEnabled: boolean;
  rewardedAdsEnabled: boolean;
};

let _isAdFreeUser = false;
let _runtimeAdControls: RuntimeAdControls = {
  adsEnabledGlobal: true,
  bannerAdsEnabled: true,
  interstitialAdsEnabled: true,
  rewardedAdsEnabled: true,
};
const adFreeListeners = new Set<(adFree: boolean) => void>();

export function getIsAdFreeUser(): boolean {
  return _isAdFreeUser;
}

export function getRuntimeAdControls(): RuntimeAdControls {
  return _runtimeAdControls;
}

export function isAdFormatEnabled(format: AdFormat): boolean {
  if (_isAdFreeUser) return false;
  if (!_runtimeAdControls.adsEnabledGlobal) return false;
  if (format === "banner") return _runtimeAdControls.bannerAdsEnabled;
  if (format === "interstitial") return _runtimeAdControls.interstitialAdsEnabled;
  return _runtimeAdControls.rewardedAdsEnabled;
}

export function setRuntimeAdControls(patch: Partial<RuntimeAdControls>): void {
  _runtimeAdControls = {
    ..._runtimeAdControls,
    ...patch,
  };
  adFreeListeners.forEach((listener) => listener(_isAdFreeUser));
}

export function setAdFreeUser(adFree: boolean): void {
  const next = Boolean(adFree);
  if (_isAdFreeUser === next) return;
  _isAdFreeUser = next;
  adFreeListeners.forEach((listener) => listener(next));
}

export const BASE_BACKOFF_MS = 2_000;
export const MAX_BACKOFF_MS = 60_000;
export const MAX_RETRY_ATTEMPTS = 5;

export function calculateBackoffDelayMs(attempt: number): number {
  const safeAttempt = Math.max(0, attempt);
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** safeAttempt);
}

export function subscribeAdFreeUser(
  listener: (adFree: boolean) => void,
): () => void {
  adFreeListeners.add(listener);
  return () => {
    adFreeListeners.delete(listener);
  };
}
