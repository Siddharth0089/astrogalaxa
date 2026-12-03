import { Platform } from "react-native";
import { apiRequest, getAccessToken } from "../../session";
import { adManager } from "../ads/AdManager";
import { setRuntimeAdControls } from "../ads/adConfig";
import { quotaManager } from "../ads/QuotaManager";
import type { BillingEntitlements } from "../types";
import { entitlementService } from "./EntitlementService";

export function installEntitlementBackendSync(): void {
  entitlementService.setBackendFetcher(async () => {
    if (!getAccessToken()) {
      return entitlementService.getSnapshot();
    }
    return (await apiRequest(
      "/billing/entitlements",
      undefined,
      true,
      "GET",
    )) as BillingEntitlements;
  });

  adManager.setAdEventReporter(async (payload) => {
    if (!getAccessToken()) return;
    const platform =
      Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";
    try {
      await apiRequest(
        "/monetization/ad-event",
        { ...payload, platform },
        true,
        "POST",
      );
    } catch {
      // Telemetry failures must never disrupt ads or navigation.
    }
  });
}

export async function syncMonetizationRuntimeConfig(): Promise<void> {
  try {
    const cfg = (await apiRequest(
      "/monetization/runtime-config",
      undefined,
      false,
      "GET",
    )) as {
      freeMatchDaily?: number;
      freeAiDaily?: number;
      adsEnabledGlobal?: boolean;
      bannerAdsEnabled?: boolean;
      interstitialAdsEnabled?: boolean;
      rewardedAdsEnabled?: boolean;
      interstitialCooldownSeconds?: number;
      interstitialActionThreshold?: number;
      rewardedGraceSeconds?: number;
    };

    if (!cfg) return;
    setRuntimeAdControls({
      adsEnabledGlobal: cfg.adsEnabledGlobal ?? true,
      bannerAdsEnabled: cfg.bannerAdsEnabled ?? true,
      interstitialAdsEnabled: cfg.interstitialAdsEnabled ?? true,
      rewardedAdsEnabled: cfg.rewardedAdsEnabled ?? true,
    });
    adManager.setFrequencyRules({
      cooldownMs: (cfg.interstitialCooldownSeconds ?? 240) * 1000,
      actionThreshold: cfg.interstitialActionThreshold ?? 2,
      rewardedGraceMs: (cfg.rewardedGraceSeconds ?? 300) * 1000,
    });
    quotaManager.setDailyLimits({
      ...(typeof cfg.freeMatchDaily === "number"
        ? { compatibility_check: cfg.freeMatchDaily }
        : {}),
      ...(typeof cfg.freeAiDaily === "number"
        ? { ai_question: cfg.freeAiDaily }
        : {}),
    });
  } catch {
    // Keep built-in defaults if offline.
  }
}
