import React, { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { adManager } from "./AdManager";
import {
  getIsAdFreeUser,
  isAdFormatEnabled,
  isDebugAdEnvironment,
  resolveAdUnitId,
  subscribeAdFreeUser,
} from "./adConfig";

type AdSdk = typeof import("react-native-google-mobile-ads");

function loadBannerSdk(): AdSdk | null {
  if (Platform.OS === "web") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-google-mobile-ads") as AdSdk;
  } catch {
    return null;
  }
}

export function AppBannerAd({
  bottomSpacing = 84,
}: {
  /** Extra space below the banner so it sits cleanly above BottomNav without accidental taps */
  bottomSpacing?: number;
}) {
  const [adFree, setAdFree] = useState(getIsAdFreeUser);
  const [sdkState, setSdkState] = useState(() => adManager.getConsentState());
  const [adStatus, setAdStatus] = useState<"loading" | "loaded" | "failed">("loading");
  const bannerSdkRef = useRef<AdSdk | null>(loadBannerSdk());
  const bannerRef = useRef<InstanceType<AdSdk["BannerAd"]> | null>(null);

  useEffect(() => {
    const unsubAdFree = subscribeAdFreeUser(setAdFree);
    const unsubManager = adManager.subscribeState(() => {
      setSdkState(adManager.getConsentState());
    });
    return () => {
      unsubAdFree();
      unsubManager();
    };
  }, []);

  const sdk = bannerSdkRef.current;
  const platform = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";
  const unitId = resolveAdUnitId("banner", { platform });

  // Return null cleanly so layouts do not reserve empty space when ad-free,
  // uninitialized, unconsented, offline/failed, or on unsupported platforms.
  if (
    adFree ||
    !isAdFormatEnabled("banner") ||
    platform === "web" ||
    !sdk ||
    !sdkState.sdkInitialized ||
    !sdkState.canRequestAds ||
    !unitId ||
    adStatus === "failed"
  ) {
    return null;
  }

  const { BannerAd, BannerAdSize } = sdk;
  const isLoaded = adStatus === "loaded";

  return (
    <View
      pointerEvents={isLoaded ? "auto" : "none"}
      style={
        isLoaded
          ? {
              width: "100%",
              alignItems: "center",
              paddingTop: 8,
              paddingBottom: bottomSpacing,
              backgroundColor: "transparent",
            }
          : {
              width: "100%",
              height: 0,
              overflow: "hidden",
              opacity: 0,
            }
      }
    >
      <BannerAd
        ref={bannerRef}
        unitId={unitId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={adManager.getRequestOptions()}
        onAdLoaded={() => {
          setAdStatus("loaded");
          adManager.reportBannerImpression();
          if (isDebugAdEnvironment()) {
            console.log("[AdManager] banner_loaded", { unitId });
          }
        }}
        onAdFailedToLoad={(err) => {
          setAdStatus("failed");
          if (isDebugAdEnvironment()) {
            console.log("[AdManager] banner_failed_collapsed", {
              message: err?.message ?? "unknown",
            });
          }
        }}
      />
    </View>
  );
}
