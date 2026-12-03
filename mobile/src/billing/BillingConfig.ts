export const ANDROID_PACKAGE_NAME = "com.astrogalaxa.app";

export const PLAY_STORE_SUBSCRIPTIONS_URL =
  "https://play.google.com/store/account/subscriptions";

export type CreditPackSku =
  | "credits_pack_small"
  | "credits_pack_medium"
  | "credits_pack_large";

export type ReportUnlockSku =
  | "report_love_compatibility"
  | "report_annual_forecast";

export type SubscriptionSku = "premium_pass";

export type PremiumBasePlanId = "monthly" | "annual";

export type BillingProductId =
  | CreditPackSku
  | ReportUnlockSku
  | SubscriptionSku;

export type CreditPackMeta = {
  productId: CreditPackSku;
  productType: "inapp";
  consumable: true;
  credits: number;
  title: string;
  subtitle: string;
  badge?: string;
};

export type ReportUnlockMeta = {
  productId: ReportUnlockSku;
  productType: "inapp";
  consumable: false;
  reportId: ReportUnlockSku;
  title: string;
  subtitle: string;
};

export type BasePlanMeta = {
  basePlanId: PremiumBasePlanId;
  title: string;
  subtitle: string;
  periodLabel: string;
  badge?: string;
};

export const CREDIT_PACK_PRODUCTS: readonly CreditPackMeta[] = [
  {
    productId: "credits_pack_small",
    productType: "inapp",
    consumable: true,
    credits: 10,
    title: "10 Cosmic Credits",
    subtitle: "Unlock 10 extra AI readings, spreads, or match checks anytime",
  },
  {
    productId: "credits_pack_medium",
    productType: "inapp",
    consumable: true,
    credits: 30,
    title: "30 Cosmic Credits",
    subtitle: "Balanced credit reserve across tarot spreads and AI guidance",
    badge: "Best Value",
  },
  {
    productId: "credits_pack_large",
    productType: "inapp",
    consumable: true,
    credits: 75,
    title: "75 Cosmic Credits",
    subtitle: "Abundant multi-month reserve for regular seekers",
    badge: "Best Bulk",
  },
] as const;

export const REPORT_UNLOCK_PRODUCTS: readonly ReportUnlockMeta[] = [
  {
    productId: "report_love_compatibility",
    productType: "inapp",
    consumable: false,
    reportId: "report_love_compatibility",
    title: "Love & Relationship Compatibility",
    subtitle:
      "Detailed Vedic Ashtakoot & Venus-Mars synastry bond dossier (one-time unlock)",
  },
  {
    productId: "report_annual_forecast",
    productType: "inapp",
    consumable: false,
    reportId: "report_annual_forecast",
    title: "12-Month Vedic & Tarot Forecast",
    subtitle:
      "Personalized Dasha transits & quarterly lunar themes (one-time unlock)",
  },
] as const;

export const PREMIUM_SUBSCRIPTION_ID: SubscriptionSku = "premium_pass";

export const PREMIUM_BASE_PLANS: readonly BasePlanMeta[] = [
  {
    basePlanId: "monthly",
    title: "Monthly Sanctuary",
    subtitle: "Ad-free calm, unlimited tarot spreads, & 50 daily AI questions",
    periodLabel: "per month",
  },
  {
    basePlanId: "annual",
    title: "Annual Sanctuary",
    subtitle: "Full year ad-free sanctuary with full daily allowances",
    periodLabel: "per year",
    badge: "Best Value",
  },
] as const;

export const IN_APP_PRODUCT_IDS: readonly (CreditPackSku | ReportUnlockSku)[] = [
  ...CREDIT_PACK_PRODUCTS.map((p) => p.productId),
  ...REPORT_UNLOCK_PRODUCTS.map((p) => p.productId),
];

export const SUBSCRIPTION_PRODUCT_IDS: readonly SubscriptionSku[] = [
  PREMIUM_SUBSCRIPTION_ID,
];

export function isConsumableProduct(productId: string): boolean {
  return CREDIT_PACK_PRODUCTS.some((item) => item.productId === productId);
}

export function isSubscriptionProduct(productId: string): boolean {
  return productId === PREMIUM_SUBSCRIPTION_ID;
}

export function getCreditPackMeta(productId: string): CreditPackMeta | undefined {
  return CREDIT_PACK_PRODUCTS.find((item) => item.productId === productId);
}

export function getReportMeta(productId: string): ReportUnlockMeta | undefined {
  return REPORT_UNLOCK_PRODUCTS.find((item) => item.productId === productId);
}

export type StorePricingPhaseLike = {
  billingCycleCount?: number;
  billingPeriod?: string;
  formattedPrice?: string;
  priceAmountMicros?: string | number;
};

