import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";

let replica: MongoMemoryReplSet;
let app: express.Express;
let models: typeof import("../models.js");
let billingModule: typeof import("./billing.js");
const secret = "test-jwt-secret-32-characters-long";

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("MONGODB_URI", replica.getUri());
  vi.stubEnv("JWT_SECRET", secret);
  vi.stubEnv("OTP_HMAC_SECRET", "test-otp-secret-32-characters-long");
  vi.stubEnv("OTP_LOG_CODES", "true");
  vi.stubEnv("ADMIN_EMAILS", "admin-allow@example.test");

  await mongoose.connect(replica.getUri());
  models = await import("../models.js");
  billingModule = await import("./billing.js");
  const { authRouter } = await import("./auth.js");
  const { billingRouter } = await import("./billing.js");
  const { monetizationRouter } = await import("./monetization.js");
  const { tarotRouter } = await import("./core.js");
  const { adminRouter } = await import("./admin.js");
  const { telemetryMiddleware } = await import("./admin-telemetry.js");
  const { errorHandler, ok } = await import("../common/http.js");
  const { requireAuth } = await import("../common/http.js");

  app = express();
  app.use(express.json());
  app.use(telemetryMiddleware);
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/billing", billingRouter);
  app.use("/api/v1/monetization", monetizationRouter);
  app.use("/api/v1/tarot", tarotRouter);
  app.use("/api/v1/admin", adminRouter);
  app.get("/api/v1/me-ping", requireAuth, (_req, res) => ok(res, { pong: true }));
  app.use(errorHandler);

  await Promise.all([
    models.User.init(),
    models.Session.init(),
    models.BillingTransaction.init(),
    models.AdminAuditLog.init(),
    models.Astrologer.init(),
    models.DailyHoroscope.init(),
    models.TarotCard.init(),
    models.CreditLedger.init(),
    models.MonetizationEvent.init(),
    models.AdMobDailyReport.init(),
    models.AppRuntimeConfig.init(),
  ]);
}, 120_000);

afterEach(() => {
  billingModule.setPlayDeveloperClientForTests(null);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (replica) await replica.stop();
});

async function createAuthedAccount(email: string, role: "user" | "admin") {
  const user = await models.User.create({ email, emailVerified: true, role });
  const session = await models.Session.create({
    userId: user._id,
    refreshTokenHash: `rt-${email}-${Date.now()}`,
    expiresAt: new Date(Date.now() + 600_000),
  });
  const token = jwt.sign(
    { sub: user._id.toString(), sid: session._id.toString(), role },
    secret,
  );
  return { user, session, token };
}

