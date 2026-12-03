import os from "node:os";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import mongoose from "mongoose";
import { DateTime } from "luxon";
import { z } from "zod";
import { env } from "../common/config.js";
import { AppError, asyncRoute, AuthRequest, ok, requireAdmin } from "../common/http.js";
import { cacheDelete, createRedisStore, getRedisClient } from "../common/redis.js";
import { rashis } from "../common/signs.js";
import {
  AdminAuditLog,
  AdMobDailyReport,
  AppRuntimeConfig,
  Astrologer,
  AstrologerSubscription,
  BillingTransaction,
  ChatMessage,
  ChatThread,
  CreditLedger,
  DailyHoroscope,
  DeviceToken,
  Kundli,
  MonetizationEvent,
  OtpChallenge,
  Session,
  TarotCard,
  TarotReading,
  User,
} from "../models.js";
import { tarotContent } from "../seeds/tarot-content.js";
import {
  BILLING_CATALOG,
  reverifyBillingTransactionById,
} from "./billing.js";
import { emitLiveThreadMessage } from "./core.js";
import { seedHoroscope } from "./horoscope-content.js";
import {
  DEFAULT_RUNTIME_CONFIG,
  getRuntimeConfig,
  invalidateRuntimeConfigCache,
  recordCreditLedger,
  syncAdMobFromGoogleApi,
} from "./monetization.js";
import { runDailyHoroscopePushSweep, sendExpoPushMessages } from "./notifications.js";
import {
  AdminLiveEvent,
  emitAdminEvent,
  getTelemetrySnapshot,
} from "./admin-telemetry.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, "Invalid ID format");

const adminLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 1200,
  standardHeaders: true,
  legacyHeaders: false,
  passOnStoreError: true,
  store: createRedisStore("rl:admin:"),
});

async function writeAuditLog(
  req: AuthRequest,
  params: {
    action: string;
    targetType: string;
    targetId?: string;
    summary: string;
    before?: unknown;
    after?: unknown;
    eventType?: AdminLiveEvent["type"];
  },
) {
  if (!req.userId) return;
  await AdminAuditLog.create({
    adminId: req.userId,
    adminEmail: req.userEmail || "admin",
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    summary: params.summary,
    before: params.before,
    after: params.after,
    ip: req.ip,
    requestId: typeof req.id === "string" ? req.id : undefined,
  }).catch(() => {});

  emitAdminEvent(params.eventType ?? "user_action", `${req.userEmail || "Admin"}: ${params.summary}`, {
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
  });
}

async function clearAstrologersCache() {
  await cacheDelete(
    "astrologers:v1:All",
    "astrologers:v1:Career",
    "astrologers:v1:Love",
    "astrologers:v1:Health",
  );
}

export const adminRouter = Router();
adminRouter.use(adminLimiter, requireAdmin);

adminRouter.get(
  "/me",
  asyncRoute(async (req: AuthRequest, res) => {
    const user = await User.findById(req.userId)
      .select("_id email name role createdAt")
      .lean();
    if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");
    ok(res, { admin: user });
  }),
);

