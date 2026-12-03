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
  vi.stubEnv("GOOGLE_PLAY_RTDN_TOKEN", "test-rtdn-webhook-secret");
  await mongoose.connect(replica.getUri());
  models = await import("../models.js");
  billingModule = await import("./billing.js");
  const { tarotRouter, kundliRouter } = await import("./core.js");
  const { errorHandler } = await import("../common/http.js");

  app = express();
  app.use(express.json());
  app.use("/api/billing", billingModule.billingRouter);
  app.use("/api/v1/billing", billingModule.billingRouter);
  app.use("/api/v1/tarot", tarotRouter);
  app.use("/api/v1/kundli", kundliRouter);
  app.use(errorHandler);

  await Promise.all([
    models.User.init(),
    models.Session.init(),
    models.BillingTransaction.init(),
  ]);
}, 120_000);

afterEach(() => {
  billingModule.setPlayDeveloperClientForTests(null);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (replica) await replica.stop();
});

async function createAuthedUser(email: string) {
  const user = await models.User.create({ email, role: "user" });
  const session = await models.Session.create({
    userId: user._id,
    refreshTokenHash: `rt-${email}`,
    expiresAt: new Date(Date.now() + 60_000),
  });
  const token = jwt.sign(
    { sub: user._id.toString(), sid: session._id.toString() },
    secret,
  );
  return { user, token };
}