describe("Admin security, monitoring, management & audit trails", () => {
  it("enforces admin RBAC and blocks non-admin users cleanly", async () => {
    const regular = await createAuthedAccount("regular@example.test", "user");
    const admin = await createAuthedAccount("boss@example.test", "admin");

    const denied = await request(app)
      .get("/api/v1/admin/overview")
      .set("Authorization", `Bearer ${regular.token}`);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("ADMIN_REQUIRED");

    const allowed = await request(app)
      .get("/api/v1/admin/overview")
      .set("Authorization", `Bearer ${admin.token}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.kpis.totalUsers).toBeGreaterThanOrEqual(2);
  });

  it("supports user wallet adjustment, suspension revocation, and audit logging", async () => {
    const admin = await createAuthedAccount("ops@example.test", "admin");
    const seeker = await createAuthedAccount("seeker@example.test", "user");

    // Credit grant with audit reason
    const grantRes = await request(app)
      .patch(`/api/v1/admin/users/${seeker.user._id}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ creditsDelta: 25, reason: "Support compensation", isPremium: true, premiumDays: 14 });
    expect(grantRes.status).toBe(200);
    expect(grantRes.body.data.user.creditsBalance).toBe(25);
    expect(grantRes.body.data.user.isPremium).toBe(true);

    // Prevent negative wallet balance
    const overDeduct = await request(app)
      .patch(`/api/v1/admin/users/${seeker.user._id}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ creditsDelta: -100, reason: "Should fail" });
    expect(overDeduct.status).toBe(400);
    expect(overDeduct.body.error.code).toBe("INSUFFICIENT_CREDITS");

    // Suspend user -> immediately blocks user API access
    const suspendRes = await request(app)
      .patch(`/api/v1/admin/users/${seeker.user._id}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ suspend: true, suspensionReason: "Abuse report" });
    expect(suspendRes.status).toBe(200);

    const blocked = await request(app)
      .get("/api/v1/me-ping")
      .set("Authorization", `Bearer ${seeker.token}`);
    expect([401, 403]).toContain(blocked.status);

    // Audit trail recorded mutations
    const logs = await request(app)
      .get("/api/v1/admin/audit-logs")
      .set("Authorization", `Bearer ${admin.token}`);
    expect(logs.status).toBe(200);
    expect(logs.body.data.items.length).toBeGreaterThanOrEqual(2);
    expect(logs.body.data.items[0].adminEmail).toBe("ops@example.test");
  });

  it("manages astrologers CRUD, daily horoscopes, tarot seed, and system health", async () => {
    const admin = await createAuthedAccount("content-admin@example.test", "admin");

    const astroCreate = await request(app)
      .post("/api/v1/admin/astrologers")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({
        name: "Acharya Kabir",
        specialties: ["Career", "Love"],
        languages: ["English", "Hindi"],
        experienceYears: 11,
        pricePerMinute: 0,
        status: "online",
        verified: true,
      });
    expect(astroCreate.status).toBe(201);
    const astroId = astroCreate.body.data.astrologer._id;

    const astroPatch = await request(app)
      .patch(`/api/v1/admin/astrologers/${astroId}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ status: "busy" });
    expect(astroPatch.status).toBe(200);
    expect(astroPatch.body.data.astrologer.status).toBe("busy");

    const horoUpsert = await request(app)
      .put("/api/v1/admin/content/horoscopes")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({
        sign: "Aries",
        date: "2026-12-03",
        text: "Bold clarity arrives cleanly today.",
        advice: "Stay focused on one heartfelt decision.",
        luckyColor: "Gold",
        luckyNumber: 9,
      });
    expect(horoUpsert.status).toBe(200);
    expect(horoUpsert.body.data.horoscope.source).toBe("admin-editorial");

    const seedTarot = await request(app)
      .post("/api/v1/admin/content/tarot/seed")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({});
    expect(seedTarot.status).toBe(200);
    expect(seedTarot.body.data.totalDeckTarget).toBe(78);

    const health = await request(app)
      .get("/api/v1/admin/system/health")
      .set("Authorization", `Bearer ${admin.token}`);
    expect(health.status).toBe(200);
    expect(health.body.data.database.connected).toBe(true);
    expect(health.body.data.telemetry.totalRequests).toBeGreaterThan(0);
  });

  it("re-verifies pending Play transactions cleanly from billing manager endpoint", async () => {
    const admin = await createAuthedAccount("billing-ops@example.test", "admin");
    const customer = await createAuthedAccount("buyer@example.test", "user");

    const tx = await models.BillingTransaction.create({
      userId: customer.user._id,
      productId: "credits_pack_small",
      productType: "inapp",
      purchaseToken: "tok-reverify-001",
      status: "pending",
      rawState: "PENDING",
    });

    billingModule.setPlayDeveloperClientForTests({
      async verifyOneTimeProduct() {
        return {
          status: "verified",
          orderId: "GPA.REVERIFY.001",
          acknowledged: false,
          consumed: false,
          rawState: "PURCHASED",
        };
      },
      async verifySubscriptionV2() {
        throw new Error("unexpected");
      },
    });

    const reverifyRes = await request(app)
      .post(`/api/v1/admin/billing/transactions/${tx._id}/reverify`)
      .set("Authorization", `Bearer ${admin.token}`);
    expect(reverifyRes.status).toBe(200);
    expect(reverifyRes.body.data.transaction.status).toBe("verified");
    expect(reverifyRes.body.data.user.creditsBalance).toBe(10);
  });

  it("aggregates hybrid Play + AdMob revenue, credit economy, and updates live runtime config", async () => {
    const admin = await createAuthedAccount("rev-admin@example.test", "admin");
    const buyer = await createAuthedAccount("hybrid-buyer@example.test", "user");

    billingModule.setPlayDeveloperClientForTests({
      async verifyOneTimeProduct() {
        return {
          status: "verified",
          orderId: "GPA.HYB.001",
          acknowledged: false,
          consumed: false,
          rawState: "PURCHASED",
        };
      },
      async verifySubscriptionV2() {
        return {
          status: "verified",
          active: true,
          orderId: "GPA.SUB.HYB.001",
          basePlanId: "monthly",
          expiresAt: new Date(Date.now() + 30 * 86_400_000),
          acknowledged: true,
          rawState: "SUBSCRIPTION_STATE_ACTIVE",
        };
      },
    });

    // Purchase pack with INR price
    const packRes = await request(app)
      .post("/api/v1/billing/verify-purchase")
      .set("Authorization", `Bearer ${buyer.token}`)
      .send({
        productId: "credits_pack_medium",
        productType: "inapp",
        purchaseToken: "tok-hybrid-pack-1",
        currency: "INR",
        priceAmount: 420,
      });
    expect(packRes.status).toBe(200);

    // Record AdMob events from mobile
    const adEvRes = await request(app)
      .post("/api/v1/monetization/ad-event")
      .set("Authorization", `Bearer ${buyer.token}`)
      .send({
        eventType: "ad_impression",
        format: "banner",
        screen: "home",
        platform: "android",
      });
    expect(adEvRes.status).toBe(201);

    // Update runtime config + manual AdMob statement
    const cfgRes = await request(app)
      .patch("/api/v1/admin/config")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ freeMatchDaily: 3, ecpmRewardedUsd: 14 });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.config.freeMatchDaily).toBe(3);

    const todayIso = new Date().toISOString().slice(0, 10);
    const manualAdRes = await request(app)
      .post("/api/v1/admin/revenue/admob-manual")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({
        date: todayIso,
        format: "rewarded",
        impressions: 500,
        clicks: 12,
        estimatedEarningsUsd: 7.5,
      });
    expect(manualAdRes.status).toBe(201);

    const hybrid = await request(app)
      .get("/api/v1/admin/revenue/hybrid?days=14")
      .set("Authorization", `Bearer ${admin.token}`);
    expect(hybrid.status).toBe(200);
    expect(hybrid.body.data.summary.netPlayUsd).toBeGreaterThan(0);
    expect(hybrid.body.data.summary.effectiveAdRevenueUsd).toBeGreaterThanOrEqual(7.5);
    expect(hybrid.body.data.summary.totalHybridNetUsd).toBeGreaterThan(
      hybrid.body.data.summary.netPlayUsd,
    );
    // 10 credits from prior re-verify test + 30 from credits_pack_medium
    expect(hybrid.body.data.creditEconomy.purchased).toBe(40);
    expect(hybrid.body.data.admobFunnel.bannerImpressions).toBeGreaterThanOrEqual(1);
  });
});
