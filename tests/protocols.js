/**
 * 協作框架與協定：小柴的流程是 LangGraph 的 StateGraph；B、C、D、E 都透過 A2A 叫（有 Agent Card）；
 * 各 Agent 的工具都透過 MCP 呼叫。每一層出錯都不放行：A2A／MCP 叫不到審查 → BLOCK；B、C、D 叫不到 → 重試後標暫時無法提供。
 */
"use strict";
const assert = require("assert");
const A = require("../system/a/agent.js");
const BEngine = require("../system/b/engine.js");
const Pipeline = require("../system/a/pipeline.js");
const Agents = require("../system/a2a/client.js");
const A2AServer = require("../system/a2a/server.js");
const Cards = require("../system/a2a/cards.js");
const Runtime = require("../system/a2a/runtime.js");
const Mcp = require("../system/mcp/client.js");
const EAgent = require("../system/e/agent.js");

const data = BEngine.loadData();
const d = { today: "2026-12-19", data: data };

async function planned() {
  const plan = A.createPlan();
  await A.handle(plan, { type: "start" }, d);
  await A.handle(plan, { type: "consent", level: 1, choice: "grant_form" }, d);
  const answers = { "academic.grade": { scale: "100", number: 82 }, "academic.language_test": "none", "goal.countries": "UK", "goal.field_tags": ["data science"], "goal.intake": "2027-09", "finance.budget_cap_twd": 3300000, "finance.own_funds_twd": 300000, "finance.family_support_twd": 1000000 };
  for (let i = 0; i < 20 && ["PRESENT", "HUMAN"].indexOf(plan.state) === -1; i++) {
    if (plan.state === "CONSENT") { await A.handle(plan, { type: "consent", level: 2, choice: "grant" }, d); continue; }
    const path = plan.asked[0];
    await A.handle(plan, path === "academic.university" ? { type: "message", text: "國立政治大學 資訊管理學系" } : { type: "choice", path: path, value: answers[path] }, d);
  }
  return plan;
}

function quiet(fn) {
  const err = console.error;
  console.error = function () {};
  return Promise.resolve().then(fn).finally(function () { console.error = err; });
}

