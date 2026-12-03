import { describe, expect, it, vi } from "vitest";
import { getIsAdFreeUser, setAdFreeUser } from "../ads/adConfig";
import {
  CREDIT_PACK_PRODUCTS,
  PREMIUM_BASE_PLANS,
  REPORT_UNLOCK_PRODUCTS,
  resolveSubscriptionBasePlanOffer,
} from "./BillingConfig";
import {
  EntitlementService,
  EntitlementStorage,
} from "./EntitlementService";

function createMemoryStorage(): EntitlementStorage {
  const map = new Map<string, string>();
  return {
    async getItem(key: string) {
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
    async removeItem(key: string) {
      map.delete(key);
    },
  };
}

describe("BillingConfig offer resolution", () => {
  it("selects introductory/free-trial offerToken ahead of regular base plan offer", () => {
    const offers = [
      {
        id: "",
        basePlanIdAndroid: "annual",
        offerTokenAndroid: "token-annual-base",
        displayPrice: "₹2,499.00",
        pricingPhasesAndroid: {
          pricingPhaseList: [
            {
              billingCycleCount: 1,
              billingPeriod: "P1Y",
              formattedPrice: "₹2,499.00",
              priceAmountMicros: "2499000000",
            },
          ],
        },
      },
      {
        id: "trial-7d",
        basePlanIdAndroid: "annual",
        offerTokenAndroid: "token-annual-trial",
        displayPrice: "Free",
        pricingPhasesAndroid: {
          pricingPhaseList: [
            {
              billingCycleCount: 1,
              billingPeriod: "P7D",
              formattedPrice: "Free",
              priceAmountMicros: "0",
            },
            {
              billingCycleCount: 1,
              billingPeriod: "P1Y",
              formattedPrice: "₹2,499.00",
              priceAmountMicros: "2499000000",
            },
          ],
        },
      },
    ];

    const resolved = resolveSubscriptionBasePlanOffer(offers, "annual");
    expect(resolved).toEqual({
      basePlanId: "annual",
      offerToken: "token-annual-trial",
      displayPrice: "₹2,499.00",
      introBadge: "7 days Free Trial",
      hasFreeTrial: true,
    });
  });

  it("falls back to single-phase offer when no trial is configured", () => {
    const offers = [
      {
        id: "",
        basePlanIdAndroid: "monthly",
        offerTokenAndroid: "token-monthly-base",
        displayPrice: "₹299.00",
        pricingPhasesAndroid: {
          pricingPhaseList: [
            {
              billingCycleCount: 1,
              billingPeriod: "P1M",
              formattedPrice: "₹299.00",
              priceAmountMicros: "299000000",
            },
          ],
        },
      },
    ];

    const resolved = resolveSubscriptionBasePlanOffer(offers, "monthly");
    expect(resolved).toEqual({
      basePlanId: "monthly",
      offerToken: "token-monthly-base",
      displayPrice: "₹299.00",
      introBadge: null,
      hasFreeTrial: false,
    });
  });
});

describe("EntitlementService & Phase 1 AdManager hook", () => {
  it("immediately flips isAdFreeUser when premium_pass activates and reverts on expiry", async () => {
    setAdFreeUser(false);
    const storage = createMemoryStorage();
    const fetcher = vi.fn().mockResolvedValue({
      creditsBalance: 30,
      isPremium: true,
      premiumExpiresAt: "2027-01-01T00:00:00.000Z",
      premiumProductId: "premium_pass",
      premiumBasePlanId: "annual",
      unlockedReports: ["report_love_compatibility"],
      isAdFreeUser: true,
      aiDailyLimit: 50,
    });

    const service = new EntitlementService({ storage, fetcher });
    expect(getIsAdFreeUser()).toBe(false);

    await service.refresh("user-1");
    expect(getIsAdFreeUser()).toBe(true);
    expect(service.getSnapshot().creditsBalance).toBe(30);
    expect(service.hasUnlockedReport("report_love_compatibility")).toBe(true);

    // Simulate subscription expiration / RTDN revocation synced on next refresh
    fetcher.mockResolvedValueOnce({
      creditsBalance: 30,
      isPremium: false,
      premiumExpiresAt: "2026-01-01T00:00:00.000Z",
      premiumProductId: "premium_pass",
      premiumBasePlanId: "annual",
      unlockedReports: ["report_love_compatibility"],
      isAdFreeUser: false,
      aiDailyLimit: 5,
    });

    await service.refresh("user-1");
    expect(getIsAdFreeUser()).toBe(false);
    expect(service.getSnapshot().aiDailyLimit).toBe(5);
  });

  it("isolates persisted entitlements by user scope and resets on clear", async () => {
    const storage = createMemoryStorage();
    const service = new EntitlementService({
      storage,
      fetcher: vi.fn(),
    });

    await service.applyServerEntitlements(
      {
        creditsBalance: 75,
        isPremium: true,
        isAdFreeUser: true,
        unlockedReports: ["report_annual_forecast"],
        aiDailyLimit: 50,
      },
      "user-a",
    );
    expect(getIsAdFreeUser()).toBe(true);

    await service.hydrate("user-b");
    expect(service.getSnapshot().creditsBalance).toBe(0);
    expect(getIsAdFreeUser()).toBe(false);

    await service.hydrate("user-a");
    expect(service.getSnapshot().creditsBalance).toBe(75);
    expect(getIsAdFreeUser()).toBe(true);

    await service.clear("user-a");
    expect(service.getSnapshot().creditsBalance).toBe(0);
    expect(getIsAdFreeUser()).toBe(false);
  });

  it("exposes expected catalog SKU structure", () => {
    expect(CREDIT_PACK_PRODUCTS.map((p) => p.productId)).toEqual([
      "credits_pack_small",
      "credits_pack_medium",
      "credits_pack_large",
    ]);
    expect(REPORT_UNLOCK_PRODUCTS.map((p) => p.productId)).toEqual([
      "report_love_compatibility",
      "report_annual_forecast",
    ]);
    expect(PREMIUM_BASE_PLANS.map((p) => p.basePlanId)).toEqual([
      "monthly",
      "annual",
    ]);
  });
});