describe("Google Play Billing backend verification, idempotency, credits & RTDN", () => {
  it("grants consumable credits once and blocks double-crediting on token replay", async () => {
    const { user, token } = await createAuthedUser("credits@example.test");
    const other = await createAuthedUser("other-credits@example.test");

    billingModule.setPlayDeveloperClientForTests({
      async verifyOneTimeProduct() {
        return {
          status: "verified",
          orderId: "GPA.1111-2222-3333-00001",
          acknowledged: false,
          consumed: false,
          rawState: "PURCHASED",
        };
      },
      async verifySubscriptionV2() {
        throw new Error("unexpected");
      },
    });

    const first = await request(app)
      .post("/api/billing/verify-purchase")
      .set("Authorization", `Bearer ${token}`)
      .send({
        productId: "credits_pack_medium",
        productType: "inapp",
        purchaseToken: "tok-medium-pack-001",
      });

    expect(first.status).toBe(200);
    expect(first.body.data.verified).toBe(true);
    expect(first.body.data.alreadyProcessed).toBe(false);
    expect(first.body.data.shouldConsume).toBe(true);
    expect(first.body.data.entitlements.creditsBalance).toBe(30);

    // Replay exact same purchaseToken -> must NOT grant credits again
    const replay = await request(app)
      .post("/api/billing/verify-purchase")
      .set("Authorization", `Bearer ${token}`)
      .send({
        productId: "credits_pack_medium",
        productType: "inapp",
        purchaseToken: "tok-medium-pack-001",
      });
    expect(replay.status).toBe(200);
    expect(replay.body.data.alreadyProcessed).toBe(true);
    expect(replay.body.data.entitlements.creditsBalance).toBe(30);

    // Cross-account replay must be rejected
    const crossAccount = await request(app)
      .post("/api/billing/verify-purchase")
      .set("Authorization", `Bearer ${other.token}`)
      .send({
        productId: "credits_pack_medium",
        productType: "inapp",
        purchaseToken: "tok-medium-pack-001",
      });
    expect(crossAccount.status).toBe(409);

    const dbUser = await models.User.findById(user._id).lean();
    expect(dbUser?.creditsBalance).toBe(30);
  });

  it("holds PENDING UPI/slow-card transactions without granting credits until confirmed", async () => {
    const { token } = await createAuthedUser("pending-upi@example.test");
    let playState: "pending" | "verified" = "pending";

    billingModule.setPlayDeveloperClientForTests({
      async verifyOneTimeProduct() {
        return {
          status: playState,
          orderId: "GPA.PENDING-001",
          acknowledged: false,
          consumed: false,
          rawState: playState === "pending" ? "PENDING" : "PURCHASED",
        };
      },
      async verifySubscriptionV2() {
        throw new Error("unexpected");
      },
    });

    const pendingRes = await request(app)
      .post("/api/billing/verify-purchase")
      .set("Authorization", `Bearer ${token}`)
      .send({
        productId: "credits_pack_small",
        productType: "inapp",
        purchaseToken: "tok-pending-001",
      });

    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.data.status).toBe("pending");
    expect(pendingRes.body.data.verified).toBe(false);
    expect(pendingRes.body.data.entitlements.creditsBalance).toBe(0);

    // Slow card approves -> verification completes and grants 10 credits cleanly
    playState = "verified";
    const confirmedRes = await request(app)
      .post("/api/billing/verify-purchase")
      .set("Authorization", `Bearer ${token}`)
      .send({
        productId: "credits_pack_small",
        productType: "inapp",
        purchaseToken: "tok-pending-001",
      });

    expect(confirmedRes.status).toBe(200);
    expect(confirmedRes.body.data.verified).toBe(true);
    expect(confirmedRes.body.data.entitlements.creditsBalance).toBe(10);
  });

  it("unlocks one-time reports, verifies subscriptionsv2, and handles RTDN revocation", async () => {
    const { token } = await createAuthedUser("subs@example.test");

    const lockedReport = await request(app)
      .get("/api/billing/reports/report_love_compatibility")
      .set("Authorization", `Bearer ${token}`);
    expect(lockedReport.status).toBe(403);

    billingModule.setPlayDeveloperClientForTests({
      async verifyOneTimeProduct() {
        return {
          status: "verified",
          orderId: "GPA.REPORT-1",
          acknowledged: false,
          consumed: false,
          rawState: "PURCHASED",
        };
      },
      async verifySubscriptionV2() {
        return {
          status: "verified",
          active: true,
          orderId: "GPA.SUB-001",
          basePlanId: "monthly",
          expiresAt: new Date(Date.now() + 30 * 86400_000),
          acknowledged: false,
          rawState: "SUBSCRIPTION_STATE_ACTIVE",
        };
      },
    });

    const reportUnlock = await request(app)
      .post("/api/billing/verify-purchase")
      .set("Authorization", `Bearer ${token}`)
      .send({
        productId: "report_love_compatibility",
        productType: "inapp",
        purchaseToken: "tok-report-love-1",
      });
    expect(reportUnlock.status).toBe(200);
    expect(reportUnlock.body.data.shouldAcknowledge).toBe(true);
    expect(reportUnlock.body.data.shouldConsume).toBe(false);
    expect(reportUnlock.body.data.entitlements.unlockedReports).toContain(
      "report_love_compatibility",
    );

    const unlockedReport = await request(app)
      .get("/api/billing/reports/report_love_compatibility")
      .set("Authorization", `Bearer ${token}`);
    expect(unlockedReport.status).toBe(200);
    expect(unlockedReport.body.data.sections.length).toBeGreaterThanOrEqual(2);

    const subUnlock = await request(app)
      .post("/api/billing/verify-purchase")
      .set("Authorization", `Bearer ${token}`)
      .send({
        productId: "premium_pass",
        productType: "subs",
        basePlanId: "monthly",
        purchaseToken: "tok-sub-premium-1",
      });
    expect(subUnlock.status).toBe(200);
    expect(subUnlock.body.data.entitlements.isPremium).toBe(true);
    expect(subUnlock.body.data.entitlements.isAdFreeUser).toBe(true);
    expect(subUnlock.body.data.entitlements.aiDailyLimit).toBe(50);

    // RTDN without valid token must reject with 401
    const unauthWebhook = await request(app)
      .post("/api/billing/rtdn-webhook")
      .send({ message: { data: Buffer.from("{}").toString("base64") } });
    expect(unauthWebhook.status).toBe(401);

    // RTDN Revocation (notificationType=12) reverts isPremium + isAdFreeUser immediately
    const revokePayload = Buffer.from(
      JSON.stringify({
        packageName: "com.astrogalaxa.app",
        subscriptionNotification: {
          notificationType: 12,
          purchaseToken: "tok-sub-premium-1",
          subscriptionId: "premium_pass",
        },
      }),
    ).toString("base64");

    const revokeRes = await request(app)
      .post("/api/billing/rtdn-webhook?token=test-rtdn-webhook-secret")
      .send({ message: { data: revokePayload, messageId: "msg-1" } });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data.kind).toBe("subscription_deactivated");

    const entAfterRevoke = await request(app)
      .get("/api/billing/entitlements")
      .set("Authorization", `Bearer ${token}`);
    expect(entAfterRevoke.status).toBe(200);
    expect(entAfterRevoke.body.data.isPremium).toBe(false);
    expect(entAfterRevoke.body.data.isAdFreeUser).toBe(false);
  });

  it("deducts wallet credits atomically when useCredit=true on Tarot limit", async () => {
    const { tarotContent } = await import("../seeds/tarot-content.js");
    if ((await models.TarotCard.countDocuments()) === 0) {
      await models.TarotCard.insertMany(tarotContent);
    }
    const cards = await models.TarotCard.find().sort({ number: 1 }).limit(3);
    const cardIds = cards.map((c) => c.id);
    const { user, token } = await createAuthedUser("credit-deduct@example.test");
    await models.User.findByIdAndUpdate(user._id, { $set: { creditsBalance: 1 } });

    // Exhaust 3 free daily cards first
    const freeRes = await request(app)
      .post("/api/v1/tarot/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ topic: "General", mode: "threeCard", cardIds });
    expect(freeRes.status).toBe(201);

    // 2nd spread without useCredit hits 429
    const blocked = await request(app)
      .post("/api/v1/tarot/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ topic: "General", mode: "threeCard", cardIds });
    expect(blocked.status).toBe(429);

    // With useCredit=true -> deducts 1 credit atomically and succeeds
    const paidSpread = await request(app)
      .post("/api/v1/tarot/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ topic: "General", mode: "threeCard", cardIds, useCredit: true });
    expect(paidSpread.status).toBe(201);

    const ent = await request(app)
      .get("/api/billing/entitlements")
      .set("Authorization", `Bearer ${token}`);
    expect(ent.body.data.creditsBalance).toBe(0);

    // Insufficient credits on next useCredit attempt -> 402
    const noCredits = await request(app)
      .post("/api/v1/tarot/readings")
      .set("Authorization", `Bearer ${token}`)
      .send({ topic: "General", mode: "threeCard", cardIds, useCredit: true });
    expect(noCredits.status).toBe(402);
  });

  it("returns deep Kundli-personalized reports once unlocked and includes dailyUsage in entitlements", async () => {
    const { user, token } = await createAuthedUser("deep-report@example.test");
    await models.User.findByIdAndUpdate(user._id, {
      $set: {
        name: "Aarav",
        unlockedReports: ["report_love_compatibility", "report_annual_forecast"],
      },
    });
    await models.Kundli.create({
      userId: user._id,
      ascendant: { sign: "Leo", degree: 14.2 },
      moonSign: "Taurus",
      nakshatra: { name: "Rohini", index: 3, pada: 2, lord: "Moon" },
      planets: [
        { id: "Venus", sign: "Libra", house: 3, degree: 12 },
        { id: "Mars", sign: "Capricorn", house: 6, degree: 18 },
        { id: "Jupiter", sign: "Cancer", house: 12, degree: 8 },
        { id: "Saturn", sign: "Aquarius", house: 7, degree: 21 },
      ],
      yogas: [{ name: "Gajakesari Yoga", description: "Wisdom and grace." }],
      dasha: {
        current: {
          planet: "Venus",
          start: "2024-01-01T00:00:00.000Z",
          end: "2044-01-01T00:00:00.000Z",
          interpretation: "Venus Mahadasha highlights creative harmony.",
        },
        timeline: [],
      },
    });

    const ent = await request(app)
      .get("/api/billing/entitlements")
      .set("Authorization", `Bearer ${token}`);
    expect(ent.status).toBe(200);
    expect(ent.body.data.freeLimits.liveChatDaily).toBeGreaterThanOrEqual(1);
    expect(ent.body.data.dailyUsage).toMatchObject({
      matchUsed: 0,
      aiUsed: 0,
      liveUsed: 0,
    });

    const loveRes = await request(app)
      .get("/api/billing/reports/report_love_compatibility")
      .set("Authorization", `Bearer ${token}`);
    expect(loveRes.status).toBe(200);
    expect(loveRes.body.data.sections).toHaveLength(5);
    expect(JSON.stringify(loveRes.body.data.sections)).toContain("Venus");
    expect(JSON.stringify(loveRes.body.data.sections)).toContain("Libra");

    const annualRes = await request(app)
      .get("/api/billing/reports/report_annual_forecast")
      .set("Authorization", `Bearer ${token}`);
    expect(annualRes.status).toBe(200);
    expect(annualRes.body.data.sections).toHaveLength(5);
    expect(JSON.stringify(annualRes.body.data.sections)).toContain("Gajakesari Yoga");
  });
});