const CHECKS = [
  ["LangGraph：流程圖有選校、算錢、彙整、審查、退件重寫、改固定寫法、呈現這些節點", async function () {
    const nodes = Object.keys(Pipeline.graph.getGraph().nodes);
    ["select_schools", "costing", "collect", "aggregate", "review", "revise", "fix_text", "present"].forEach(function (n) { assert.ok(nodes.indexOf(n) !== -1, n); });
  }],
  ["A2A：B、C、D、E 都有 Agent Card（JSON-RPC、串流、技能清單）", async function () {
    ["b", "c", "d", "e"].forEach(function (id) {
      const card = Cards.cardFor(id, "http://127.0.0.1:8090/api");
      assert.strictEqual(card.supportedInterfaces[0].protocolBinding, "JSONRPC");
      assert.strictEqual(card.supportedInterfaces[0].url, "http://127.0.0.1:8090/api/a2a/" + id + "/");
      assert.ok(card.capabilities.streaming && card.skills.length >= 1);
    });
  }],
  ["一次完整規劃：B、C、D、E 都是 A2A Task 完成的，工具都經過四個 MCP Server；主機服務用完就收回", async function () {
    Agents.calls.length = 0;
    Mcp.calls.length = 0;
    const plan = await planned();
    assert.strictEqual(plan.state, "PRESENT");
    const done = Agents.calls.filter(function (c) { return c.state === "completed"; }).map(function (c) { return c.agent + "/" + c.skill; });
    ["B/find_programmes", "C/fund_gap", "D/payment_compare", "E/review"].forEach(function (k) { assert.ok(done.indexOf(k) !== -1, k + " 要走 A2A：" + done.join(",")); });
    const servers = Mcp.calls.map(function (c) { return c.server + "/" + c.caller; });
    ["fin-calc/B", "programme-data/B", "fin-calc/C", "payment-compare/D", "compliance-rules/E"].forEach(function (k) { assert.ok(servers.indexOf(k) !== -1, k + " 要走 MCP"); });
    assert.strictEqual(Runtime.size(), 0, "token 都收回了");
  }],
  ["A2A 叫不到烏龜：一律 BLOCK（E-00），不呈現", async function () {
    const handle = A2AServer.handle;
    A2AServer.handle = function (id, body, trusted) { if (id === "e") throw new Error("連不上"); return handle(id, body, trusted); };
    try {
      const plan = await quiet(planned);
      assert.notStrictEqual(plan.state, "PRESENT");
      assert.strictEqual(plan.review.review_status, "BLOCK");
      assert.ok(plan.review.issues.some(function (i) { return i.rule_id === "E-00"; }));
      assert.strictEqual(plan.review.human_review_required, true);
    } finally { A2AServer.handle = handle; }
  }],
  ["審查技能回傳不完整也當失敗：BLOCK", async function () {
    const r = await quiet(function () { return Agents.review({}, { plan_id: "p", revision: 1 }); });
    assert.ok(r.review_status === "BLOCK" || r.review_status === "CONSENT_REQUIRED", r.review_status); // 沒有授權資料時規則本身就擋
    const handle = A2AServer.handle;
    A2AServer.handle = async function () { return { jsonrpc: "2.0", id: 1, result: {} }; };
    try {
      const r2 = await quiet(function () { return Agents.review({ texts: {} }, { plan_id: "p", revision: 1 }); });
      assert.strictEqual(r2.review_status, "BLOCK");
      assert.strictEqual(r2.issues[0].rule_id, "E-00");
    } finally { A2AServer.handle = handle; }
  }],
  ["MCP 規則 Server 出錯：烏龜 fail closed（E-00 BLOCK）", async function () {
    const r = await EAgent.review({ texts: {} }, { plan_id: "p", revision: 1, tools: { call: async function () { throw new Mcp.McpToolError("compliance-rules", "check_rules", "斷線"); } } });
    assert.strictEqual(r.review_status, "BLOCK");
    assert.strictEqual(r.issues[0].rule_id, "E-00");
  }],
  ["A2A 叫不到松鼠：重試 3 次後標暫時無法提供，其他照常（數字不會拿舊的混進來）", async function () {
    const handle = A2AServer.handle;
    A2AServer.handle = function (id, body, trusted) { if (id === "c") throw new Error("連不上"); return handle(id, body, trusted); };
    try {
      const plan = await quiet(planned);
      assert.ok(plan.unavailable.C);
      assert.ok(!plan.results.C);
      assert.strictEqual(plan.trace.filter(function (t) { return (t.step === "retry" || t.step === "gave_up") && t.detail === "C"; }).length, 3);
      assert.ok(plan.results.D && plan.results.B);
    } finally { A2AServer.handle = handle; }
  }],
  ["AI 寫手透過 runtime token 交給 A2A 的 Agent；外部（HTTP）呼叫拿不到寫手", async function () {
    let used = 0;
    const model = { json: async function () { used += 1; return { issues: [] }; } };
    await Agents.review({ consent: { consent_level: 2 }, envelopes: {}, texts: { A: "一段說明" }, used_model: true, today: "2026-12-19" }, { plan_id: "p", revision: 1, model: model });
    assert.strictEqual(used, 1, "內部呼叫用得到寫手");
    const token = Runtime.hold({ model: model });
    const msg = { messageId: "m", contextId: "", taskId: "", role: 1, parts: [{ content: { $case: "data", value: { skill: "review", input: { input: { texts: { A: "一段說明" }, envelopes: {} }, ctx: {} } } }, metadata: {}, filename: "", mediaType: "application/json" }], metadata: { runtime: token }, extensions: [], referenceTaskIds: [] };
    const out = await A2AServer.handle("e", { jsonrpc: "2.0", id: 1, method: "SendMessage", params: { tenant: "", message: msg, metadata: {} } }, false);
    Runtime.release(token);
    assert.ok(out && !out.error, JSON.stringify(out).slice(0, 200));
    assert.strictEqual(used, 1, "外部呼叫猜到 token 也拿不到寫手");
  }],
];

(async function () {
  let failed = 0;
  for (const c of CHECKS) {
    try {
      await c[1]();
      console.log("PASS  " + c[0]);
    } catch (err) {
      failed += 1;
      console.log("FAIL  " + c[0] + "\n      " + String((err && err.stack) || err).split("\n").slice(0, 4).join("\n      "));
    }
  }
  if (failed) process.exit(1);
  console.log("All " + CHECKS.length + " protocol tests passed.");
  process.exit(0);
})();
