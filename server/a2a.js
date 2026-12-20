"use strict";
/**
 * 本機伺服器上的 A2A 端點（只綁 127.0.0.1，和其他 API 一樣只收本機的請求）：
 *   GET  /api/a2a                                   四個 Agent Card 的清單
 *   GET  /api/a2a/{b,c,d,e}/.well-known/agent-card.json   該 Agent 的 Agent Card
 *   POST /api/a2a/{b,c,d,e}                         A2A JSON-RPC（SendMessage、SendStreamingMessage、GetTask…）
 * 從這裡進來的呼叫是外部呼叫：沒有 AI 寫手、用公開資料集，只做規則與工具計算，不花 AI 額度。
 */
const Cards = require("../system/a2a/cards.js");
const Server = require("../system/a2a/server.js");
const { MAX_BODY, readBody, send } = require("./transport.js");

async function a2a(req, res, url) {
  const base = "http://" + req.headers.host + "/api";
  const m = /^\/api\/a2a(?:\/([a-z]))?(\/\.well-known\/agent-card\.json)?\/?$/.exec(url.pathname);
  if (!m || (m[1] && !Cards.AGENTS[m[1]]) || (m[2] && !m[1])) return send(res, 404, { error: "沒有這個 Agent" });
  if (req.method === "GET") {
    if (!m[1])
      return send(res, 200, {
        agents: Object.keys(Cards.AGENTS).map(function (id) {
          return Cards.cardFor(id, base);
        }),
      });
    if (m[2]) return send(res, 200, Cards.cardFor(m[1], base));
    return send(res, 405, { error: "Agent Card 在 /.well-known/agent-card.json" });
  }
  if (req.method !== "POST" || !m[1] || m[2]) return send(res, 405, { error: "只接受 POST JSON-RPC" });
  if (!/^application\/json\b/i.test(String(req.headers["content-type"] || "")))
    return send(res, 415, { error: "只接受 JSON" });
  let body;
  try {
    body = await readBody(req, MAX_BODY);
  } catch (err) {
    return send(res, 400, { error: err.message });
  }
  const out = await Server.handle(m[1], body, false);
  if (!out || typeof out[Symbol.asyncIterator] !== "function") return send(res, 200, out);
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  for await (const ev of out) res.write("data: " + JSON.stringify(ev) + "\n\n");
  res.end();
}

module.exports = { a2a };
