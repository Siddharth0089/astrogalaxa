import { Router } from "express";
import rateLimit from "express-rate-limit";
import { GoogleAuth } from "google-auth-library";
import { DateTime } from "luxon";
import { z } from "zod";
import { env } from "../common/config.js";
import { AppError, asyncRoute, AuthRequest, ok, requireAuth } from "../common/http.js";
import { createRedisStore } from "../common/redis.js";
import {
  AdMobDailyReport,
  AppRuntimeConfig,
  CreditLedger,
  MonetizationEvent,
} from "../models.js";
import { emitAdminEvent } from "./admin-telemetry.js";

export type RuntimeConfigShape = {
  freeTarotPerMode: number;
  freeMatchDaily: number;
  freeAiDaily: number;
  freeLiveDaily: number;
  premiumAiDaily: number;
  adsEnabledGlobal: boolean;
  bannerAdsEnabled: boolean;
  interstitialAdsEnabled: boolean;
  rewardedAdsEnabled: boolean;
  interstitialCooldownSeconds: number;
  interstitialActionThreshold: number;
  rewardedGraceSeconds: number;
  playServiceFeePct: number;
  ecpmBannerUsd: number;
  ecpmInterstitialUsd: number;
  ecpmRewardedUsd: number;
  defaultSkuPricesUsd: Record<string, number>;
  fxToUsd: Record<string, number>;
};

export const DEFAULT_RUNTIME_CONFIG: RuntimeConfigShape = {
  freeTarotPerMode: 3,
  freeMatchDaily: 2,
  freeAiDaily: 5,
  freeLiveDaily: 5,
  premiumAiDaily: 50,
  adsEnabledGlobal: true,
  bannerAdsEnabled: true,
  interstitialAdsEnabled: true,
  rewardedAdsEnabled: true,
  interstitialCooldownSeconds: 240,
  interstitialActionThreshold: 2,
  rewardedGraceSeconds: 300,
  playServiceFeePct: 15,
  ecpmBannerUsd: 0.8,
  ecpmInterstitialUsd: 4.5,
  ecpmRewardedUsd: 12.0,
  defaultSkuPricesUsd: {
    credits_pack_small: 1.99,
    credits_pack_medium: 4.99,
    credits_pack_large: 9.99,
    report_love_compatibility: 3.99,
    report_annual_forecast: 6.99,
    "premium_pass:monthly": 4.99,
    "premium_pass:annual": 29.99,
  },
  fxToUsd: {
    USD: 1,
    INR: 0.0118,
    EUR: 1.08,
    GBP: 1.27,
    CAD: 0.73,
    AUD: 0.65,
    SGD: 0.74,
    AED: 0.272,
  },
};

let cachedRuntimeConfig: { value: RuntimeConfigShape; expiresAt: number } | null = null;

export function invalidateRuntimeConfigCache(): void {
  cachedRuntimeConfig = null;
}

