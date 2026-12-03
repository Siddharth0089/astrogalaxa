import "dotenv/config";
import dns from "node:dns";
import mongoose from "mongoose";
import { User } from "../dist/models.js";

const [, , emailArg, roleArg = "admin"] = process.argv;

if (!emailArg || !["user", "astrologer", "admin"].includes(roleArg)) {
  console.error("Usage: npm run make:admin -w server -- <email> [admin|astrologer|user]");
  process.exit(1);
}

const normalizedEmail = emailArg.trim().toLowerCase();

async function run() {
  if (process.env.MONGODB_DNS_SERVERS) {
    dns.setServers(
      process.env.MONGODB_DNS_SERVERS.split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    );
  }
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required");
  }
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.MONGODB_DB_NAME || "astro_galexa",
  });

  const user = await User.findOneAndUpdate(
    { email: normalizedEmail },
    {
      $set: { role: roleArg, emailVerified: true },
      $setOnInsert: { email: normalizedEmail, onboardingComplete: false },
    },
    { upsert: true, new: true },
  )
    .select("_id email role emailVerified")
    .lean();

  console.log(`Updated role for ${user?.email}: role=${user?.role} (id=${user?._id})`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