adminRouter.get(
  "/overview",
  asyncRoute(async (req, res) => {
    const days = z.coerce.number().int().min(7).max(90).default(14).parse(req.query.days);
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 86_400_000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
    const seriesStart = new Date(now.getTime() - (days - 1) * 86_400_000);
    seriesStart.setUTCHours(0, 0, 0, 0);

    const [
      totalUsers,
      onboardedUsers,
      suspendedUsers,
      premiumUsers,
      adminCount,
      creditTotals,
      dauUsers,
      wauUsers,
      activeSessions,
      totalReadings,
      totalAiMessages,
      totalThreads,
      activeLiveThreads,
      deviceTokenCount,
      onlineAstrologers,
      totalAstrologers,
      txSummary,
      signDistribution,
      platformBreakdown,
      userSeries,
      readingSeries,
      messageSeries,
      txSeries,
    ] = await Promise.all([
      User.countDocuments({ deletedAt: null }),
      User.countDocuments({ deletedAt: null, onboardingComplete: true }),
      User.countDocuments({ deletedAt: null, suspendedAt: { $ne: null } }),
      User.countDocuments({
        deletedAt: null,
        isPremium: true,
        $or: [{ premiumExpiresAt: null }, { premiumExpiresAt: { $gt: now } }],
      }),
      User.countDocuments({ deletedAt: null, role: "admin" }),
      User.aggregate([
        { $match: { deletedAt: null } },
        { $group: { _id: null, totalCreditsBalance: { $sum: "$creditsBalance" } } },
      ]),
      Session.distinct("userId", { revokedAt: null, updatedAt: { $gte: oneDayAgo } }),
      Session.distinct("userId", { revokedAt: null, updatedAt: { $gte: sevenDaysAgo } }),
      Session.countDocuments({ revokedAt: null, expiresAt: { $gt: now } }),
      TarotReading.countDocuments(),
      ChatMessage.countDocuments(),
      ChatThread.countDocuments(),
      ChatThread.countDocuments({ type: "live", status: "active" }),
      DeviceToken.countDocuments(),
      Astrologer.countDocuments({ verified: true, status: "online" }),
      Astrologer.countDocuments(),
      BillingTransaction.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            creditsGranted: { $sum: "$creditsGranted" },
          },
        },
      ]),
      User.aggregate([
        { $match: { deletedAt: null, sunSign: { $nin: [null, ""] } } },
        { $group: { _id: "$sunSign", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      DeviceToken.aggregate([
        { $group: { _id: "$platform", count: { $sum: 1 } } },
      ]),
      User.aggregate([
        { $match: { deletedAt: null, createdAt: { $gte: seriesStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            count: { $sum: 1 },
          },
        },
      ]),
      TarotReading.aggregate([
        { $match: { createdAt: { $gte: seriesStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            count: { $sum: 1 },
          },
        },
      ]),
      ChatMessage.aggregate([
        { $match: { createdAt: { $gte: seriesStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            count: { $sum: 1 },
          },
        },
      ]),
      BillingTransaction.aggregate([
        { $match: { createdAt: { $gte: seriesStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            verified: {
              $sum: { $cond: [{ $eq: ["$status", "verified"] }, 1, 0] },
            },
            total: { $sum: 1 },
          },
        },
      ]),
    ]);

    const txByStatus = Object.fromEntries(
      txSummary.map((item: { _id: string; count: number; creditsGranted: number }) => [
        item._id,
        { count: item.count, creditsGranted: item.creditsGranted },
      ]),
    );

    const toDateMap = (rows: { _id: string; count: number }[]) =>
      new Map(rows.map((r) => [r._id, r.count]));
    const usersMap = toDateMap(userSeries);
    const readingsMap = toDateMap(readingSeries);
    const msgsMap = toDateMap(messageSeries);
    const txMap = new Map(
      txSeries.map((r: { _id: string; verified: number; total: number }) => [r._id, r]),
    );

    const timeline: {
      date: string;
      signups: number;
      readings: number;
      messages: number;
      purchases: number;
    }[] = [];
    for (let i = 0; i < days; i += 1) {
      const dateKey = DateTime.fromJSDate(seriesStart, { zone: "utc" })
        .plus({ days: i })
        .toFormat("yyyy-LL-dd");
      timeline.push({
        date: dateKey,
        signups: usersMap.get(dateKey) ?? 0,
        readings: readingsMap.get(dateKey) ?? 0,
        messages: msgsMap.get(dateKey) ?? 0,
        purchases: txMap.get(dateKey)?.verified ?? 0,
      });
    }

    ok(res, {
      kpis: {
        totalUsers,
        onboardedUsers,
        suspendedUsers,
        premiumUsers,
        adminCount,
        dau: dauUsers.length,
        wau: wauUsers.length,
        activeSessions,
        creditsInCirculation: creditTotals[0]?.totalCreditsBalance ?? 0,
        totalReadings,
        totalAiMessages,
        totalThreads,
        activeLiveThreads,
        deviceTokenCount,
        onlineAstrologers,
        totalAstrologers,
        billing: {
          verified: txByStatus.verified?.count ?? 0,
          pending: txByStatus.pending?.count ?? 0,
          revokedOrRefunded:
            (txByStatus.revoked?.count ?? 0) +
            (txByStatus.refunded?.count ?? 0) +
            (txByStatus.canceled?.count ?? 0),
          creditsGrantedLifetime: Object.values(txByStatus).reduce(
            (sum, v) => sum + (v.creditsGranted || 0),
            0,
          ),
        },
      },
      timeline,
      signDistribution: signDistribution.map((item: { _id: string; count: number }) => ({
        sign: item._id,
        count: item.count,
      })),
      platformBreakdown: platformBreakdown.map((item: { _id: string; count: number }) => ({
        platform: item._id || "unknown",
        count: item.count,
      })),
      telemetry: getTelemetrySnapshot(),
    });
  }),
);

adminRouter.get(
  "/system/health",
  asyncRoute(async (_req, res) => {
    const dbStart = process.hrtime.bigint();
    let dbOk = false;
    let dbLatencyMs = 0;
    try {
      if (mongoose.connection.db) {
        await mongoose.connection.db.admin().ping();
        dbOk = mongoose.connection.readyState === 1;
        dbLatencyMs = Math.max(
          1,
          Math.round(Number(process.hrtime.bigint() - dbStart) / 1_000_000),
        );
      }
    } catch {
      dbOk = false;
    }

    let redisStatus: "disabled" | "connected" | "degraded" = env.REDIS_URL ? "degraded" : "disabled";
    let redisLatencyMs: number | null = null;
    const redisClient = getRedisClient();
    if (redisClient) {
      const rStart = process.hrtime.bigint();
      try {
        const pong = await Promise.race([
          redisClient.ping(),
          new Promise<string>((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500)),
        ]);
        if (pong === "PONG") {
          redisStatus = "connected";
          redisLatencyMs = Math.max(
            1,
            Math.round(Number(process.hrtime.bigint() - rStart) / 1_000_000),
          );
        }
      } catch {
        redisStatus = "degraded";
      }
    }

    const [
      users,
      billingTransactions,
      sessions,
      threads,
      messages,
      readings,
      horoscopes,
      tarotCards,
      astrologers,
      kundlis,
      deviceTokens,
      otpChallenges,
      auditLogs,
    ] = await Promise.all([
      User.countDocuments({ deletedAt: null }),
      BillingTransaction.countDocuments(),
      Session.countDocuments({ revokedAt: null, expiresAt: { $gt: new Date() } }),
      ChatThread.countDocuments(),
      ChatMessage.countDocuments(),
      TarotReading.countDocuments(),
      DailyHoroscope.countDocuments(),
      TarotCard.countDocuments(),
      Astrologer.countDocuments(),
      Kundli.countDocuments(),
      DeviceToken.countDocuments(),
      OtpChallenge.countDocuments({ expiresAt: { $gt: new Date() } }),
      AdminAuditLog.countDocuments(),
    ]);

    const mem = process.memoryUsage();
    const runtimeCfg = await getRuntimeConfig();
    const googleAudiences = env.GOOGLE_CLIENT_IDS.split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const adminAllowlist = env.ADMIN_EMAILS.split(",")
      .map((x) => x.trim())
      .filter(Boolean);

    ok(res, {
      runtime: {
        nodeVersion: process.version,
        platform: process.platform,
        env: env.NODE_ENV,
        uptimeSeconds: Math.round(process.uptime()),
        loadAvg: os.loadavg().map((n) => Number(n.toFixed(2))),
        memoryMB: {
          rss: Math.round(mem.rss / 1048576),
          heapUsed: Math.round(mem.heapUsed / 1048576),
          heapTotal: Math.round(mem.heapTotal / 1048576),
          external: Math.round(mem.external / 1048576),
        },
      },
      database: {
        connected: dbOk,
        readyState: mongoose.connection.readyState,
        dbName: env.MONGODB_DB_NAME,
        latencyMs: dbLatencyMs,
        collections: {
          users,
          billingTransactions,
          activeSessions: sessions,
          threads,
          messages,
          tarotReadings: readings,
          dailyHoroscopes: horoscopes,
          tarotCards,
          astrologers,
          kundlis,
          deviceTokens,
          activeOtpChallenges: otpChallenges,
          auditLogs,
        },
      },
      redis: {
        status: redisStatus,
        latencyMs: redisLatencyMs,
      },
      integrations: {
        resendEmailOtp: Boolean(env.RESEND_API_KEY),
        otpLogCodesEnabled: env.OTP_LOG_CODES,
        googleOAuthConfigured: googleAudiences.length > 0,
        googleOAuthClientCount: googleAudiences.length,
        playBillingConfigured: Boolean(
          env.GOOGLE_PLAY_SERVICE_ACCOUNT_BASE64 || env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON,
        ),
        playPackageName: env.GOOGLE_PLAY_PACKAGE_NAME,
        rtdnWebhookConfigured: Boolean(env.GOOGLE_PLAY_RTDN_TOKEN),
        aiProviderConfigured: Boolean(
          env.GROQ_API_KEY || env.AI_API_KEY || env.GEMINI_API_KEY,
        ),
        aiModel: env.AI_MODEL,
        pushDeliveryConfigured: true,
        expoAccessTokenConfigured: Boolean(env.EXPO_ACCESS_TOKEN),
        cronSecretConfigured: Boolean(env.CRON_SECRET),
        admobReportingApiConfigured: Boolean(
          env.ADMOB_PUBLISHER_ID &&
            (env.GOOGLE_PLAY_SERVICE_ACCOUNT_BASE64 || env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON),
        ),
        adminAllowlistCount: adminAllowlist.length,
      },
      quotasConfig: {
        freeTarotPerMode: runtimeCfg.freeTarotPerMode,
        freeMatchDaily: runtimeCfg.freeMatchDaily,
        freeAiDaily: runtimeCfg.freeAiDaily,
        freeLiveDaily: runtimeCfg.freeLiveDaily,
        premiumAiDaily: runtimeCfg.premiumAiDaily,
        catalogSkus: Object.keys(BILLING_CATALOG),
      },
      telemetry: getTelemetrySnapshot(),
    });
  }),
);

adminRouter.get(
  "/users",
  asyncRoute(async (req, res) => {
    const query = z
      .object({
        q: z.string().trim().max(120).optional(),
        role: z.enum(["all", "user", "astrologer", "admin"]).default("all"),
        status: z
          .enum(["all", "active", "premium", "suspended", "deleted", "unboarded"])
          .default("all"),
        sort: z.enum(["newest", "credits", "name"]).default("newest"),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(25),
      })
      .parse(req.query);

    const filter: Record<string, unknown> = {};
    if (query.status === "deleted") {
      filter.deletedAt = { $ne: null };
    } else {
      filter.deletedAt = null;
      if (query.status === "suspended") {
        filter.suspendedAt = { $ne: null };
      } else if (query.status === "active") {
        filter.suspendedAt = null;
      } else if (query.status === "premium") {
        filter.isPremium = true;
      } else if (query.status === "unboarded") {
        filter.onboardingComplete = false;
      }
    }

    if (query.role !== "all") {
      filter.role = query.role;
    }

    if (query.q) {
      const escaped = query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [{ email: regex }, { name: regex }, { sunSign: regex }];
    }

    const sortSpec: Record<string, 1 | -1> =
      query.sort === "credits"
        ? { creditsBalance: -1, createdAt: -1 }
        : query.sort === "name"
          ? { name: 1, createdAt: -1 }
          : { createdAt: -1 };

    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      User.find(filter)
        .sort(sortSpec)
        .skip(skip)
        .limit(query.limit)
        .select(
          "_id email emailVerified name role gender language sunSign onboardingComplete creditsBalance isPremium premiumExpiresAt premiumBasePlanId unlockedReports suspendedAt suspensionReason deletedAt createdAt updatedAt",
        )
        .lean(),
      User.countDocuments(filter),
    ]);

    ok(res, {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  }),
);

adminRouter.get(
  "/users/:id",
  asyncRoute(async (req, res) => {
    const userId = objectIdSchema.parse(req.params.id);
    const [user, kundli, sessions, deviceTokens, transactions, readingsCount, threads] =
      await Promise.all([
        User.findById(userId).lean(),
        Kundli.findOne({ userId })
          .select("ascendant moonSign nakshatra ayanamsa computedAt engineVersion dasha.current")
          .lean(),
        Session.find({ userId })
          .sort({ updatedAt: -1 })
          .limit(20)
          .select("_id deviceId platform createdAt updatedAt expiresAt revokedAt")
          .lean(),
        DeviceToken.find({ userId })
          .select("_id platform appVersion lastSeenAt")
          .lean(),
        BillingTransaction.find({ userId })
          .sort({ createdAt: -1 })
          .limit(50)
          .lean(),
        TarotReading.countDocuments({ userId }),
        ChatThread.find({ userId })
          .sort({ updatedAt: -1 })
          .limit(15)
          .lean(),
      ]);

    if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");

    ok(res, {
      user,
      kundli,
      sessions,
      deviceTokens,
      transactions,
      stats: {
        readingsCount,
        threadsCount: threads.length,
      },
      threads,
    });
  }),
);

adminRouter.patch(
  "/users/:id",
  asyncRoute(async (req: AuthRequest, res) => {
    const userId = objectIdSchema.parse(req.params.id);
    const body = z
      .object({
        creditsDelta: z.number().int().min(-10000).max(10000).optional(),
        reason: z.string().trim().min(2).max(240).optional(),
        role: z.enum(["user", "astrologer", "admin"]).optional(),
        isPremium: z.boolean().optional(),
        premiumDays: z.number().int().min(1).max(3650).optional(),
        premiumBasePlanId: z.enum(["monthly", "annual"]).optional(),
        grantReportId: z
          .enum(["report_love_compatibility", "report_annual_forecast"])
          .optional(),
        revokeReportId: z
          .enum(["report_love_compatibility", "report_annual_forecast"])
          .optional(),
        suspend: z.boolean().optional(),
        suspensionReason: z.string().trim().max(240).optional(),
        resetDailyQuotas: z.boolean().optional(),
      })
      .strict()
      .parse(req.body);

    const existing = await User.findById(userId);
    if (!existing || existing.deletedAt) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found");
    }

    if (body.role && existing.id === req.userId && body.role !== "admin") {
      throw new AppError(400, "CANNOT_SELF_DEMOTE", "You cannot remove your own admin role.");
    }
    if (body.suspend === true && existing.id === req.userId) {
      throw new AppError(400, "CANNOT_SELF_SUSPEND", "You cannot suspend your own account.");
    }

    const beforeSnapshot = {
      role: existing.role,
      creditsBalance: existing.creditsBalance,
      isPremium: existing.isPremium,
      premiumExpiresAt: existing.premiumExpiresAt,
      unlockedReports: existing.unlockedReports,
      suspendedAt: existing.suspendedAt,
    };

    const changes: string[] = [];

    if (typeof body.creditsDelta === "number" && body.creditsDelta !== 0) {
      if (!body.reason) {
        throw new AppError(400, "REASON_REQUIRED", "Provide a reason for credit balance adjustments.");
      }
      if (body.creditsDelta < 0) {
        const deducted = await User.findOneAndUpdate(
          { _id: userId, creditsBalance: { $gte: Math.abs(body.creditsDelta) } },
          { $inc: { creditsBalance: body.creditsDelta } },
          { new: true },
        );
        if (!deducted) {
          throw new AppError(400, "INSUFFICIENT_CREDITS", "User credits balance cannot go below 0.");
        }
        existing.creditsBalance = deducted.creditsBalance;
      } else {
        const added = await User.findByIdAndUpdate(
          userId,
          { $inc: { creditsBalance: body.creditsDelta } },
          { new: true },
        );
        if (added) existing.creditsBalance = added.creditsBalance;
      }
      await recordCreditLedger({
        userId,
        delta: body.creditsDelta,
        balanceAfter: existing.creditsBalance,
        kind: "admin_adjust",
        feature: "other",
        reason: body.reason,
      });
      changes.push(`credits ${body.creditsDelta > 0 ? `+${body.creditsDelta}` : body.creditsDelta} (${body.reason})`);
    }

    if (body.role && body.role !== existing.role) {
      existing.role = body.role;
      changes.push(`role -> ${body.role}`);
    }

    if (typeof body.isPremium === "boolean") {
      existing.isPremium = body.isPremium;
      if (body.isPremium) {
        existing.premiumProductId = "premium_pass";
        if (body.premiumBasePlanId) existing.premiumBasePlanId = body.premiumBasePlanId;
        if (body.premiumDays) {
          existing.premiumExpiresAt = new Date(Date.now() + body.premiumDays * 86_400_000);
        } else if (!existing.premiumExpiresAt || existing.premiumExpiresAt.getTime() < Date.now()) {
          existing.premiumExpiresAt = new Date(Date.now() + 30 * 86_400_000);
        }
        changes.push(`premium enabled (${existing.premiumBasePlanId || "manual"})`);
      } else {
        existing.premiumExpiresAt = new Date();
        changes.push("premium revoked");
      }
    }

    if (body.grantReportId) {
      if (!existing.unlockedReports.includes(body.grantReportId)) {
        existing.unlockedReports.push(body.grantReportId);
        changes.push(`granted report ${body.grantReportId}`);
      }
    }
    if (body.revokeReportId) {
      existing.unlockedReports = existing.unlockedReports.filter((r) => r !== body.revokeReportId);
      changes.push(`revoked report ${body.revokeReportId}`);
    }

    if (body.resetDailyQuotas) {
      existing.adBonus = {
        date: "",
        tarotThreeCard: 0,
        tarotDaily: 0,
        tarotYesNo: 0,
        matchChecks: 0,
        aiQuestions: 0,
        liveMessages: 0,
      };
      existing.dailyMatchUsed = { date: "", count: 0 };
      changes.push("reset daily quotas");
    }

    if (body.suspend === true) {
      existing.suspendedAt = new Date();
      existing.suspensionReason = body.suspensionReason || body.reason || "Suspended by administrator";
      await Session.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
      changes.push(`suspended (${existing.suspensionReason})`);
    } else if (body.suspend === false) {
      existing.suspendedAt = null;
      existing.suspensionReason = null;
      changes.push("unsuspended");
    }

    await existing.save();

    if (changes.length > 0) {
      await writeAuditLog(req, {
        action: "USER_UPDATED",
        targetType: "User",
        targetId: existing.id,
        summary: `${existing.email}: ${changes.join(", ")}`,
        before: beforeSnapshot,
        after: {
          role: existing.role,
          creditsBalance: existing.creditsBalance,
          isPremium: existing.isPremium,
          premiumExpiresAt: existing.premiumExpiresAt,
          unlockedReports: existing.unlockedReports,
          suspendedAt: existing.suspendedAt,
        },
        eventType: "user_action",
      });
    }

    ok(res, { user: existing.toObject() });
  }),
);

adminRouter.post(
  "/users/:id/revoke-sessions",
  asyncRoute(async (req: AuthRequest, res) => {
    const userId = objectIdSchema.parse(req.params.id);
    const user = await User.findById(userId).select("_id email").lean();
    if (!user) throw new AppError(404, "USER_NOT_FOUND", "User not found");

    const result = await Session.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );

    await writeAuditLog(req, {
      action: "USER_SESSIONS_REVOKED",
      targetType: "User",
      targetId: userId,
      summary: `Revoked ${result.modifiedCount} active session(s) for ${user.email}`,
      after: { revokedCount: result.modifiedCount },
      eventType: "user_action",
    });

    ok(res, { revokedCount: result.modifiedCount });
  }),
);

adminRouter.get(
  "/billing/transactions",
  asyncRoute(async (req, res) => {
    const query = z
      .object({
        status: z
          .enum(["all", "verified", "pending", "revoked", "refunded", "canceled"])
          .default("all"),
        productType: z.enum(["all", "inapp", "subs"]).default("all"),
        productId: z.string().trim().max(80).optional(),
        q: z.string().trim().max(120).optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(30),
      })
      .parse(req.query);

    const filter: Record<string, unknown> = {};
    if (query.status !== "all") filter.status = query.status;
    if (query.productType !== "all") filter.productType = query.productType;
    if (query.productId) filter.productId = query.productId;

    if (query.q) {
      const escaped = query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      const matchedUsers = await User.find({ email: regex }).select("_id").limit(50).lean();
      filter.$or = [
        { orderId: regex },
        { purchaseToken: regex },
        { productId: regex },
        ...(matchedUsers.length ? [{ userId: { $in: matchedUsers.map((u) => u._id) } }] : []),
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [rawItems, total, byProduct] = await Promise.all([
      BillingTransaction.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .populate("userId", "email name creditsBalance isPremium")
        .lean(),
      BillingTransaction.countDocuments(filter),
      BillingTransaction.aggregate([
        {
          $group: {
            _id: { productId: "$productId", status: "$status" },
            count: { $sum: 1 },
            creditsGranted: { $sum: "$creditsGranted" },
          },
        },
      ]),
    ]);

    ok(res, {
      items: rawItems.map((tx: any) => ({
        ...tx,
        user: tx.userId && typeof tx.userId === "object" ? tx.userId : null,
        userId:
          tx.userId && typeof tx.userId === "object"
            ? String(tx.userId._id)
            : String(tx.userId),
      })),
      byProduct,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  }),
);

adminRouter.post(
  "/billing/transactions/:id/reverify",
  asyncRoute(async (req: AuthRequest, res) => {
    const txId = objectIdSchema.parse(req.params.id);
    const result = await reverifyBillingTransactionById(txId);

    await writeAuditLog(req, {
      action: "BILLING_REVERIFIED",
      targetType: "BillingTransaction",
      targetId: txId,
      summary: `Re-verified ${result.transaction.productId} -> status=${result.transaction.status}`,
      after: {
        status: result.transaction.status,
        rawState: result.transaction.rawState,
      },
      eventType: "billing_update",
    });

    ok(res, result);
  }),
);

adminRouter.get(
  "/astrologers",
  asyncRoute(async (_req, res) => {
    const [experts, threadStats] = await Promise.all([
      Astrologer.find().sort({ verified: -1, ratingAvg: -1 }).lean(),
      ChatThread.aggregate([
        { $match: { type: "live", astrologerId: { $ne: null } } },
        {
          $group: {
            _id: "$astrologerId",
            totalSessions: { $sum: 1 },
            activeSessions: {
              $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    const statMap = new Map(
      threadStats.map((s: { _id: mongoose.Types.ObjectId; totalSessions: number; activeSessions: number }) => [
        s._id.toString(),
        s,
      ]),
    );

    ok(res, {
      items: experts.map((exp) => {
        const stats = statMap.get(exp._id.toString());
        return {
          ...exp,
          totalSessions: stats?.totalSessions ?? 0,
          activeSessions: stats?.activeSessions ?? 0,
        };
      }),
    });
  }),
);

adminRouter.post(
  "/astrologers",
  asyncRoute(async (req: AuthRequest, res) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(80),
        specialties: z.array(z.enum(["Career", "Love", "Health", "General"])).min(1),
        languages: z.array(z.enum(["English", "Hindi", "Hinglish"])).min(1),
        experienceYears: z.number().int().min(0).max(80),
        pricePerMinute: z.number().min(0).max(500).default(0),
        status: z.enum(["online", "busy", "offline"]).default("online"),
        verified: z.boolean().default(true),
      })
      .strict()
      .parse(req.body);

    const created = await Astrologer.create({
      ...body,
      ratingAvg: 5.0,
      ratingCount: 0,
    });
    await clearAstrologersCache();

    await writeAuditLog(req, {
      action: "ASTROLOGER_CREATED",
      targetType: "Astrologer",
      targetId: created.id,
      summary: `Created astrologer ${created.name}`,
      after: created.toObject(),
      eventType: "astrologer_update",
    });

    ok(res, { astrologer: created }, 201);
  }),
);

adminRouter.patch(
  "/astrologers/:id",
  asyncRoute(async (req: AuthRequest, res) => {
    const id = objectIdSchema.parse(req.params.id);
    const body = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        specialties: z.array(z.enum(["Career", "Love", "Health", "General"])).min(1).optional(),
        languages: z.array(z.enum(["English", "Hindi", "Hinglish"])).min(1).optional(),
        experienceYears: z.number().int().min(0).max(80).optional(),
        pricePerMinute: z.number().min(0).max(500).optional(),
        status: z.enum(["online", "busy", "offline"]).optional(),
        verified: z.boolean().optional(),
      })
      .strict()
      .parse(req.body);

    const existing = await Astrologer.findById(id);
    if (!existing) throw new AppError(404, "ASTROLOGER_NOT_FOUND", "Astrologer not found");
    const before = existing.toObject();

    Object.assign(existing, body);
    await existing.save();
    await clearAstrologersCache();

    await writeAuditLog(req, {
      action: "ASTROLOGER_UPDATED",
      targetType: "Astrologer",
      targetId: id,
      summary: `Updated astrologer ${existing.name}`,
      before,
      after: existing.toObject(),
      eventType: "astrologer_update",
    });

    ok(res, { astrologer: existing });
  }),
);

adminRouter.delete(
  "/astrologers/:id",
  asyncRoute(async (req: AuthRequest, res) => {
    const id = objectIdSchema.parse(req.params.id);
    const existing = await Astrologer.findById(id).lean();
    if (!existing) throw new AppError(404, "ASTROLOGER_NOT_FOUND", "Astrologer not found");

    await Promise.all([
      Astrologer.deleteOne({ _id: id }),
      AstrologerSubscription.deleteMany({ astrologerId: id }),
    ]);
    await clearAstrologersCache();

    await writeAuditLog(req, {
      action: "ASTROLOGER_DELETED",
      targetType: "Astrologer",
      targetId: id,
      summary: `Deleted astrologer ${existing.name}`,
      before: existing,
      eventType: "astrologer_update",
    });

    ok(res, { deleted: true });
  }),
);

adminRouter.get(
  "/consultations",
  asyncRoute(async (req, res) => {
    const query = z
      .object({
        type: z.enum(["all", "live", "ai"]).default("all"),
        status: z.enum(["all", "active", "ended"]).default("all"),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(60).default(25),
      })
      .parse(req.query);

    const filter: Record<string, unknown> = {};
    if (query.type !== "all") filter.type = query.type;
    if (query.status !== "all") filter.status = query.status;

    const skip = (query.page - 1) * query.limit;
    const [threads, total] = await Promise.all([
      ChatThread.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(query.limit).lean(),
      ChatThread.countDocuments(filter),
    ]);

    const userIds = Array.from(
      new Set(threads.map((t) => t.userId?.toString()).filter((v): v is string => Boolean(v))),
    );
    const astroIds = Array.from(
      new Set(threads.map((t) => t.astrologerId?.toString()).filter((v): v is string => Boolean(v))),
    );
    const threadIds = threads.map((t) => t._id);

    const [users, astros, messageCounts] = await Promise.all([
      User.find({ _id: { $in: userIds } }).select("_id email name sunSign").lean(),
      Astrologer.find({ _id: { $in: astroIds } }).select("_id name specialties status").lean(),
      ChatMessage.aggregate([
        { $match: { threadId: { $in: threadIds } } },
        {
          $group: {
            _id: "$threadId",
            count: { $sum: 1 },
            lastMessageAt: { $max: "$createdAt" },
          },
        },
      ]),
    ]);

    const userMap = new Map(users.map((u) => [u._id.toString(), u]));
    const astroMap = new Map(astros.map((a) => [a._id.toString(), a]));
    const msgMap = new Map(
      messageCounts.map((m: { _id: mongoose.Types.ObjectId; count: number; lastMessageAt: Date }) => [
        m._id.toString(),
        m,
      ]),
    );

    ok(res, {
      items: threads.map((t) => ({
        ...t,
        user: t.userId ? userMap.get(t.userId.toString()) ?? null : null,
        astrologer: t.astrologerId ? astroMap.get(t.astrologerId.toString()) ?? null : null,
        messageCount: msgMap.get(t._id.toString())?.count ?? 0,
        lastMessageAt: msgMap.get(t._id.toString())?.lastMessageAt ?? t.startedAt,
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  }),
);

adminRouter.get(
  "/consultations/:threadId/messages",
  asyncRoute(async (req, res) => {
    const threadId = objectIdSchema.parse(req.params.threadId);
    const thread = await ChatThread.findById(threadId).lean();
    if (!thread) throw new AppError(404, "THREAD_NOT_FOUND", "Thread not found");

    const messages = await ChatMessage.find({ threadId })
      .sort({ createdAt: 1 })
      .limit(200)
      .lean();
    ok(res, { thread, messages });
  }),
);

adminRouter.post(
  "/consultations/:threadId/messages",
  asyncRoute(async (req: AuthRequest, res) => {
    const threadId = objectIdSchema.parse(req.params.threadId);
    const body = z
      .object({
        text: z.string().trim().min(1).max(2000),
        sender: z.enum(["astrologer", "system"]).default("astrologer"),
      })
      .strict()
      .parse(req.body);

    const thread = await ChatThread.findById(threadId);
    if (!thread) throw new AppError(404, "THREAD_NOT_FOUND", "Thread not found");
    if (thread.status !== "active") {
      throw new AppError(409, "SESSION_ENDED", "Cannot post to an ended session");
    }

    const msg = await ChatMessage.create({
      threadId: thread._id,
      sender: body.sender,
      text: body.text,
    });
    emitLiveThreadMessage(thread.id, msg);

    await writeAuditLog(req, {
      action: "CONSULTATION_REPLY",
      targetType: "ChatThread",
      targetId: threadId,
      summary: `Posted live ${body.sender} message in thread ${threadId}`,
      after: { text: body.text.slice(0, 120) },
      eventType: "consultation_update",
    });

    ok(res, { message: msg }, 201);
  }),
);

adminRouter.patch(
  "/consultations/:threadId/end",
  asyncRoute(async (req: AuthRequest, res) => {
    const threadId = objectIdSchema.parse(req.params.threadId);
    const thread = await ChatThread.findById(threadId);
    if (!thread) throw new AppError(404, "THREAD_NOT_FOUND", "Thread not found");

    thread.status = "ended";
    thread.endedAt = new Date();
    await thread.save();

    await writeAuditLog(req, {
      action: "CONSULTATION_FORCE_ENDED",
      targetType: "ChatThread",
      targetId: threadId,
      summary: `Force-ended ${thread.type} thread ${threadId}`,
      eventType: "consultation_update",
    });

    ok(res, { thread });
  }),
);

adminRouter.get(
  "/content/horoscopes",
  asyncRoute(async (req, res) => {
    const date = z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default(DateTime.utc().toFormat("yyyy-LL-dd"))
      .parse(req.query.date);

    const docs = await DailyHoroscope.find({ date }).lean();
    const bySign = new Map(docs.map((doc) => [doc.sign, doc]));

    const items = rashis.map((rashi) => {
      const existing = bySign.get(rashi.name);
      const fallback = seedHoroscope(rashi.name)!;
      return {
        sign: rashi.name,
        vedicName: rashi.vedicName,
        date,
        isCustomSaved: Boolean(existing),
        source: existing?.source || "seed-default",
        text: existing?.text || fallback.text,
        advice: existing?.advice || fallback.advice,
        luckyColor: existing?.luckyColor || fallback.luckyColor,
        luckyNumber: existing?.luckyNumber ?? fallback.luckyNumber,
        updatedAt: existing?.updatedAt ?? null,
      };
    });

    ok(res, { date, items });
  }),
);

adminRouter.put(
  "/content/horoscopes",
  asyncRoute(async (req: AuthRequest, res) => {
    const signNames = rashis.map((r) => r.name) as [string, ...string[]];
    const body = z
      .object({
        sign: z.enum(signNames),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        text: z.string().trim().min(5).max(1200),
        advice: z.string().trim().min(3).max(500),
        luckyColor: z.string().trim().min(2).max(40),
        luckyNumber: z.coerce.number().int().min(1).max(99),
      })
      .strict()
      .parse(req.body);

    const before = await DailyHoroscope.findOne({ sign: body.sign, date: body.date }).lean();
    const saved = await DailyHoroscope.findOneAndUpdate(
      { sign: body.sign, date: body.date },
      {
        $set: {
          sign: body.sign,
          date: body.date,
          text: body.text,
          advice: body.advice,
          luckyColor: body.luckyColor,
          luckyNumber: body.luckyNumber,
          source: "admin-editorial",
        },
      },
      { upsert: true, new: true },
    ).lean();

    await writeAuditLog(req, {
      action: "HOROSCOPE_UPSERTED",
      targetType: "DailyHoroscope",
      targetId: `${body.sign}:${body.date}`,
      summary: `Updated ${body.sign} horoscope for ${body.date}`,
      before,
      after: saved,
      eventType: "content_update",
    });

    ok(res, { horoscope: saved });
  }),
);

adminRouter.post(
  "/content/horoscopes/seed-date",
  asyncRoute(async (req: AuthRequest, res) => {
    const { date } = z
      .object({
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .default(DateTime.utc().toFormat("yyyy-LL-dd")),
      })
      .parse(req.body ?? {});

    const ops = rashis
      .map((r) => {
        const seed = seedHoroscope(r.name);
        if (!seed) return null;
        return {
          updateOne: {
            filter: { sign: r.name, date },
            update: { $setOnInsert: { sign: r.name, date, ...seed } },
            upsert: true,
          },
        };
      })
      .filter((op): op is NonNullable<typeof op> => Boolean(op));

    const result = await DailyHoroscope.bulkWrite(ops, { ordered: false });

    await writeAuditLog(req, {
      action: "HOROSCOPES_SEEDED",
      targetType: "DailyHoroscope",
      targetId: date,
      summary: `Seeded missing daily horoscopes for ${date} (${result.upsertedCount} inserted)`,
      after: { upsertedCount: result.upsertedCount },
      eventType: "content_update",
    });

    ok(res, { date, upsertedCount: result.upsertedCount });
  }),
);

adminRouter.get(
  "/content/tarot/cards",
  asyncRoute(async (_req, res) => {
    const cards = await TarotCard.find().sort({ number: 1 }).lean();
    ok(res, { totalSeedCount: tarotContent.length, cards });
  }),
);

adminRouter.patch(
  "/content/tarot/cards/:id",
  asyncRoute(async (req: AuthRequest, res) => {
    const id = objectIdSchema.parse(req.params.id);
    const body = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        keywords: z.array(z.string().trim().min(1).max(40)).min(1).max(6).optional(),
        meanings: z
          .object({
            upright: z.string().trim().min(4).max(1000).optional(),
            reversed: z.string().trim().min(4).max(1000).optional(),
            love: z.string().trim().min(4).max(1000).optional(),
            career: z.string().trim().min(4).max(1000).optional(),
            advice: z.string().trim().min(4).max(1000).optional(),
            yesNo: z.enum(["Yes", "No", "Maybe"]).optional(),
          })
          .optional(),
      })
      .strict()
      .parse(req.body);

    const card = await TarotCard.findById(id);
    if (!card) throw new AppError(404, "TAROT_CARD_NOT_FOUND", "Tarot card not found");

    const before = card.toObject();
    if (body.name) card.name = body.name;
    if (body.keywords) card.keywords = body.keywords;
    if (body.meanings) {
      card.meanings = {
        ...(typeof card.meanings === "object" && card.meanings ? card.meanings : {}),
        ...body.meanings,
      };
      card.markModified("meanings");
    }
    await card.save();

    await writeAuditLog(req, {
      action: "TAROT_CARD_UPDATED",
      targetType: "TarotCard",
      targetId: id,
      summary: `Edited Tarot card #${card.number} (${card.name})`,
      before,
      after: card.toObject(),
      eventType: "content_update",
    });

    ok(res, { card: card.toObject() });
  }),
);

adminRouter.post(
  "/content/tarot/seed",
  asyncRoute(async (req: AuthRequest, res) => {
    const result = await TarotCard.bulkWrite(
      tarotContent.map((card) => ({
        updateOne: {
          filter: { number: card.number },
          update: { $setOnInsert: card },
          upsert: true,
        },
      })),
      { ordered: false },
    );

    await writeAuditLog(req, {
      action: "TAROT_DECK_SEEDED",
      targetType: "TarotCard",
      targetId: "all",
      summary: `Synced default 78-card Tarot deck (${result.upsertedCount} inserted)`,
      after: { upsertedCount: result.upsertedCount },
      eventType: "content_update",
    });

    ok(res, { totalDeckTarget: tarotContent.length, upsertedCount: result.upsertedCount });
  }),
);

adminRouter.get(
  "/content/tarot/stats",
  asyncRoute(async (_req, res) => {
    const [byMode, byTopic, recentReadings] = await Promise.all([
      TarotReading.aggregate([{ $group: { _id: "$mode", count: { $sum: 1 } } }]),
      TarotReading.aggregate([{ $group: { _id: "$topic", count: { $sum: 1 } } }]),
      TarotReading.find()
        .sort({ createdAt: -1 })
        .limit(20)
        .select("_id userId mode topic question createdAt cards")
        .lean(),
    ]);

    ok(res, {
      byMode: byMode.map((m: { _id: string; count: number }) => ({
        mode: m._id || "threeCard",
        count: m.count,
      })),
      byTopic: byTopic.map((t: { _id: string; count: number }) => ({
        topic: t._id || "General",
        count: t.count,
      })),
      recentReadings: recentReadings.map((r) => ({
        _id: r._id,
        userId: r.userId,
        mode: r.mode,
        topic: r.topic,
        question: r.question || "",
        cardCount: Array.isArray(r.cards) ? r.cards.length : 0,
        createdAt: r.createdAt,
      })),
    });
  }),
);

adminRouter.get(
  "/notifications/status",
  asyncRoute(async (_req, res) => {
    const todayUtc = DateTime.utc().toFormat("yyyy-LL-dd");
    const [totalTokens, byPlatform, optedInUsers, pushedTodayUsers, recentTokens] = await Promise.all([
      DeviceToken.countDocuments(),
      DeviceToken.aggregate([{ $group: { _id: "$platform", count: { $sum: 1 } } }]),
      User.countDocuments({ deletedAt: null, "prefs.dailyHoroscope": { $ne: false } }),
      User.countDocuments({ deletedAt: null, lastDailyPushOn: todayUtc }),
      DeviceToken.find()
        .sort({ lastSeenAt: -1 })
        .limit(25)
        .populate("userId", "email name sunSign isPremium language")
        .lean(),
    ]);

    ok(res, {
      totalTokens,
      byPlatform: byPlatform.map((p: { _id: string; count: number }) => ({
        platform: p._id || "unknown",
        count: p.count,
      })),
      optedInUsers,
      pushedTodayUsers,
      recentTokens: recentTokens.map((t: any) => ({
        _id: t._id,
        platform: t.platform,
        appVersion: t.appVersion,
        lastSeenAt: t.lastSeenAt,
        tokenPreview: t.token ? `${String(t.token).slice(0, 18)}…${String(t.token).slice(-6)}` : "",
        user: t.userId && typeof t.userId === "object" ? t.userId : null,
      })),
    });
  }),
);

adminRouter.post(
  "/notifications/trigger-daily-sweep",
  asyncRoute(async (req: AuthRequest, res) => {
    const sent = await runDailyHoroscopePushSweep(req.log);
    await writeAuditLog(req, {
      action: "PUSH_DAILY_SWEEP_TRIGGERED",
      targetType: "NotificationSweep",
      targetId: "daily-horoscope",
      summary: `Triggered manual daily horoscope push sweep (${sent} message(s) sent)`,
      after: { sent },
      eventType: "push_campaign",
    });

    ok(res, { triggered: true, sent, at: new Date().toISOString() });
  }),
);

adminRouter.post(
  "/notifications/broadcast",
  asyncRoute(async (req: AuthRequest, res) => {
    const body = z
      .object({
        title: z.string().trim().min(2).max(120),
        body: z.string().trim().min(4).max(500),
        audience: z.enum(["all", "premium", "free", "user"]).default("all"),
        targetUserId: objectIdSchema.optional(),
        screen: z.enum(["home", "kundli", "tarot", "chat", "store"]).default("home"),
      })
      .strict()
      .parse(req.body);

    const userFilter: Record<string, unknown> = {
      deletedAt: null,
      suspendedAt: null,
    };
    if (body.audience === "user") {
      if (!body.targetUserId) {
        throw new AppError(400, "USER_ID_REQUIRED", "targetUserId is required when audience is 'user'");
      }
      userFilter._id = body.targetUserId;
    } else if (body.audience === "premium") {
      userFilter.isPremium = true;
    } else if (body.audience === "free") {
      userFilter.isPremium = { $ne: true };
    }

    const userIds = await User.distinct("_id", userFilter);
    const tokens = await DeviceToken.find({ userId: { $in: userIds } }).select("token").lean();
    const validTokens = tokens.map((t) => t.token).filter((v): v is string => Boolean(v));

    const result = await sendExpoPushMessages(
      validTokens.map((to) => ({
        to,
        title: body.title,
        body: body.body,
        sound: "default",
        data: { screen: body.screen, type: "admin_broadcast" },
      })),
      req.log,
    );

    await writeAuditLog(req, {
      action: "PUSH_BROADCAST_SENT",
      targetType: "NotificationBroadcast",
      targetId: body.audience,
      summary: `Broadcast "${body.title}" to ${body.audience} (${validTokens.length} tokens, ${result.sent} sent)`,
      after: {
        audience: body.audience,
        tokenCount: validTokens.length,
        sent: result.sent,
      },
      eventType: "push_campaign",
    });

    ok(res, { targetedTokens: validTokens.length, sent: result.sent });
  }),
);

adminRouter.delete(
  "/notifications/tokens/:id",
  asyncRoute(async (req: AuthRequest, res) => {
    const id = objectIdSchema.parse(req.params.id);
    const deleted = await DeviceToken.findByIdAndDelete(id).lean();
    if (!deleted) throw new AppError(404, "TOKEN_NOT_FOUND", "Device token not found");

    await writeAuditLog(req, {
      action: "DEVICE_TOKEN_REMOVED",
      targetType: "DeviceToken",
      targetId: id,
      summary: `Removed ${deleted.platform || "unknown"} push token`,
      eventType: "push_campaign",
    });

    ok(res, { deleted: true });
  }),
);

adminRouter.get(
  "/audit-logs",
  asyncRoute(async (req, res) => {
    const query = z
      .object({
        action: z.string().trim().max(80).optional(),
        q: z.string().trim().max(120).optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(30),
      })
      .parse(req.query);

    const filter: Record<string, unknown> = {};
    if (query.action && query.action !== "all") {
      filter.action = query.action;
    }
    if (query.q) {
      const escaped = query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [
        { adminEmail: regex },
        { summary: regex },
        { targetType: regex },
        { targetId: regex },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [items, total] = await Promise.all([
      AdminAuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean(),
      AdminAuditLog.countDocuments(filter),
    ]);

    ok(res, {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  }),
);

adminRouter.get(
  "/revenue/hybrid",
  asyncRoute(async (req, res) => {
    const days = z.coerce.number().int().min(7).max(90).default(30).parse(req.query.days);
    const cfg = await getRuntimeConfig();
    const now = new Date();
    const periodStart = DateTime.utc()
      .minus({ days: days - 1 })
      .startOf("day")
      .toJSDate();
    const periodStartKey = DateTime.fromJSDate(periodStart, { zone: "utc" }).toFormat("yyyy-LL-dd");

    const [
      totalUsers,
      payingUsersList,
      activeSubscribers,
      verifiedTxInPeriod,
      creditTotals,
      adEventsInPeriod,
      featureEventsInPeriod,
      creditLedgerInPeriod,
      admobReports,
    ] = await Promise.all([
      User.countDocuments({ deletedAt: null }),
      BillingTransaction.distinct("userId", { status: { $in: ["verified", "canceled"] } }),
      User.find({
        deletedAt: null,
        isPremium: true,
        $or: [{ premiumExpiresAt: null }, { premiumExpiresAt: { $gt: now } }],
      })
        .select("premiumBasePlanId")
        .lean(),
      BillingTransaction.find({
        status: { $in: ["verified", "canceled"] },
        createdAt: { $gte: periodStart },
      })
        .select("productId productType basePlanId currency grossAmount grossUsd netUsd creditsGranted createdAt")
        .lean(),
      User.aggregate([
        { $match: { deletedAt: null } },
        { $group: { _id: null, totalCreditsBalance: { $sum: "$creditsBalance" } } },
      ]),
      MonetizationEvent.find({
        createdAt: { $gte: periodStart },
        eventType: {
          $in: [
            "ad_impression",
            "ad_reward_earned",
            "ad_reward_dismissed",
            "ad_unavailable",
            "ad_interstitial_shown",
            "ad_interstitial_skipped",
          ],
        },
      })
        .select("eventType format feature estimatedRevenueUsd createdAt")
        .lean(),
      MonetizationEvent.aggregate([
        {
          $match: {
            createdAt: { $gte: periodStart },
            eventType: { $in: ["tarot_draw", "match_check", "ai_question", "paywall_hit", "ad_reward_earned"] },
          },
        },
        {
          $group: {
            _id: { feature: "$feature", eventType: "$eventType" },
            count: { $sum: 1 },
          },
        },
      ]),
      CreditLedger.aggregate([
        { $match: { createdAt: { $gte: periodStart } } },
        {
          $group: {
            _id: { kind: "$kind", feature: "$feature" },
            sumDelta: { $sum: "$delta" },
            count: { $sum: 1 },
          },
        },
      ]),
      AdMobDailyReport.find({ date: { $gte: periodStartKey } }).sort({ date: -1 }).lean(),
    ]);

    const feeFactor = 1 - Math.min(50, Math.max(0, cfg.playServiceFeePct)) / 100;
    const estimateTxUsd = (tx: {
      productId: string;
      basePlanId?: string | null;
      grossUsd?: number | null;
      netUsd?: number | null;
    }) => {
      if (typeof tx.netUsd === "number" && typeof tx.grossUsd === "number") {
        return { grossUsd: tx.grossUsd, netUsd: tx.netUsd };
      }
      const key =
        tx.productId === "premium_pass"
          ? `premium_pass:${tx.basePlanId || "monthly"}`
          : tx.productId;
      const gross = cfg.defaultSkuPricesUsd[key] ?? 0;
      return { grossUsd: gross, netUsd: Number((gross * feeFactor).toFixed(4)) };
    };

    const dailyMap = new Map<
      string,
      {
        date: string;
        subsNetUsd: number;
        consumablesNetUsd: number;
        reportsNetUsd: number;
        admobEstimatedUsd: number;
        admobReportedUsd: number | null;
        bannerImps: number;
        interstitialShown: number;
        rewardedEarned: number;
      }
    >();

    for (let i = 0; i < days; i += 1) {
      const date = DateTime.fromJSDate(periodStart, { zone: "utc" })
        .plus({ days: i })
        .toFormat("yyyy-LL-dd");
      dailyMap.set(date, {
        date,
        subsNetUsd: 0,
        consumablesNetUsd: 0,
        reportsNetUsd: 0,
        admobEstimatedUsd: 0,
        admobReportedUsd: null,
        bannerImps: 0,
        interstitialShown: 0,
        rewardedEarned: 0,
      });
    }

    let grossPlayUsd = 0;
    let netPlayUsd = 0;
    let subsNetUsd = 0;
    let consumablesNetUsd = 0;
    let reportsNetUsd = 0;
    const skuMap = new Map<string, { productId: string; orders: number; grossUsd: number; netUsd: number }>();

    for (const tx of verifiedTxInPeriod) {
      const { grossUsd, netUsd } = estimateTxUsd(tx);
      grossPlayUsd += grossUsd;
      netPlayUsd += netUsd;

      const dateKey = DateTime.fromJSDate(new Date(tx.createdAt), { zone: "utc" }).toFormat("yyyy-LL-dd");
      const dayBucket = dailyMap.get(dateKey);

      const isConsumable = BILLING_CATALOG[tx.productId]?.consumable === true;
      if (tx.productType === "subs") {
        subsNetUsd += netUsd;
        if (dayBucket) dayBucket.subsNetUsd += netUsd;
      } else if (isConsumable) {
        consumablesNetUsd += netUsd;
        if (dayBucket) dayBucket.consumablesNetUsd += netUsd;
      } else {
        reportsNetUsd += netUsd;
        if (dayBucket) dayBucket.reportsNetUsd += netUsd;
      }

      const skuEntry = skuMap.get(tx.productId) ?? {
        productId: tx.productId,
        orders: 0,
        grossUsd: 0,
        netUsd: 0,
      };
      skuEntry.orders += 1;
      skuEntry.grossUsd = Number((skuEntry.grossUsd + grossUsd).toFixed(2));
      skuEntry.netUsd = Number((skuEntry.netUsd + netUsd).toFixed(2));
      skuMap.set(tx.productId, skuEntry);
    }

    let bannerImpressions = 0;
    let interstitialShown = 0;
    let interstitialSkipped = 0;
    let rewardedEarned = 0;
    let rewardedDismissed = 0;
    let adUnavailable = 0;
    let admobEstimatedUsd = 0;

    for (const ev of adEventsInPeriod) {
      const dateKey = DateTime.fromJSDate(new Date(ev.createdAt), { zone: "utc" }).toFormat("yyyy-LL-dd");
      const dayBucket = dailyMap.get(dateKey);
      const rev = Number(ev.estimatedRevenueUsd || 0);
      admobEstimatedUsd += rev;
      if (dayBucket) dayBucket.admobEstimatedUsd += rev;

      if (ev.eventType === "ad_impression" && ev.format === "banner") {
        bannerImpressions += 1;
        if (dayBucket) dayBucket.bannerImps += 1;
      } else if (ev.eventType === "ad_interstitial_shown") {
        interstitialShown += 1;
        if (dayBucket) dayBucket.interstitialShown += 1;
      } else if (ev.eventType === "ad_interstitial_skipped") {
        interstitialSkipped += 1;
      } else if (ev.eventType === "ad_reward_earned") {
        rewardedEarned += 1;
        if (dayBucket) dayBucket.rewardedEarned += 1;
      } else if (ev.eventType === "ad_reward_dismissed") {
        rewardedDismissed += 1;
      } else if (ev.eventType === "ad_unavailable") {
        adUnavailable += 1;
      }
    }

    let admobSyncedUsd = 0;
    for (const rep of admobReports) {
      admobSyncedUsd += rep.estimatedEarningsUsd || 0;
      const dayBucket = dailyMap.get(rep.date);
      if (dayBucket) {
        dayBucket.admobReportedUsd = Number(
          ((dayBucket.admobReportedUsd ?? 0) + (rep.estimatedEarningsUsd || 0)).toFixed(4),
        );
      }
    }

    const dailySeries = Array.from(dailyMap.values()).map((d) => {
      const admobUsd = Number((d.admobReportedUsd ?? d.admobEstimatedUsd).toFixed(2));
      const playUsd = Number((d.subsNetUsd + d.consumablesNetUsd + d.reportsNetUsd).toFixed(2));
      return {
        date: d.date,
        subsNetUsd: Number(d.subsNetUsd.toFixed(2)),
        consumablesNetUsd: Number(d.consumablesNetUsd.toFixed(2)),
        reportsNetUsd: Number(d.reportsNetUsd.toFixed(2)),
        admobUsd,
        admobSource: d.admobReportedUsd !== null ? "reported" : "estimated",
        totalHybridUsd: Number((playUsd + admobUsd).toFixed(2)),
        bannerImps: d.bannerImps,
        interstitialShown: d.interstitialShown,
        rewardedEarned: d.rewardedEarned,
      };
    });

    const effectiveAdRevenueUsd = Number(
      dailySeries.reduce((sum, d) => sum + d.admobUsd, 0).toFixed(2),
    );
    const totalHybridNetUsd = Number((netPlayUsd + effectiveAdRevenueUsd).toFixed(2));

    let monthlySubs = 0;
    let annualSubs = 0;
    for (const sub of activeSubscribers) {
      if (sub.premiumBasePlanId === "annual") annualSubs += 1;
      else monthlySubs += 1;
    }
    const mrrUsd = Number(
      (
        (monthlySubs * (cfg.defaultSkuPricesUsd["premium_pass:monthly"] ?? 4.99) +
          annualSubs * ((cfg.defaultSkuPricesUsd["premium_pass:annual"] ?? 29.99) / 12)) *
        feeFactor
      ).toFixed(2),
    );

    const creditSummary = {
      purchased: 0,
      adminAdjusted: 0,
      spentTotal: 0,
      spentByFeature: { tarot: 0, match: 0, ai_chat: 0, other: 0 },
      currentOutstandingBalance: creditTotals[0]?.totalCreditsBalance ?? 0,
    };
    for (const row of creditLedgerInPeriod) {
      const kind = row._id?.kind;
      const feat = (row._id?.feature || "other") as keyof typeof creditSummary.spentByFeature;
      if (kind === "purchase") creditSummary.purchased += row.sumDelta;
      else if (kind === "admin_adjust") creditSummary.adminAdjusted += row.sumDelta;
      else if (kind === "spend") {
        const absSpent = Math.abs(row.sumDelta);
        creditSummary.spentTotal += absSpent;
        if (feat in creditSummary.spentByFeature) {
          creditSummary.spentByFeature[feat] += absSpent;
        } else {
          creditSummary.spentByFeature.other += absSpent;
        }
      }
    }

    const featureMap = {
      tarot: { draws: 0, adUnlocks: 0, creditSpends: creditSummary.spentByFeature.tarot, paywallHits: 0 },
      match: { checks: 0, adUnlocks: 0, creditSpends: creditSummary.spentByFeature.match, paywallHits: 0 },
      aiChat: { questions: 0, adUnlocks: 0, creditSpends: creditSummary.spentByFeature.ai_chat, paywallHits: 0 },
    };
    for (const row of featureEventsInPeriod) {
      const f = row._id?.feature;
      const evType = row._id?.eventType;
      if (f === "tarot") {
        if (evType === "tarot_draw") featureMap.tarot.draws += row.count;
        if (evType === "ad_reward_earned") featureMap.tarot.adUnlocks += row.count;
        if (evType === "paywall_hit") featureMap.tarot.paywallHits += row.count;
      } else if (f === "match") {
        if (evType === "match_check") featureMap.match.checks += row.count;
        if (evType === "ad_reward_earned") featureMap.match.adUnlocks += row.count;
        if (evType === "paywall_hit") featureMap.match.paywallHits += row.count;
      } else if (f === "ai_chat") {
        if (evType === "ai_question") featureMap.aiChat.questions += row.count;
        if (evType === "ad_reward_earned") featureMap.aiChat.adUnlocks += row.count;
        if (evType === "paywall_hit") featureMap.aiChat.paywallHits += row.count;
      }
    }

    const payingUsersCount = payingUsersList.length;
    const rewardedAttempts = rewardedEarned + rewardedDismissed;

    ok(res, {
      days,
      summary: {
        grossPlayUsd: Number(grossPlayUsd.toFixed(2)),
        netPlayUsd: Number(netPlayUsd.toFixed(2)),
        subsNetUsd: Number(subsNetUsd.toFixed(2)),
        consumablesNetUsd: Number(consumablesNetUsd.toFixed(2)),
        reportsNetUsd: Number(reportsNetUsd.toFixed(2)),
        admobEstimatedUsd: Number(admobEstimatedUsd.toFixed(2)),
        admobSyncedUsd: Number(admobSyncedUsd.toFixed(2)),
        effectiveAdRevenueUsd,
        totalHybridNetUsd,
        mrrUsd,
        arrUsd: Number((mrrUsd * 12).toFixed(2)),
        activeSubscribers: activeSubscribers.length,
        monthlySubscribers: monthlySubs,
        annualSubscribers: annualSubs,
        payingUsers: payingUsersCount,
        totalUsers,
        arpuUsd: totalUsers > 0 ? Number((totalHybridNetUsd / totalUsers).toFixed(2)) : 0,
        arppuUsd: payingUsersCount > 0 ? Number((netPlayUsd / payingUsersCount).toFixed(2)) : 0,
        conversionRatePct:
          totalUsers > 0 ? Number(((payingUsersCount / totalUsers) * 100).toFixed(2)) : 0,
      },
      dailySeries,
      admobFunnel: {
        bannerImpressions,
        interstitialShown,
        interstitialSkipped,
        rewardedEarned,
        rewardedDismissed,
        adUnavailable,
        completionRatePct:
          rewardedAttempts > 0 ? Number(((rewardedEarned / rewardedAttempts) * 100).toFixed(1)) : 0,
        ecpmConfig: {
          banner: cfg.ecpmBannerUsd,
          interstitial: cfg.ecpmInterstitialUsd,
          rewarded: cfg.ecpmRewardedUsd,
        },
      },
      featureConversion: featureMap,
      creditEconomy: creditSummary,
      skuRevenueBreakdown: Array.from(skuMap.values()).sort((a, b) => b.netUsd - a.netUsd),
      admobReports,
    });
  }),
);

adminRouter.post(
  "/revenue/admob-sync",
  asyncRoute(async (req: AuthRequest, res) => {
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(30).default(7) }).parse(req.body ?? {});
    const result = await syncAdMobFromGoogleApi(days);
    await writeAuditLog(req, {
      action: "ADMOB_REPORT_SYNCED",
      targetType: "AdMobDailyReport",
      targetId: result.publisherId,
      summary: `Synced ${result.syncedRows} AdMob report rows for past ${days} day(s)`,
      after: result,
      eventType: "billing_update",
    });
    ok(res, result);
  }),
);

adminRouter.post(
  "/revenue/admob-manual",
  asyncRoute(async (req: AuthRequest, res) => {
    const body = z
      .object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        format: z.enum(["banner", "interstitial", "rewarded", "all"]).default("all"),
        impressions: z.coerce.number().int().min(0).default(0),
        clicks: z.coerce.number().int().min(0).default(0),
        estimatedEarningsUsd: z.coerce.number().min(0),
      })
      .strict()
      .parse(req.body);

    const observedEcpmUsd =
      body.impressions > 0
        ? Number(((body.estimatedEarningsUsd / body.impressions) * 1000).toFixed(3))
        : 0;

    const saved = await AdMobDailyReport.findOneAndUpdate(
      { date: body.date, format: body.format },
      {
        $set: {
          impressions: body.impressions,
          clicks: body.clicks,
          estimatedEarningsUsd: Number(body.estimatedEarningsUsd.toFixed(4)),
          observedEcpmUsd,
          source: "manual",
        },
      },
      { upsert: true, new: true },
    ).lean();

    await writeAuditLog(req, {
      action: "ADMOB_STATEMENT_RECORDED",
      targetType: "AdMobDailyReport",
      targetId: `${body.date}:${body.format}`,
      summary: `Recorded $${body.estimatedEarningsUsd.toFixed(2)} AdMob earnings for ${body.date} (${body.format})`,
      after: saved,
      eventType: "billing_update",
    });

    ok(res, { report: saved }, 201);
  }),
);

adminRouter.get(
  "/config",
  asyncRoute(async (_req, res) => {
    const config = await getRuntimeConfig();
    ok(res, { config, defaults: DEFAULT_RUNTIME_CONFIG });
  }),
);

adminRouter.patch(
  "/config",
  asyncRoute(async (req: AuthRequest, res) => {
    const body = z
      .object({
        freeTarotPerMode: z.number().int().min(1).max(30).optional(),
        freeMatchDaily: z.number().int().min(0).max(50).optional(),
        freeAiDaily: z.number().int().min(0).max(100).optional(),
        freeLiveDaily: z.number().int().min(0).max(100).optional(),
        premiumAiDaily: z.number().int().min(1).max(500).optional(),
        adsEnabledGlobal: z.boolean().optional(),
        bannerAdsEnabled: z.boolean().optional(),
        interstitialAdsEnabled: z.boolean().optional(),
        rewardedAdsEnabled: z.boolean().optional(),
        interstitialCooldownSeconds: z.number().int().min(30).max(3600).optional(),
        interstitialActionThreshold: z.number().int().min(1).max(20).optional(),
        rewardedGraceSeconds: z.number().int().min(0).max(3600).optional(),
        playServiceFeePct: z.number().min(0).max(50).optional(),
        ecpmBannerUsd: z.number().min(0).max(100).optional(),
        ecpmInterstitialUsd: z.number().min(0).max(200).optional(),
        ecpmRewardedUsd: z.number().min(0).max(500).optional(),
      })
      .strict()
      .parse(req.body);

    const before = await getRuntimeConfig();
    await AppRuntimeConfig.findByIdAndUpdate(
      "global",
      { $set: body },
      { upsert: true, new: true },
    );
    invalidateRuntimeConfigCache();
    const after = await getRuntimeConfig();

    await writeAuditLog(req, {
      action: "RUNTIME_CONFIG_UPDATED",
      targetType: "AppRuntimeConfig",
      targetId: "global",
      summary: `Updated runtime quotas / ad / revenue controls`,
      before,
      after,
      eventType: "user_action",
    });

    ok(res, { config: after });
  }),
);
