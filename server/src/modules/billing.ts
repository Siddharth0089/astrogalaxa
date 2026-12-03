import crypto from "node:crypto";
import { Router } from "express";
import { GoogleAuth } from "google-auth-library";
import { DateTime } from "luxon";
import mongoose from "mongoose";
import { z } from "zod";
import { env } from "../common/config.js";
import { AppError, asyncRoute, AuthRequest, ok, requireAuth } from "../common/http.js";
import { BillingTransaction, Kundli, User } from "../models.js";
import { emitAdminEvent } from "./admin-telemetry.js";
import {
  computePurchaseRevenue,
  getRuntimeConfig,
  recordCreditLedger,
} from "./monetization.js";

export const FREE_TAROT_DAILY_CARDS = 3;
export const FREE_MATCH_DAILY_LIMIT = 2;
export const FREE_AI_DAILY_LIMIT = 5;
export const PREMIUM_AI_DAILY_LIMIT = 50;

export type BillingCatalogItem =
  | {
      productId: "credits_pack_small" | "credits_pack_medium" | "credits_pack_large";
      productType: "inapp";
      consumable: true;
      credits: number;
    }
  | {
      productId: "report_love_compatibility" | "report_annual_forecast";
      productType: "inapp";
      consumable: false;
      reportId: "report_love_compatibility" | "report_annual_forecast";
    }
  | {
      productId: "premium_pass";
      productType: "subs";
      consumable: false;
      basePlans: readonly string[];
    };

export const BILLING_CATALOG: Record<string, BillingCatalogItem> = {
  credits_pack_small: {
    productId: "credits_pack_small",
    productType: "inapp",
    consumable: true,
    credits: 10,
  },
  credits_pack_medium: {
    productId: "credits_pack_medium",
    productType: "inapp",
    consumable: true,
    credits: 30,
  },
  credits_pack_large: {
    productId: "credits_pack_large",
    productType: "inapp",
    consumable: true,
    credits: 75,
  },
  report_love_compatibility: {
    productId: "report_love_compatibility",
    productType: "inapp",
    consumable: false,
    reportId: "report_love_compatibility",
  },
  report_annual_forecast: {
    productId: "report_annual_forecast",
    productType: "inapp",
    consumable: false,
    reportId: "report_annual_forecast",
  },
  premium_pass: {
    productId: "premium_pass",
    productType: "subs",
    consumable: false,
    basePlans: ["monthly", "annual"],
  },
};

export type PlayOneTimeVerificationResult = {
  status: "verified" | "pending" | "canceled";
  orderId?: string;
  acknowledged: boolean;
  consumed: boolean;
  rawState: string;
};

export type PlaySubscriptionVerificationResult = {
  status: "verified" | "pending" | "canceled" | "revoked";
  active: boolean;
  orderId?: string;
  basePlanId?: string;
  expiresAt?: Date | null;
  acknowledged: boolean;
  rawState: string;
};

export interface PlayDeveloperClient {
  verifyOneTimeProduct(params: {
    packageName: string;
    productId: string;
    purchaseToken: string;
  }): Promise<PlayOneTimeVerificationResult>;
  verifySubscriptionV2(params: {
    packageName: string;
    purchaseToken: string;
  }): Promise<PlaySubscriptionVerificationResult>;
}

let cachedGoogleAuth: GoogleAuth | null = null;
let testPlayClientOverride: PlayDeveloperClient | null = null;

export function setPlayDeveloperClientForTests(
  client: PlayDeveloperClient | null,
): void {
  testPlayClientOverride = client;
}

function loadPlayCredentials(): Record<string, unknown> | null {
  const rawJson = env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    return JSON.parse(rawJson) as Record<string, unknown>;
  }
  const b64 = env.GOOGLE_PLAY_SERVICE_ACCOUNT_BASE64?.trim();
  if (b64) {
    const decoded = Buffer.from(b64, "base64").toString("utf8");
    return JSON.parse(decoded) as Record<string, unknown>;
  }
  return null;
}