export async function getRuntimeConfig(): Promise<RuntimeConfigShape> {
  const now = Date.now();
  if (cachedRuntimeConfig && cachedRuntimeConfig.expiresAt > now) {
    return cachedRuntimeConfig.value;
  }

  try {
    const doc = await AppRuntimeConfig.findById("global").lean();
    if (!doc) {
      cachedRuntimeConfig = { value: DEFAULT_RUNTIME_CONFIG, expiresAt: now + 15_000 };
      return DEFAULT_RUNTIME_CONFIG;
    }

    const merged: RuntimeConfigShape = {
      freeTarotPerMode: doc.freeTarotPerMode ?? DEFAULT_RUNTIME_CONFIG.freeTarotPerMode,
      freeMatchDaily: doc.freeMatchDaily ?? DEFAULT_RUNTIME_CONFIG.freeMatchDaily,
      freeAiDaily: doc.freeAiDaily ?? DEFAULT_RUNTIME_CONFIG.freeAiDaily,
      freeLiveDaily: doc.freeLiveDaily ?? DEFAULT_RUNTIME_CONFIG.freeLiveDaily,
      premiumAiDaily: doc.premiumAiDaily ?? DEFAULT_RUNTIME_CONFIG.premiumAiDaily,
      adsEnabledGlobal: doc.adsEnabledGlobal ?? DEFAULT_RUNTIME_CONFIG.adsEnabledGlobal,
      bannerAdsEnabled: doc.bannerAdsEnabled ?? DEFAULT_RUNTIME_CONFIG.bannerAdsEnabled,
      interstitialAdsEnabled:
        doc.interstitialAdsEnabled ?? DEFAULT_RUNTIME_CONFIG.interstitialAdsEnabled,
      rewardedAdsEnabled: doc.rewardedAdsEnabled ?? DEFAULT_RUNTIME_CONFIG.rewardedAdsEnabled,
      interstitialCooldownSeconds:
        doc.interstitialCooldownSeconds ?? DEFAULT_RUNTIME_CONFIG.interstitialCooldownSeconds,
      interstitialActionThreshold:
        doc.interstitialActionThreshold ?? DEFAULT_RUNTIME_CONFIG.interstitialActionThreshold,
      rewardedGraceSeconds:
        doc.rewardedGraceSeconds ?? DEFAULT_RUNTIME_CONFIG.rewardedGraceSeconds,
      playServiceFeePct: doc.playServiceFeePct ?? DEFAULT_RUNTIME_CONFIG.playServiceFeePct,
      ecpmBannerUsd: doc.ecpmBannerUsd ?? DEFAULT_RUNTIME_CONFIG.ecpmBannerUsd,
      ecpmInterstitialUsd:
        doc.ecpmInterstitialUsd ?? DEFAULT_RUNTIME_CONFIG.ecpmInterstitialUsd,
      ecpmRewardedUsd: doc.ecpmRewardedUsd ?? DEFAULT_RUNTIME_CONFIG.ecpmRewardedUsd,
      defaultSkuPricesUsd: {
        ...DEFAULT_RUNTIME_CONFIG.defaultSkuPricesUsd,
        ...(typeof doc.defaultSkuPricesUsd === "object" && doc.defaultSkuPricesUsd
          ? (doc.defaultSkuPricesUsd as Record<string, number>)
          : {}),
      },
      fxToUsd: {
        ...DEFAULT_RUNTIME_CONFIG.fxToUsd,
        ...(typeof doc.fxToUsd === "object" && doc.fxToUsd
          ? (doc.fxToUsd as Record<string, number>)
          : {}),
      },
    };
    cachedRuntimeConfig = { value: merged, expiresAt: now + 15_000 };
    return merged;
  } catch {
    return DEFAULT_RUNTIME_CONFIG;
  }
}

export async function computePurchaseRevenue(params: {
  productId: string;
  basePlanId?: string | null;
  currency?: string | null;
  priceAmount?: number | null;
  priceMicros?: number | null;
}) {
  const cfg = await getRuntimeConfig();
  const skuKey =
    params.productId === "premium_pass"
      ? `premium_pass:${params.basePlanId || "monthly"}`
      : params.productId;
  const fallbackUsd = cfg.defaultSkuPricesUsd[skuKey] ?? 0;

  let currency = params.currency?.trim().toUpperCase() || "USD";
  let grossAmount =
    typeof params.priceMicros === "number" && params.priceMicros >= 0
      ? Number((params.priceMicros / 1_000_000).toFixed(2))
      : typeof params.priceAmount === "number" && params.priceAmount >= 0
        ? Number(params.priceAmount.toFixed(2))
        : fallbackUsd;

  if (!params.currency && typeof params.priceAmount !== "number" && typeof params.priceMicros !== "number") {
    currency = "USD";
    grossAmount = fallbackUsd;
  }

  const fx = cfg.fxToUsd[currency];
  const grossUsd =
    typeof fx === "number" && fx > 0
      ? Number((grossAmount * fx).toFixed(4))
      : fallbackUsd;

  const platformFeePct = Math.min(50, Math.max(0, cfg.playServiceFeePct));
  const netUsd = Number((grossUsd * (1 - platformFeePct / 100)).toFixed(4));

  return {
    currency,
    grossAmount,
    priceMicros:
      typeof params.priceMicros === "number"
        ? Math.round(params.priceMicros)
        : Math.round(grossAmount * 1_000_000),
    grossUsd,
    platformFeePct,
    netUsd,
  };
}

export async function recordCreditLedger(params: {
  userId: string;
  delta: number;
  balanceAfter?: number;
  kind: "purchase" | "spend" | "admin_adjust" | "promo";
  feature?: "tarot" | "match" | "ai_chat" | "live" | "other";
  sku?: string;
  referenceId?: string;
  reason?: string;
}) {
  await CreditLedger.create({
    userId: params.userId,
    delta: params.delta,
    balanceAfter: params.balanceAfter,
    kind: params.kind,
    feature: params.feature,
    sku: params.sku,
    referenceId: params.referenceId,
    reason: params.reason,
  }).catch(() => {});
}