export type StoreSubscriptionOfferLike = {
  id?: string;
  basePlanIdAndroid?: string | null;
  offerTokenAndroid?: string | null;
  offerTagsAndroid?: string[] | null;
  displayPrice?: string;
  price?: number | null;
  currency?: string | null;
  pricingPhasesAndroid?: {
    pricingPhaseList?: (StorePricingPhaseLike & {
      priceCurrencyCode?: string;
    })[] | null;
  } | null;
};

export function extractSubscriptionOfferPrice(
  offers: readonly StoreSubscriptionOfferLike[] | null | undefined,
  basePlanId: PremiumBasePlanId,
): { currency: string | null; priceAmount: number | null; priceMicros: number | null } {
  if (!Array.isArray(offers)) {
    return { currency: null, priceAmount: null, priceMicros: null };
  }
  const offer =
    offers.find((o) => o.basePlanIdAndroid === basePlanId) ?? offers[0];
  if (!offer) return { currency: null, priceAmount: null, priceMicros: null };

  const phases = offer.pricingPhasesAndroid?.pricingPhaseList ?? [];
  const recurring = phases[phases.length - 1];
  const microsRaw = recurring?.priceAmountMicros;
  const priceMicros =
    microsRaw !== undefined && microsRaw !== null && Number.isFinite(Number(microsRaw))
      ? Number(microsRaw)
      : null;
  const priceAmount =
    priceMicros !== null
      ? Number((priceMicros / 1_000_000).toFixed(2))
      : typeof offer.price === "number"
        ? offer.price
        : null;
  const currency = recurring?.priceCurrencyCode || offer.currency || null;
  return { currency, priceAmount, priceMicros };
}

export type ResolvedBasePlanOffer = {
  basePlanId: PremiumBasePlanId;
  offerToken: string;
  displayPrice: string;
  introBadge: string | null;
  hasFreeTrial: boolean;
};

/** Formats ISO-8601 Google Play period strings like P3D, P1W, P1M, P1Y into readable copy. */
export function formatPlayBillingPeriod(
  isoPeriod?: string,
  cycleCount = 1,
): string | null {
  if (!isoPeriod) return null;
  const match = /^P(\d+)([DWMY])$/i.exec(isoPeriod.trim());
  if (!match) return null;
  const rawNum = Number(match[1]) * Math.max(1, cycleCount || 1);
  const unitCode = match[2].toUpperCase();
  const unitMap: Record<string, [string, string]> = {
    D: ["day", "days"],
    W: ["week", "weeks"],
    M: ["month", "months"],
    Y: ["year", "years"],
  };
  const pair = unitMap[unitCode];
  if (!pair) return null;
  return `${rawNum} ${rawNum === 1 ? pair[0] : pair[1]}`;
}

/**
 * Selects the best Play Billing SubscriptionOffer for a basePlanId.
 * Prefers multi-phase introductory/free-trial offers when present (which Google Play
 * automatically scopes to eligible users), falling back to the standard base offer.
 */
export function resolveSubscriptionBasePlanOffer(
  offers: readonly StoreSubscriptionOfferLike[] | null | undefined,
  basePlanId: PremiumBasePlanId,
): ResolvedBasePlanOffer | null {
  if (!Array.isArray(offers) || offers.length === 0) return null;

  const candidates = offers.filter(
    (offer) =>
      offer.basePlanIdAndroid === basePlanId && Boolean(offer.offerTokenAndroid),
  );
  if (candidates.length === 0) return null;

  const selected =
    candidates.find(
      (offer) =>
        (offer.pricingPhasesAndroid?.pricingPhaseList?.length ?? 0) > 1,
    ) ?? candidates[0];

  const offerToken = selected.offerTokenAndroid ?? "";
  if (!offerToken) return null;

  const phases = selected.pricingPhasesAndroid?.pricingPhaseList ?? [];
  if (phases.length > 1) {
    const first = phases[0];
    const recurring = phases[phases.length - 1];
    const periodLabel = formatPlayBillingPeriod(
      first.billingPeriod,
      first.billingCycleCount ?? 1,
    );
    const isZero = Number(first.priceAmountMicros ?? -1) === 0;
    const introBadge = isZero
      ? periodLabel
        ? `${periodLabel} Free Trial`
        : "Free Trial Included"
      : first.formattedPrice
        ? `Intro ${first.formattedPrice}${periodLabel ? ` / ${periodLabel}` : ""}`
        : null;

    return {
      basePlanId,
      offerToken,
      displayPrice: recurring.formattedPrice || selected.displayPrice || "",
      introBadge,
      hasFreeTrial: isZero,
    };
  }

  const single = phases[0];
  return {
    basePlanId,
    offerToken,
    displayPrice: single?.formattedPrice || selected.displayPrice || "",
    introBadge: null,
    hasFreeTrial: false,
  };
}