async function getPlayAccessToken(): Promise<string> {
  let creds: Record<string, unknown> | null = null;
  try {
    creds = loadPlayCredentials();
  } catch {
    throw new AppError(
      503,
      "BILLING_VERIFIER_MISCONFIGURED",
      "Google Play verification credentials could not be parsed.",
    );
  }
  if (!creds) {
    throw new AppError(
      503,
      "BILLING_VERIFIER_NOT_CONFIGURED",
      "Configure GOOGLE_PLAY_SERVICE_ACCOUNT_BASE64 or GOOGLE_PLAY_SERVICE_ACCOUNT_JSON to verify purchases.",
    );
  }
  if (!cachedGoogleAuth) {
    cachedGoogleAuth = new GoogleAuth({
      credentials: creds,
      scopes: ["https://www.googleapis.com/auth/androidpublisher"],
    });
  }
  const client = await cachedGoogleAuth.getClient();
  const tokenRes = await client.getAccessToken();
  const accessToken =
    typeof tokenRes === "string" ? tokenRes : tokenRes?.token ?? "";
  if (!accessToken) {
    throw new AppError(
      503,
      "BILLING_VERIFIER_AUTH_FAILED",
      "Could not obtain Google Play Developer API access token.",
    );
  }
  return accessToken;
}