export async function recordMonetizationEvent(params: {
  userId?: string;
  eventType:
    | "ad_impression"
    | "ad_reward_earned"
    | "ad_reward_dismissed"
    | "ad_unavailable"
    | "ad_interstitial_shown"
    | "ad_interstitial_skipped"
    | "paywall_hit"
    | "match_check"
    | "tarot_draw"
    | "ai_question"
    | "live_message";
  format?: "banner" | "interstitial" | "rewarded";
  feature?: "tarot" | "match" | "ai_chat" | "live" | "horoscope" | "store";
  mode?: string;
  screen?: string;
  platform?: string;
  meta?: Record<string, unknown>;
}) {
  const cfg = await getRuntimeConfig();
  let estimatedRevenueUsd = 0;

  if (params.eventType === "ad_impression" && params.format === "banner") {
    estimatedRevenueUsd = Number((cfg.ecpmBannerUsd / 1000).toFixed(6));
  } else if (
    params.eventType === "ad_interstitial_shown" ||
    (params.eventType === "ad_impression" && params.format === "interstitial")
  ) {
    estimatedRevenueUsd = Number((cfg.ecpmInterstitialUsd / 1000).toFixed(6));
  } else if (
    params.eventType === "ad_reward_earned" ||
    (params.eventType === "ad_impression" && params.format === "rewarded")
  ) {
    estimatedRevenueUsd = Number((cfg.ecpmRewardedUsd / 1000).toFixed(6));
  }

  await MonetizationEvent.create({
    ...params,
    estimatedRevenueUsd,
  }).catch(() => {});

  if (
    params.eventType === "ad_reward_earned" ||
    params.eventType === "ad_interstitial_shown" ||
    params.eventType === "paywall_hit"
  ) {
    emitAdminEvent(
      "billing_update",
      `${params.eventType.replace(/_/g, " ")}${params.feature ? ` (${params.feature})` : ""}${params.format ? ` [${params.format}]` : ""}`,
      { format: params.format, feature: params.feature, estimatedRevenueUsd },
    );
  }
}

function loadServiceAccountJson(): Record<string, unknown> | null {
  const raw = env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
  if (raw) return JSON.parse(raw) as Record<string, unknown>;
  const b64 = env.GOOGLE_PLAY_SERVICE_ACCOUNT_BASE64?.trim();
  if (b64) return JSON.parse(Buffer.from(b64, "base64").toString("utf8")) as Record<string, unknown>;
  return null;
}

