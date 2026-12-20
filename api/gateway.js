"use strict";
process.env.SHIBA_CLOUD = "1";
const { remaining } = require("../cloud/limits");
const { randomBytes } = require("node:crypto");
const { api } = require("../server/api");
const { send, readBody, MAX_BODY } = require("../server/transport");
const { seal, open, refreshIfNeeded } = require("../cloud/state");
const A = require("../system/a/agent");
const { model } = require("../server/sessions");
module.exports = async function gateway(req, res) {
  const url = new URL(req.url, "https://localhost");
  const route = url.searchParams.get("route") || url.pathname.slice(5);
  if (!/^[a-z]+$/.test(route)) return send(res, 404, {});
  const path = "/api/" + route;
  const error = (status, msg) => send(res, status, { error: msg });
  const invited = !!process.env.CLASS_LINK && req.headers["x-study-class"] === process.env.CLASS_LINK;
  const left = invited && model ? await remaining() : 0;
  const enabled = left > 0;
  if (req.method === "GET" && route === "health")
    return send(res, 200, { ok: true, ai: enabled, ...(invited ? { remaining: left } : {}) });
  if (req.method !== "POST" && !(req.method === "GET" && route === "options")) return error(405, "不支援的請求");
  if (
    req.method === "POST" &&
    (req.headers.origin !== "https://" + req.headers.host ||
      !/^application\/json\b/i.test(req.headers["content-type"] || ""))
  )
    return error(403, "請從本站操作");
  let owner = /(?:^|;\s*)__Host-plan=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1];
  if (!owner) {
    owner = randomBytes(32).toString("hex");
  }
  if (route === "session" || route === "options" || route === "remember" || route === "turn") {
    res.setHeader(
      "Set-Cookie",
      "__Host-plan=" + owner + "; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age=15724800"
    );
  }
  try {
    const body = req.method === "GET" ? {} : await readBody(req, 4300000);
    const state = body._state;
    delete body._state;
    const id = body.plan_id;
    if (route !== "document" && Buffer.byteLength(JSON.stringify(body)) > MAX_BODY) return error(413, "訊息太長");
    const plans = new Map();
    if (route !== "session" && route !== "options") {
      if (typeof id !== "string" || !/^p-[a-f0-9]{32}$/.test(id)) return error(400, "無效的計畫");
      try {
        plans.set(id, open(state, owner, id));
      } catch {
        if (route === "forget") return send(res, 200, { forgotten: true });
        return error(404, "計畫已失效，請重新規劃");
      }
    }
    if (route === "forget" && !body.only_unsaved)
      res.setHeader("Set-Cookie", "__Host-plan=; Secure; HttpOnly; Path=/; SameSite=Lax; Max-Age=0");
    // 一個請求只接觸瀏覽器帶來的那份資料，不寫入伺服器磁碟。
    const ctx = { body, plans, keep: (p) => !!A.toSaved(p), model: enabled ? model : null };
    if (!enabled && plans.has(id)) plans.get(id).plan.use_model = false;
    if (route === "resume" && plans.get(id).plan.saved) {
      await refreshIfNeeded(plans.get(id), require("../server/sessions").data);
    }
    res.snapshot = () => {
      const entry = plans.values().next().value;
      if (!entry || ["progress", "listen", "advise", "whatif", "loan", "forget"].includes(route)) return;
      return seal(entry, owner);
    };
    await api(req, res, { pathname: path }, ctx);
  } catch {
    if (res.headersSent) return res.end();
    return error(400, "無法處理這次請求，請再試一次");
  }
};
