"use strict";
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const A = require("../system/a/agent");
// 同一天且資料版本相同時，重開計畫可沿用原本的方案。跨日或換版仍重新檢查。
function version() {
  return [process.env.VERCEL_URL, require("../system/contract").nowIso().slice(0, 10)].join("/");
}
function seal(entry, owner) {
  const saved = !!entry.plan.saved && !!A.toSaved(entry.plan) && !Object.keys(entry.plan.proposals || {}).length;
  const plan = saved ? A.toSaved(entry.plan) : entry.plan;
  if (!plan) throw Error("cannot save");
  const until = saved ? Date.parse(plan.expires_at + "T23:59:59Z") : Date.now() + 7200000;
  const crews = Array.from(entry.crews || []).slice(-3);
  const bytes = zlib.gzipSync(
    JSON.stringify({ plan, saved, until, latest: entry.latest, crews, version: entry.version ?? version() })
  );
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", Buffer.from(process.env.PLAN_KEY, "hex"), iv);
  cipher.setAAD(Buffer.from(owner));
  const payload = Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
  return { value: payload.toString("base64url"), saved: !!saved, overlay: !saved && !!entry.plan.saved, until };
}
function open(value, owner, id) {
  const buf = Buffer.from(value, "base64url");
  const dec = crypto.createDecipheriv(
    "aes-256-gcm",
    Buffer.from(process.env.PLAN_KEY, "hex"),
    buf.subarray(0, 12)
  );
  dec.setAAD(Buffer.from(owner));
  dec.setAuthTag(buf.subarray(-16));
  const raw = Buffer.concat([dec.update(buf.subarray(12, -16)), dec.final()]);
  const s = JSON.parse(zlib.gunzipSync(raw, { maxOutputLength: 12000000 }));
  if (!(s.until > Date.now()) || s.plan.plan_id !== id) throw Error("expired");
  const plan = s.saved ? A.fromSaved(s.plan) : s.plan;
  if (!plan) throw Error("expired");
  return {
    plan,
    touched: Date.now(),
    busy: false,
    latest: s.latest,
    crews: new Map(s.crews),
    version: s.version || "unknown",
  };
}
async function refreshIfNeeded(entry, data) {
  if (entry.version === version() || entry.plan.state !== "PRESENT") return;
  const stamp = version();
  if (await A.refresh(entry.plan, { data })) {
    entry.version = stamp;
    entry.crews.clear();
    delete entry.latest;
  }
}
module.exports = { seal, open, refreshIfNeeded };