const defaultPlayClient: PlayDeveloperClient = {
  async verifyOneTimeProduct({ packageName, productId, purchaseToken }) {
    const accessToken = await getPlayAccessToken();
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(
      packageName,
    )}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(
      purchaseToken,
    )}`;

    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new AppError(
        resp.status === 404 || resp.status === 410 ? 400 : 502,
        "PLAY_VERIFICATION_FAILED",
        "Could not verify one-time purchase with Google Play.",
      );
    }
    const json = (await resp.json()) as {
      purchaseState?: number;
      consumptionState?: number;
      acknowledgementState?: number;
      orderId?: string;
    };
    const state = json.purchaseState;
    if (state === 2) {
      return {
        status: "pending",
        orderId: json.orderId,
        acknowledged: json.acknowledgementState === 1,
        consumed: json.consumptionState === 1,
        rawState: "PENDING",
      };
    }
    if (state !== 0) {
      return {
        status: "canceled",
        orderId: json.orderId,
        acknowledged: json.acknowledgementState === 1,
        consumed: json.consumptionState === 1,
        rawState: `STATE_${String(state ?? "UNKNOWN")}`,
      };
    }
    return {
      status: "verified",
      orderId: json.orderId,
      acknowledged: json.acknowledgementState === 1,
      consumed: json.consumptionState === 1,
      rawState: "PURCHASED",
    };
  },

  async verifySubscriptionV2({ packageName, purchaseToken }) {
    const accessToken = await getPlayAccessToken();
    // Strictly use Play Developer API subscriptionsv2 (never deprecated v1)
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(
      packageName,
    )}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;

    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      throw new AppError(
        resp.status === 404 || resp.status === 410 ? 400 : 502,
        "PLAY_SUBSCRIPTION_VERIFICATION_FAILED",
        "Could not verify subscription with Google Play.",
      );
    }

    const json = (await resp.json()) as {
      subscriptionState?: string;
      acknowledgementState?: string;
      latestOrderId?: string;
      lineItems?: {
        productId?: string;
        expiryTime?: string;
        offerDetails?: { basePlanId?: string; offerId?: string };
      }[];
    };

    const subState = json.subscriptionState || "SUBSCRIPTION_STATE_UNSPECIFIED";
    const lineItem = Array.isArray(json.lineItems) ? json.lineItems[0] : undefined;
    const expiryDate = lineItem?.expiryTime ? new Date(lineItem.expiryTime) : null;
    const expiryValid =
      expiryDate instanceof Date &&
      !Number.isNaN(expiryDate.getTime()) &&
      expiryDate.getTime() > Date.now();
    const acknowledged =
      json.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";

    if (
      subState === "SUBSCRIPTION_STATE_PENDING" ||
      subState === "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED"
    ) {
      return {
        status: "pending",
        active: false,
        orderId: json.latestOrderId,
        basePlanId: lineItem?.offerDetails?.basePlanId,
        expiresAt: expiryDate,
        acknowledged,
        rawState: subState,
      };
    }

    if (
      subState === "SUBSCRIPTION_STATE_ACTIVE" ||
      subState === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD"
    ) {
      return {
        status: "verified",
        active: true,
        orderId: json.latestOrderId,
        basePlanId: lineItem?.offerDetails?.basePlanId,
        expiresAt: expiryDate,
        acknowledged,
        rawState: subState,
      };
    }

    if (subState === "SUBSCRIPTION_STATE_CANCELED") {
      return {
        status: "canceled",
        active: expiryValid,
        orderId: json.latestOrderId,
        basePlanId: lineItem?.offerDetails?.basePlanId,
        expiresAt: expiryDate,
        acknowledged,
        rawState: subState,
      };
    }

    return {
      status: "revoked",
      active: false,
      orderId: json.latestOrderId,
      basePlanId: lineItem?.offerDetails?.basePlanId,
      expiresAt: expiryDate,
      acknowledged,
      rawState: subState,
    };
  },
};

function getPlayClient(): PlayDeveloperClient {
  return testPlayClientOverride ?? defaultPlayClient;
}

export function isUserPremiumActive(user: {
  isPremium?: boolean | null;
  premiumExpiresAt?: Date | string | null;
} | null | undefined): boolean {
  if (!user?.isPremium) return false;
  if (!user.premiumExpiresAt) return true;
  const expiryMs = new Date(user.premiumExpiresAt).getTime();
  return Number.isFinite(expiryMs) && expiryMs > Date.now();
}

export function buildEntitlementSnapshot(user: {
  creditsBalance?: number | null;
  isPremium?: boolean | null;
  premiumExpiresAt?: Date | string | null;
  premiumProductId?: string | null;
  premiumBasePlanId?: string | null;
  unlockedReports?: string[] | null;
}) {
  const activePremium = isUserPremiumActive(user);
  return {
    creditsBalance: Math.max(0, Number(user.creditsBalance) || 0),
    isPremium: activePremium,
    premiumExpiresAt: user.premiumExpiresAt
      ? new Date(user.premiumExpiresAt).toISOString()
      : null,
    premiumProductId: activePremium ? (user.premiumProductId ?? "premium_pass") : null,
    premiumBasePlanId: activePremium ? (user.premiumBasePlanId ?? null) : null,
    unlockedReports: Array.isArray(user.unlockedReports)
      ? user.unlockedReports
      : [],
    isAdFreeUser: activePremium,
    aiDailyLimit: activePremium ? PREMIUM_AI_DAILY_LIMIT : FREE_AI_DAILY_LIMIT,
    freeLimits: {
      tarotPerMode: FREE_TAROT_DAILY_CARDS,
      compatibilityDaily: FREE_MATCH_DAILY_LIMIT,
      aiChatDaily: activePremium ? PREMIUM_AI_DAILY_LIMIT : FREE_AI_DAILY_LIMIT,
    },
  };
}

export async function consumeWalletCreditAtomic(
  userId: string,
  amount = 1,
  context?: {
    feature: "tarot" | "match" | "ai_chat" | "other";
    referenceId?: string;
    reason?: string;
  },
): Promise<number> {
  const updated = await User.findOneAndUpdate(
    { _id: userId, creditsBalance: { $gte: amount } },
    { $inc: { creditsBalance: -amount } },
    { new: true },
  )
    .select("creditsBalance")
    .lean();
  if (!updated) {
    throw new AppError(
      402,
      "INSUFFICIENT_CREDITS",
      "You do not have enough credits. Watch a short video or visit the Store.",
    );
  }
  const balanceAfter = Math.max(0, Number(updated.creditsBalance) || 0);
  await recordCreditLedger({
    userId,
    delta: -amount,
    balanceAfter,
    kind: "spend",
    feature: context?.feature ?? "other",
    referenceId: context?.referenceId,
    reason: context?.reason,
  });
  return balanceAfter;
}

export function getUserTodayKey(user?: {
  prefs?: { timezone?: string | null } | null;
  birth?: { timezone?: string | null } | null;
} | null) {
  const rawTz = user?.prefs?.timezone || user?.birth?.timezone || "UTC";
  const zone = DateTime.now().setZone(rawTz).isValid ? rawTz : "UTC";
  const dt = DateTime.now().setZone(zone);
  return {
    zone,
    todayKey: dt.toFormat("yyyy-LL-dd"),
    startOfDay: dt.startOf("day").toJSDate(),
  };
}

function timingSafeSecretMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export const billingRouter = Router();

billingRouter.get(
  "/entitlements",
  requireAuth,
  asyncRoute(async (req: AuthRequest, res) => {
    res.setHeader("Cache-Control", "no-store");
    const u = await User.findById(req.userId);
    if (!u) throw new AppError(404, "USER_NOT_FOUND", "User not found");

    if (u.isPremium && !isUserPremiumActive(u)) {
      u.isPremium = false;
      await u.save();
    }
    const cfg = await getRuntimeConfig();
    const snap = buildEntitlementSnapshot(u);
    const activeAiDaily = snap.isPremium ? cfg.premiumAiDaily : cfg.freeAiDaily;
    ok(res, {
      ...snap,
      aiDailyLimit: activeAiDaily,
      freeLimits: {
        tarotPerMode: cfg.freeTarotPerMode,
        compatibilityDaily: cfg.freeMatchDaily,
        aiChatDaily: activeAiDaily,
      },
    });
  }),
);

billingRouter.post(
  "/verify-purchase",
  requireAuth,
  asyncRoute(async (req: AuthRequest, res) => {
    const body = z
      .object({
        productId: z.string().trim().min(1).max(120),
        productType: z.enum(["inapp", "subs"]),
        purchaseToken: z.string().trim().min(6).max(1024),
        orderId: z.string().trim().max(256).optional(),
        basePlanId: z.string().trim().max(120).optional(),
        packageName: z.string().trim().max(200).optional(),
        currency: z.string().trim().max(10).optional(),
        priceAmount: z.number().nonnegative().max(1_000_000).optional(),
        priceMicros: z.number().nonnegative().optional(),
      })
      .strict()
      .parse(req.body);

    const catalogItem = BILLING_CATALOG[body.productId];
    if (!catalogItem || catalogItem.productType !== body.productType) {
      throw new AppError(
        400,
        "UNKNOWN_PRODUCT",
        "Unknown product or productType mismatch",
      );
    }

    const packageName = body.packageName || env.GOOGLE_PLAY_PACKAGE_NAME;
    const playClient = getPlayClient();

    if (catalogItem.productType === "inapp") {
      const playRes = await playClient.verifyOneTimeProduct({
        packageName,
        productId: catalogItem.productId,
        purchaseToken: body.purchaseToken,
      });

      if (playRes.status === "pending") {
        const user = await User.findById(req.userId).lean();
        if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");

        await BillingTransaction.updateOne(
          { purchaseToken: body.purchaseToken },
          {
            $setOnInsert: {
              userId: req.userId,
              productId: catalogItem.productId,
              productType: "inapp",
              purchaseToken: body.purchaseToken,
              orderId: playRes.orderId || body.orderId,
              status: "pending",
              creditsGranted: 0,
              rawState: playRes.rawState,
            },
          },
          { upsert: true },
        ).catch(() => {});

        return ok(res, {
          verified: false,
          status: "pending",
          alreadyProcessed: false,
          isConsumable: catalogItem.consumable,
          shouldConsume: false,
          shouldAcknowledge: false,
          entitlements: buildEntitlementSnapshot(user),
        });
      }

      if (playRes.status !== "verified") {
        throw new AppError(
          400,
          "PURCHASE_NOT_COMPLETED",
          "Google Play reports this purchase was canceled or not completed.",
        );
      }

      const revenue = await computePurchaseRevenue({
        productId: catalogItem.productId,
        basePlanId: body.basePlanId,
        currency: body.currency,
        priceAmount: body.priceAmount,
        priceMicros: body.priceMicros,
      });

      let alreadyProcessed = false;
      let updatedUser: any = null;
      const dbSession = await mongoose.startSession();
      try {
        await dbSession.withTransaction(async () => {
          const existing = await BillingTransaction.findOne({
            purchaseToken: body.purchaseToken,
          }).session(dbSession);

          if (existing) {
            if (existing.userId.toString() !== req.userId) {
              throw new AppError(
                409,
                "PURCHASE_OWNED_BY_ANOTHER_USER",
                "This purchase token belongs to another account.",
              );
            }
            if (existing.status === "verified") {
              alreadyProcessed = true;
              updatedUser = await User.findById(req.userId).session(dbSession);
              return;
            }
            existing.status = "verified";
            existing.orderId = playRes.orderId || body.orderId || existing.orderId;
            existing.rawState = playRes.rawState;
            existing.creditsGranted = catalogItem.consumable
              ? catalogItem.credits
              : 0;
            existing.reportId = catalogItem.consumable
              ? undefined
              : catalogItem.reportId;
            existing.currency = revenue.currency;
            existing.grossAmount = revenue.grossAmount;
            existing.priceMicros = revenue.priceMicros;
            existing.grossUsd = revenue.grossUsd;
            existing.platformFeePct = revenue.platformFeePct;
            existing.netUsd = revenue.netUsd;
            await existing.save({ session: dbSession });
          } else {
            await BillingTransaction.create(
              [
                {
                  userId: req.userId,
                  productId: catalogItem.productId,
                  productType: "inapp",
                  purchaseToken: body.purchaseToken,
                  orderId: playRes.orderId || body.orderId,
                  status: "verified",
                  creditsGranted: catalogItem.consumable
                    ? catalogItem.credits
                    : 0,
                  reportId: catalogItem.consumable
                    ? undefined
                    : catalogItem.reportId,
                  rawState: playRes.rawState,
                  ...revenue,
                },
              ],
              { session: dbSession },
            );
          }

          const updateOp = catalogItem.consumable
            ? { $inc: { creditsBalance: catalogItem.credits } }
            : { $addToSet: { unlockedReports: catalogItem.reportId } };

          updatedUser = await User.findByIdAndUpdate(req.userId, updateOp, {
            new: true,
            session: dbSession,
          });
        });
      } catch (err) {
        if (
          typeof err === "object" &&
          err !== null &&
          "code" in err &&
          err.code === 11000
        ) {
          alreadyProcessed = true;
          updatedUser = await User.findById(req.userId);
        } else {
          throw err;
        }
      } finally {
        await dbSession.endSession();
      }

      if (!updatedUser) {
        throw new AppError(404, "USER_NOT_FOUND", "User not found");
      }

      if (!alreadyProcessed) {
        if (catalogItem.consumable) {
          await recordCreditLedger({
            userId: req.userId!,
            delta: catalogItem.credits,
            balanceAfter: updatedUser.creditsBalance,
            kind: "purchase",
            sku: catalogItem.productId,
            referenceId: playRes.orderId || body.orderId,
            reason: `Google Play pack ${catalogItem.productId}`,
          });
        }
        emitAdminEvent(
          "billing_update",
          `Play verified ${catalogItem.productId} ($${revenue.netUsd.toFixed(2)} net)`,
          { productId: catalogItem.productId, netUsd: revenue.netUsd },
        );
      }

      return ok(res, {
        verified: true,
        status: "verified",
        alreadyProcessed,
        isConsumable: catalogItem.consumable,
        shouldConsume: catalogItem.consumable && !playRes.consumed,
        shouldAcknowledge: !catalogItem.consumable && !playRes.acknowledged,
        entitlements: buildEntitlementSnapshot(updatedUser),
      });
    }

    // Subscription verification (subscriptionsv2)
    const subRes = await playClient.verifySubscriptionV2({
      packageName,
      purchaseToken: body.purchaseToken,
    });

    if (subRes.status === "pending") {
      const user = await User.findById(req.userId).lean();
      if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");
      await BillingTransaction.updateOne(
        { purchaseToken: body.purchaseToken },
        {
          $setOnInsert: {
            userId: req.userId,
            productId: catalogItem.productId,
            productType: "subs",
            basePlanId: subRes.basePlanId || body.basePlanId,
            purchaseToken: body.purchaseToken,
            orderId: subRes.orderId || body.orderId,
            status: "pending",
            expiresAt: subRes.expiresAt ?? undefined,
            rawState: subRes.rawState,
          },
        },
        { upsert: true },
      ).catch(() => {});

      return ok(res, {
        verified: false,
        status: "pending",
        alreadyProcessed: false,
        isConsumable: false,
        shouldConsume: false,
        shouldAcknowledge: false,
        entitlements: buildEntitlementSnapshot(user),
      });
    }

    if (!subRes.active) {
      await User.findByIdAndUpdate(req.userId, { $set: { isPremium: false } });
      throw new AppError(
        400,
        "SUBSCRIPTION_INACTIVE",
        "This subscription is expired, revoked, or on hold.",
      );
    }

    const resolvedPlan = subRes.basePlanId || body.basePlanId;
    const subRevenue = await computePurchaseRevenue({
      productId: catalogItem.productId,
      basePlanId: resolvedPlan,
      currency: body.currency,
      priceAmount: body.priceAmount,
      priceMicros: body.priceMicros,
    });

    let alreadyProcessed = false;
    let updatedUser: any = null;
    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        const existing = await BillingTransaction.findOne({
          purchaseToken: body.purchaseToken,
        }).session(dbSession);

        if (existing) {
          if (existing.userId.toString() !== req.userId) {
            throw new AppError(
              409,
              "PURCHASE_OWNED_BY_ANOTHER_USER",
              "This purchase token belongs to another account.",
            );
          }
          if (existing.status === "verified" || existing.status === "canceled") {
            alreadyProcessed = true;
          }
          existing.status = subRes.status === "canceled" ? "canceled" : "verified";
          existing.orderId = subRes.orderId || body.orderId || existing.orderId;
          existing.basePlanId =
            subRes.basePlanId || body.basePlanId || existing.basePlanId;
          existing.expiresAt = subRes.expiresAt ?? existing.expiresAt;
          existing.rawState = subRes.rawState;
          if (!existing.netUsd) {
            existing.currency = subRevenue.currency;
            existing.grossAmount = subRevenue.grossAmount;
            existing.priceMicros = subRevenue.priceMicros;
            existing.grossUsd = subRevenue.grossUsd;
            existing.platformFeePct = subRevenue.platformFeePct;
            existing.netUsd = subRevenue.netUsd;
          }
          await existing.save({ session: dbSession });
        } else {
          await BillingTransaction.create(
            [
              {
                userId: req.userId,
                productId: catalogItem.productId,
                productType: "subs",
                basePlanId: resolvedPlan,
                purchaseToken: body.purchaseToken,
                orderId: subRes.orderId || body.orderId,
                status: subRes.status === "canceled" ? "canceled" : "verified",
                expiresAt: subRes.expiresAt ?? undefined,
                rawState: subRes.rawState,
                ...subRevenue,
              },
            ],
            { session: dbSession },
          );
        }

        updatedUser = await User.findByIdAndUpdate(
          req.userId,
          {
            $set: {
              isPremium: true,
              premiumExpiresAt: subRes.expiresAt ?? null,
              premiumProductId: catalogItem.productId,
              premiumBasePlanId: subRes.basePlanId || body.basePlanId || null,
            },
          },
          { new: true, session: dbSession },
        );
      });
    } catch (err) {
      if (
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        err.code === 11000
      ) {
        alreadyProcessed = true;
        updatedUser = await User.findById(req.userId);
      } else {
        throw err;
      }
    } finally {
      await dbSession.endSession();
    }

    if (!updatedUser) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found");
    }

    if (!alreadyProcessed) {
      emitAdminEvent(
        "billing_update",
        `Cosmic Pass ${resolvedPlan || "subs"} verified ($${subRevenue.netUsd.toFixed(2)} net)`,
        { productId: catalogItem.productId, basePlanId: resolvedPlan, netUsd: subRevenue.netUsd },
      );
    }

    ok(res, {
      verified: true,
      status: subRes.status === "canceled" ? "canceled" : "verified",
      alreadyProcessed,
      isConsumable: false,
      shouldConsume: false,
      shouldAcknowledge: !subRes.acknowledged,
      entitlements: buildEntitlementSnapshot(updatedUser),
    });
  }),
);

/**
 * Google Cloud Pub/Sub Real-Time Developer Notifications (RTDN) Push Endpoint.
 * Handles subscription renewals, grace periods, cancellations, holds & voided refunds.
 */
billingRouter.post(
  "/rtdn-webhook",
  asyncRoute(async (req, res) => {
    const expectedToken = env.GOOGLE_PLAY_RTDN_TOKEN;
    if (!expectedToken) {
      throw new AppError(
        503,
        "RTDN_NOT_CONFIGURED",
        "GOOGLE_PLAY_RTDN_TOKEN is not configured",
      );
    }

    const authHeader = req.header("authorization")?.trim();
    const bearer =
      authHeader && authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : undefined;
    const providedToken =
      (typeof req.query.token === "string" ? req.query.token.trim() : undefined) ||
      req.header("x-rtdn-token")?.trim() ||
      bearer;

    if (!providedToken || !timingSafeSecretMatch(providedToken, expectedToken)) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid RTDN token");
    }

    const body = z
      .object({
        message: z.object({
          data: z.string().min(1),
          messageId: z.string().optional(),
        }),
      })
      .parse(req.body);

    const decodedJson = JSON.parse(
      Buffer.from(body.message.data, "base64").toString("utf8"),
    ) as {
      packageName?: string;
      testNotification?: { version?: string };
      subscriptionNotification?: {
        notificationType: number;
        purchaseToken: string;
        subscriptionId: string;
      };
      voidedPurchaseNotification?: {
        purchaseToken: string;
        orderId?: string;
      };
    };

    if (decodedJson.testNotification) {
      return ok(res, { processed: true, kind: "test" });
    }

    if (decodedJson.voidedPurchaseNotification) {
      const { purchaseToken } = decodedJson.voidedPurchaseNotification;
      const tx = await BillingTransaction.findOne({ purchaseToken });
      if (tx) {
        tx.status = "refunded";
        tx.rawState = "VOIDED";
        await tx.save();

        const u = await User.findById(tx.userId);
        if (u) {
          if (tx.productType === "subs") {
            u.isPremium = false;
            u.premiumExpiresAt = new Date();
          } else if (tx.reportId) {
            u.unlockedReports = (u.unlockedReports || []).filter(
              (r) => r !== tx.reportId,
            );
          } else if (tx.creditsGranted > 0) {
            u.creditsBalance = Math.max(
              0,
              (u.creditsBalance || 0) - tx.creditsGranted,
            );
          }
          await u.save();
        }
      }
      return ok(res, { processed: true, kind: "voided_purchase" });
    }

    if (decodedJson.subscriptionNotification) {
      const { notificationType, purchaseToken } =
        decodedJson.subscriptionNotification;
      const tx = await BillingTransaction.findOne({ purchaseToken });
      if (!tx) {
        return ok(res, { processed: false, reason: "transaction_not_found" });
      }

      // Google Play RTDN notificationType codes:
      // 1=RECOVERED, 2=RENEWED, 3=CANCELED, 4=PURCHASED, 5=ON_HOLD,
      // 6=IN_GRACE_PERIOD, 7=RESTARTED, 10=PAUSED, 12=REVOKED, 13=EXPIRED
      if (notificationType === 12 || notificationType === 5 || notificationType === 10 || notificationType === 13) {
        tx.status = notificationType === 13 ? "canceled" : "revoked";
        tx.rawState = `RTDN_${notificationType}`;
        await tx.save();
        await User.findByIdAndUpdate(tx.userId, { $set: { isPremium: false } });
        return ok(res, { processed: true, kind: "subscription_deactivated" });
      }

      const playClient = getPlayClient();
      const packageName = decodedJson.packageName || env.GOOGLE_PLAY_PACKAGE_NAME;
      const subRes = await playClient.verifySubscriptionV2({
        packageName,
        purchaseToken,
      });

      tx.status =
        subRes.status === "canceled"
          ? "canceled"
          : subRes.active
            ? "verified"
            : "revoked";
      tx.expiresAt = subRes.expiresAt ?? tx.expiresAt;
      tx.basePlanId = subRes.basePlanId ?? tx.basePlanId;
      tx.rawState = subRes.rawState;
      await tx.save();

      await User.findByIdAndUpdate(tx.userId, {
        $set: {
          isPremium: subRes.active,
          premiumExpiresAt: subRes.expiresAt ?? null,
          premiumBasePlanId: subRes.basePlanId ?? null,
        },
      });
      return ok(res, { processed: true, kind: "subscription_synced" });
    }

    ok(res, { processed: true, kind: "ignored" });
  }),
);

billingRouter.get(
  "/reports/:reportId",
  requireAuth,
  asyncRoute(async (req: AuthRequest, res) => {
    const reportId = z
      .enum(["report_love_compatibility", "report_annual_forecast"])
      .parse(req.params.reportId);

    const u = await User.findById(req.userId).lean();
    if (!u) throw new AppError(404, "USER_NOT_FOUND", "User not found");

    const unlocked = Array.isArray(u.unlockedReports)
      ? u.unlockedReports.includes(reportId)
      : false;
    if (!unlocked) {
      throw new AppError(
        403,
        "REPORT_LOCKED",
        "Unlock this detailed report in the Cosmic Store to read full guidance.",
      );
    }

    const kundli = await Kundli.findOne({ userId: req.userId }).lean();
    const moonSign = kundli?.moonSign || u.sunSign || "your natal sign";
    const asc = kundli?.ascendant?.sign || "your ascendant";
    const dasha =
      (kundli?.dasha as { current?: { planet?: string } } | undefined)?.current
        ?.planet || "Jupiter";

    if (reportId === "report_love_compatibility") {
      return ok(res, {
        reportId,
        title: "Detailed Love & Relationship Compatibility Report",
        subtitle: `Rooted in ${moonSign} Moon · ${asc} Lagna · ${dasha} Mahadasha`,
        sections: [
          {
            heading: "Emotional Chemistry & 7th House Harmony",
            body: `With ${asc} rising and ${moonSign} governing your emotional instincts, relationships flourish where communication remains gentle, transparent, and unhurried.`,
          },
          {
            heading: "Venus & Jupiter Timing Cycle",
            body: `Your active ${dasha} period highlights loyalty, long-term shared values, and mutual growth rather than impulsive decisions.`,
          },
          {
            heading: "Sacred Guidance for Harmony",
            body: "Honor emotional boundaries during intense lunar days, lead difficult conversations with empathy, and cultivate shared weekly rituals.",
          },
        ],
      });
    }

    ok(res, {
      reportId,
      title: "12-Month Personalized Vedic & Tarot Forecast",
      subtitle: `${moonSign} Moon · ${dasha} Dasha Cycle Overview`,
      sections: [
        {
          heading: "Months 1–4: Foundation & Clarity",
          body: `As your ${dasha} cycle unfolds alongside ${moonSign}, early months favor steady discipline, decluttering commitments, and strengthening creative routines.`,
        },
        {
          heading: "Months 5–8: Expansion & Connections",
          body: "Jupiterian support opens collaborative career doors and meaningful relationship conversations. Trust measured progress over sudden leaps.",
        },
        {
          heading: "Months 9–12: Consolidation & Inner Wisdom",
          body: "The final third rewards financial prudence, health balance, and reflective spiritual practices that anchor lasting peace.",
        },
      ],
    });
  }),
);

/**
 * Re-verifies an existing BillingTransaction against Google Play Developer API v3
 * and reconciles the user's credits / unlocked reports / premium subscription status.
 */
export async function reverifyBillingTransactionById(txId: string) {
  const tx = await BillingTransaction.findById(txId);
  if (!tx) {
    throw new AppError(404, "TRANSACTION_NOT_FOUND", "Billing transaction not found");
  }
  const catalogItem = BILLING_CATALOG[tx.productId];
  if (!catalogItem) {
    throw new AppError(400, "UNSUPPORTED_PRODUCT", `Unknown productId ${tx.productId}`);
  }

  const client = getPlayClient();
  const packageName = env.GOOGLE_PLAY_PACKAGE_NAME || "com.astrogalaxa.app";

  if (catalogItem.productType === "inapp") {
    const playRes = await client.verifyOneTimeProduct({
      packageName,
      productId: tx.productId,
      purchaseToken: tx.purchaseToken,
    });
    const prevStatus = tx.status;
    tx.rawState = playRes.rawState;
    if (playRes.orderId) tx.orderId = playRes.orderId;

    if (playRes.status === "verified") {
      tx.status = "verified";
      if (!tx.netUsd) {
        const rev = await computePurchaseRevenue({
          productId: tx.productId,
          basePlanId: tx.basePlanId,
          currency: tx.currency,
          priceAmount: tx.grossAmount,
          priceMicros: tx.priceMicros,
        });
        Object.assign(tx, rev);
      }
      if (prevStatus !== "verified") {
        tx.creditsGranted = catalogItem.consumable ? catalogItem.credits : 0;
        tx.reportId = catalogItem.consumable ? undefined : catalogItem.reportId;
        const incremented = await User.findByIdAndUpdate(
          tx.userId,
          catalogItem.consumable
            ? { $inc: { creditsBalance: catalogItem.credits } }
            : { $addToSet: { unlockedReports: catalogItem.reportId } },
          { new: true },
        ).lean();
        if (catalogItem.consumable) {
          await recordCreditLedger({
            userId: tx.userId.toString(),
            delta: catalogItem.credits,
            balanceAfter: incremented?.creditsBalance,
            kind: "purchase",
            sku: tx.productId,
            referenceId: tx.orderId ?? undefined,
            reason: `Re-verified pending Play purchase ${tx.productId}`,
          });
        }
      }
    } else if (playRes.status === "pending") {
      tx.status = "pending";
    } else {
      tx.status = "canceled";
    }
    await tx.save();
    const user = await User.findById(tx.userId)
      .select("email name creditsBalance isPremium premiumExpiresAt premiumProductId premiumBasePlanId unlockedReports")
      .lean();
    return { transaction: tx.toObject(), playResult: playRes, user };
  }

  const subRes = await client.verifySubscriptionV2({
    packageName,
    purchaseToken: tx.purchaseToken,
  });
  tx.rawState = subRes.rawState;
  if (subRes.orderId) tx.orderId = subRes.orderId;
  if (subRes.basePlanId) tx.basePlanId = subRes.basePlanId;
  if (subRes.expiresAt !== undefined) tx.expiresAt = subRes.expiresAt ?? undefined;
  tx.status =
    subRes.status === "verified"
      ? "verified"
      : subRes.status === "pending"
        ? "pending"
        : subRes.status === "canceled"
          ? "canceled"
          : "revoked";
  if ((tx.status === "verified" || tx.status === "canceled") && !tx.netUsd) {
    const rev = await computePurchaseRevenue({
      productId: tx.productId,
      basePlanId: tx.basePlanId || subRes.basePlanId,
      currency: tx.currency,
      priceAmount: tx.grossAmount,
      priceMicros: tx.priceMicros,
    });
    Object.assign(tx, rev);
  }
  await tx.save();

  const updatedUser = await User.findByIdAndUpdate(
    tx.userId,
    subRes.active
      ? {
          $set: {
            isPremium: true,
            premiumExpiresAt: subRes.expiresAt ?? null,
            premiumProductId: tx.productId,
            premiumBasePlanId: tx.basePlanId || subRes.basePlanId || null,
          },
        }
      : {
          $set: {
            isPremium: false,
            ...(subRes.expiresAt ? { premiumExpiresAt: subRes.expiresAt } : {}),
          },
        },
    { new: true },
  )
    .select("email name creditsBalance isPremium premiumExpiresAt premiumProductId premiumBasePlanId unlockedReports")
    .lean();

  return { transaction: tx.toObject(), playResult: subRes, user: updatedUser };
}
