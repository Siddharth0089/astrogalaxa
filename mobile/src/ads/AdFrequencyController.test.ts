import { describe, expect, it } from "vitest";
import {
  AdFrequencyController,
  INTERSTITIAL_COOLDOWN_MS,
  KeyValueStorage,
  REWARDED_GRACE_PERIOD_MS,
} from "./AdFrequencyController";
import {
  calculateBackoffDelayMs,
  GOOGLE_ANDROID_TEST_IDS,
  resolveAdUnitId,
  setAdFreeUser,
} from "./adConfig";

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    async getItem(key) {
      return map.get(key) ?? null;
    },
    async setItem(key, value) {
      map.set(key, value);
    },
  };
}

describe("AdFrequencyController", () => {
  it("skips the first completed reading and triggers on every second reading once cooldowns clear", async () => {
    let clock = 1_000_000;
    const storage = createMemoryStorage();
    const controller = new AdFrequencyController({
      storage,
      now: () => clock,
    });

    // 1st completed reading of session -> always skipped
    const first = await controller.recordCompletedReadingOrReport();
    expect(first.allowed).toBe(false);
    expect(first.reason).toBe("action_threshold_not_met");

    // 2nd completed reading -> eligible -> mark shown
    const second = await controller.recordCompletedReadingOrReport();
    expect(second.allowed).toBe(true);
    expect(second.reason).toBe("eligible");
    await controller.recordInterstitialShown();

    // Advance only 2 minutes (< 4 min cooldown) -> 3rd skipped for cooldown, 4th ALSO blocked by 4-min cooldown
    clock += 2 * 60 * 1000;
    const third = await controller.recordCompletedReadingOrReport();
    expect(third.allowed).toBe(false);
    expect(third.reason).toBe("interstitial_cooldown");

    const fourthEarly = await controller.recordCompletedReadingOrReport();
    expect(fourthEarly.allowed).toBe(false);
    expect(fourthEarly.reason).toBe("interstitial_cooldown");

    // Restart controller from persisted storage at +2.5 min -> cooldown still enforced across restarts
    const restarted = new AdFrequencyController({
      storage,
      now: () => clock,
    });
    await restarted.recordCompletedReadingOrReport(); // 1st in new session
    const secondRestartedEarly = await restarted.recordCompletedReadingOrReport(); // 2nd in new session
    expect(secondRestartedEarly.allowed).toBe(false);
    expect(secondRestartedEarly.reason).toBe("interstitial_cooldown");

    // Advance past 4 minutes total since last shown
    clock += INTERSTITIAL_COOLDOWN_MS;
    await restarted.recordCompletedReadingOrReport(); // 3rd -> threshold not met
    const fourthReady = await restarted.recordCompletedReadingOrReport(); // 4th -> eligible
    expect(fourthReady.allowed).toBe(true);
  });

  it("enforces the 5-minute post-rewarded ad grace period across restarts", async () => {
    let clock = 5_000_000;
    const storage = createMemoryStorage();
    const controller = new AdFrequencyController({
      storage,
      now: () => clock,
    });

    await controller.recordRewardedAdEarned();

    // Even at 2nd completed reading after 4.5 minutes, interstitial must remain suppressed
    clock += REWARDED_GRACE_PERIOD_MS - 30_000;
    await controller.recordCompletedReadingOrReport();
    const blockedByGrace = await controller.recordCompletedReadingOrReport();
    expect(blockedByGrace.allowed).toBe(false);
    expect(blockedByGrace.reason).toBe("rewarded_grace_period");
    expect(blockedByGrace.graceRemainingMs).toBe(30_000);

    // After full 5 minutes pass -> interstitial allowed on next even reading
    clock += 30_000;
    await controller.recordCompletedReadingOrReport(); // 3rd
    const afterGrace = await controller.recordCompletedReadingOrReport(); // 4th
    expect(afterGrace.allowed).toBe(true);
  });
});

describe("adConfig environment switching & entitlement hook", () => {
  it("always uses Google official Android test IDs in dev builds and switches cleanly in release", () => {
    const prodEnv = {
      NODE_ENV: "production",
      EXPO_PUBLIC_ADMOB_USE_TEST_IDS: "false",
      EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID: "ca-app-pub-1234567890123456/1111111111",
      EXPO_PUBLIC_ADMOB_ANDROID_INTERSTITIAL_ID: "ca-app-pub-1234567890123456/2222222222",
      EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_ID: "ca-app-pub-1234567890123456/3333333333",
    };

    // Debug build ignores production env IDs strictly
    expect(
      resolveAdUnitId("banner", { platform: "android", isDev: true, env: prodEnv }),
    ).toBe(GOOGLE_ANDROID_TEST_IDS.ADAPTIVE_BANNER);
    expect(
      resolveAdUnitId("interstitial", { platform: "android", isDev: true, env: prodEnv }),
    ).toBe(GOOGLE_ANDROID_TEST_IDS.INTERSTITIAL);
    expect(
      resolveAdUnitId("rewarded", { platform: "android", isDev: true, env: prodEnv }),
    ).toBe(GOOGLE_ANDROID_TEST_IDS.REWARDED);

    // Release build reads configured env IDs
    expect(
      resolveAdUnitId("banner", { platform: "android", isDev: false, env: prodEnv }),
    ).toBe("ca-app-pub-1234567890123456/1111111111");
    expect(
      resolveAdUnitId("interstitial", { platform: "android", isDev: false, env: prodEnv }),
    ).toBe("ca-app-pub-1234567890123456/2222222222");
    expect(
      resolveAdUnitId("rewarded", { platform: "android", isDev: false, env: prodEnv }),
    ).toBe("ca-app-pub-1234567890123456/3333333333");

    // Web returns null
    expect(
      resolveAdUnitId("banner", { platform: "web", isDev: false, env: prodEnv }),
    ).toBeNull();

    // Exponential backoff caps cleanly at 60s
    expect(calculateBackoffDelayMs(0)).toBe(2_000);
    expect(calculateBackoffDelayMs(1)).toBe(4_000);
    expect(calculateBackoffDelayMs(2)).toBe(8_000);
    expect(calculateBackoffDelayMs(5)).toBe(60_000);
    expect(calculateBackoffDelayMs(10)).toBe(60_000);

    setAdFreeUser(false);
  });
});