export async function syncAdMobFromGoogleApi(days = 7): Promise<{
  syncedRows: number;
  publisherId: string;
}> {
  const publisherId = env.ADMOB_PUBLISHER_ID?.trim();
  if (!publisherId) {
    throw new AppError(
      503,
      "ADMOB_NOT_CONFIGURED",
      "Set ADMOB_PUBLISHER_ID and Google service account credentials to sync directly from AdMob Reporting API, or enter manual AdMob daily statements.",
    );
  }
  const creds = loadServiceAccountJson();
  if (!creds) {
    throw new AppError(
      503,
      "SERVICE_ACCOUNT_MISSING",
      "Configure GOOGLE_PLAY_SERVICE_ACCOUNT_BASE64 or GOOGLE_PLAY_SERVICE_ACCOUNT_JSON.",
    );
  }

  const auth = new GoogleAuth({
    credentials: creds,
    scopes: ["https://www.googleapis.com/auth/admob.readonly"],
  });
  const client = await auth.getClient();
  const tokenRes = await client.getAccessToken();
  const accessToken = typeof tokenRes === "string" ? tokenRes : tokenRes?.token ?? "";
  if (!accessToken) {
    throw new AppError(503, "ADMOB_AUTH_FAILED", "Could not obtain AdMob OAuth token.");
  }

  const endDt = DateTime.utc();
  const startDt = endDt.minus({ days: Math.max(1, days - 1) });

  const normalizedPub = publisherId.startsWith("accounts/")
    ? publisherId
    : `accounts/${publisherId}`;
  const resp = await fetch(
    `https://admob.googleapis.com/v1/${normalizedPub}/networkReport:generate`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        reportSpec: {
          dateRange: {
            startDate: { year: startDt.year, month: startDt.month, day: startDt.day },
            endDate: { year: endDt.year, month: endDt.month, day: endDt.day },
          },
          dimensions: ["DATE", "FORMAT"],
          metrics: ["IMPRESSIONS", "CLICKS", "ESTIMATED_EARNINGS", "OBSERVED_ECPM", "MATCH_RATE"],
        },
      }),
      signal: AbortSignal.timeout(12_000),
    },
  );

  if (!resp.ok) {
    throw new AppError(502, "ADMOB_API_ERROR", `AdMob Reporting API returned HTTP ${resp.status}`);
  }

  const rows = (await resp.json()) as {
    row?: {
      dimensionValues?: {
        DATE?: { value?: string };
        FORMAT?: { value?: string };
      };
      metricValues?: {
        IMPRESSIONS?: { integerValue?: string };
        CLICKS?: { integerValue?: string };
        ESTIMATED_EARNINGS?: { microsValue?: string };
        OBSERVED_ECPM?: { microsValue?: string };
        MATCH_RATE?: { doubleValue?: number };
      };
    };
  }[];

  let syncedRows = 0;
  for (const item of rows) {
    const row = item?.row;
    const rawDate = row?.dimensionValues?.DATE?.value;
    if (!rawDate || rawDate.length !== 8) continue;
    const isoDate = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
    const rawFormat = (row?.dimensionValues?.FORMAT?.value || "ALL").toLowerCase();
    const format: "banner" | "interstitial" | "rewarded" | "all" =
      rawFormat === "banner" || rawFormat === "interstitial" || rawFormat === "rewarded"
        ? rawFormat
        : "all";

    const impressions = Number(row?.metricValues?.IMPRESSIONS?.integerValue || 0);
    const clicks = Number(row?.metricValues?.CLICKS?.integerValue || 0);
    const earningsUsd = Number(
      (Number(row?.metricValues?.ESTIMATED_EARNINGS?.microsValue || 0) / 1_000_000).toFixed(4),
    );
    const observedEcpmUsd = Number(
      (Number(row?.metricValues?.OBSERVED_ECPM?.microsValue || 0) / 1_000_000).toFixed(4),
    );
    const matchRate = row?.metricValues?.MATCH_RATE?.doubleValue;

    await AdMobDailyReport.findOneAndUpdate(
      { date: isoDate, format },
      {
        $set: {
          impressions,
          clicks,
          estimatedEarningsUsd: earningsUsd,
          observedEcpmUsd,
          matchRate,
          source: "admob_api",
        },
      },
      { upsert: true },
    );
    syncedRows += 1;
  }

  return { syncedRows, publisherId };
}

export const monetizationRouter = Router();

const adEventLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 600,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  store: createRedisStore("rl:ad-event:"),
});

monetizationRouter.get(
  "/runtime-config",
  asyncRoute(async (_req, res) => {
    const cfg = await getRuntimeConfig();
    ok(res, {
      freeTarotPerMode: cfg.freeTarotPerMode,
      freeMatchDaily: cfg.freeMatchDaily,
      freeAiDaily: cfg.freeAiDaily,
      freeLiveDaily: cfg.freeLiveDaily,
      premiumAiDaily: cfg.premiumAiDaily,
      adsEnabledGlobal: cfg.adsEnabledGlobal,
      bannerAdsEnabled: cfg.bannerAdsEnabled,
      interstitialAdsEnabled: cfg.interstitialAdsEnabled,
      rewardedAdsEnabled: cfg.rewardedAdsEnabled,
      interstitialCooldownSeconds: cfg.interstitialCooldownSeconds,
      interstitialActionThreshold: cfg.interstitialActionThreshold,
      rewardedGraceSeconds: cfg.rewardedGraceSeconds,
    });
  }),
);

monetizationRouter.post(
  "/ad-event",
  adEventLimiter,
  requireAuth,
  asyncRoute(async (req: AuthRequest, res) => {
    const body = z
      .object({
        eventType: z.enum([
          "ad_impression",
          "ad_reward_earned",
          "ad_reward_dismissed",
          "ad_unavailable",
          "ad_interstitial_shown",
          "ad_interstitial_skipped",
        ]),
        format: z.enum(["banner", "interstitial", "rewarded"]).optional(),
        feature: z.enum(["tarot", "match", "ai_chat", "live", "horoscope", "store"]).optional(),
        screen: z.string().trim().max(60).optional(),
        platform: z.enum(["android", "ios", "web"]).optional(),
        reason: z.string().trim().max(120).optional(),
      })
      .strict()
      .parse(req.body);

    await recordMonetizationEvent({
      userId: req.userId,
      eventType: body.eventType,
      format: body.format,
      feature: body.feature,
      screen: body.screen,
      platform: body.platform,
      meta: body.reason ? { reason: body.reason } : undefined,
    });

    ok(res, { recorded: true }, 201);
  }),
);
