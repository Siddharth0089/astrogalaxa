import { describe, expect, it } from "vitest";
import {
  computeQuickSignSynastry,
  getDailyEnergyScores,
  getLunarPhaseInfo,
  getZodiacMeta,
  ZODIAC_CATALOG,
} from "./zodiacMeta";

describe("Zodiac prototype helpers", () => {
  it("resolves all 12 zodiac signs and computes bounded energy meters", () => {
    expect(ZODIAC_CATALOG).toHaveLength(12);
    expect(getZodiacMeta("scorpio").element).toBe("Water");
    const meters = getDailyEnergyScores("Pisces", "2026-12-04");
    expect(meters.love).toBeGreaterThanOrEqual(64);
    expect(meters.love).toBeLessThanOrEqual(95);
    expect(meters.career).toBeGreaterThanOrEqual(64);
    expect(meters.intuition).toBeGreaterThanOrEqual(64);
    expect(meters.vitality).toBeGreaterThanOrEqual(64);
  });

  it("derives lunar phase illumination cleanly from Panchang tithi and paksha", () => {
    const purnima = getLunarPhaseInfo({
      date: "2026-12-04",
      timezone: "Asia/Kolkata",
      vara: "Friday",
      tithi: "Purnima",
      paksha: "Shukla Paksha",
      nakshatra: { name: "Rohini", index: 3, pada: 1, lord: "Moon" },
      yoga: "Siddha",
      karana: "Bava",
      sunSign: "Scorpio",
      moonSign: "Taurus",
      rahuKaal: "10:30 AM - 12:00 PM",
      abhijitMuhurat: "11:45 AM - 12:30 PM",
    });
    expect(purnima.illuminationPct).toBe(100);
    expect(purnima.phaseLabel).toBe("Full Moon");

    const krishna = getLunarPhaseInfo({
      date: "2026-12-04",
      timezone: "Asia/Kolkata",
      vara: "Friday",
      tithi: "Dwitiya",
      paksha: "Krishna Paksha",
      nakshatra: { name: "Rohini", index: 3, pada: 1, lord: "Moon" },
      yoga: "Siddha",
      karana: "Bava",
      sunSign: "Scorpio",
      moonSign: "Taurus",
      rahuKaal: "10:30 AM - 12:00 PM",
      abhijitMuhurat: "11:45 AM - 12:30 PM",
    });
    expect(krishna.isWaxing).toBe(false);
    expect(krishna.illuminationPct).toBeGreaterThan(70);
  });

  it("computes quick two-sign cosmic synastry deterministically", () => {
    const waterWater = computeQuickSignSynastry("Pisces", "Scorpio");
    expect(waterWater.score).toBe(94);
    expect(waterWater.badge).toBe("Soulful Water Harmony");
    expect(waterWater.emotional).toBeLessThanOrEqual(98);
  });
});
