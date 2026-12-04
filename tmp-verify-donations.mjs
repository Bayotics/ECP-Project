import { readFileSync } from "node:fs";
import { MongoClient } from "mongodb";
const env = Object.fromEntries(
  readFileSync(".env.local", "utf8").split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
const m = new MongoClient(env.MONGODB_URI);
await m.connect();
const col = m.db(env.MONGODB_DB || undefined).collection("duesPayments");

console.log("dues records:", await col.countDocuments());
console.log("paid:", await col.countDocuments({ status: "paid" }));
console.log("pending:", await col.countDocuments({ status: "pending" }));
console.log("schemaVersion 2:", await col.countDocuments({ schemaVersion: 2 }));
const byAmount = await col.aggregate([{ $group: { _id: "$amount", n: { $sum: 1 } } }, { $sort: { _id: 1 } }]).toArray();
console.log("amounts seen:", JSON.stringify(byAmount));
const sample = await col.find({}).sort({ createdAt: -1 }).limit(3)
  .project({ userId: 1, amount: 1, status: 1, frequency: 1, coverageStart: 1, coverageEnd: 1, schemaVersion: 1, _id: 0 }).toArray();
console.log("most recent:", JSON.stringify(sample, null, 1));
await m.close();
