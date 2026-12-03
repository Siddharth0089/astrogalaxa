import { afterEach, describe, expect, it } from "vitest";
import { setAdFreeUser } from "./adConfig";
import { KeyValueStorage } from "./AdFrequencyController";
import { FREE_DAILY_LIMITS, QuotaManager } from "./QuotaManager";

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

describe("QuotaManager", () => {
  afterEach(() => {
    setAdFreeUser(false);
  });

  it("tracks free daily limits, resets next day, and unlocks credits only on earned grants", async () => {
    let day = new Date("2026-12-03T10:00:00");
    const manager = new QuotaManager({
      storage: createMemoryStorage(),
      now: () => day,
    });

    const initial = await manager.getSnapshot("compatibility_check", "u1");
    expect(initial.remainingToday).toBe(FREE_DAILY_LIMITS.compatibility_check);

    for (let i = 0; i < FREE_DAILY_LIMITS.compatibility_check; i++) {
      expect(await manager.canConsume("compatibility_check", "u1")).toBe(true);
      await manager.consumeCredit("compatibility_check", "u1");
    }

    expect(await manager.canConsume("compatibility_check", "u1")).toBe(false);

    // Rewarded video earned grants +1
    await manager.grantBonusCredit("compatibility_check", 1, "u1");
    expect(await manager.canConsume("compatibility_check", "u1")).toBe(true);

    await manager.consumeCredit("compatibility_check", "u1");
    expect(await manager.canConsume("compatibility_check", "u1")).toBe(false);

    // Next local calendar day resets quota cleanly
    day = new Date("2026-12-04T09:00:00");
    const nextDaySnap = await manager.getSnapshot("compatibility_check", "u1");
    expect(nextDaySnap.usedToday).toBe(0);
    expect(nextDaySnap.bonusCreditsToday).toBe(0);
    expect(nextDaySnap.remainingToday).toBe(FREE_DAILY_LIMITS.compatibility_check);
  });

  it("automatically unlocks all gated features when isAdFreeUser is true", async () => {
    const manager = new QuotaManager({
      storage: createMemoryStorage(),
      now: () => new Date("2026-12-03T10:00:00"),
    });

    for (let i = 0; i < FREE_DAILY_LIMITS.ai_question; i++) {
      await manager.consumeCredit("ai_question", "u2");
    }
    expect(await manager.canConsume("ai_question", "u2")).toBe(false);

    setAdFreeUser(true);
    expect(await manager.canConsume("ai_question", "u2")).toBe(true);
    const snap = await manager.getSnapshot("ai_question", "u2");
    expect(snap.unlimited).toBe(true);
  });
});
