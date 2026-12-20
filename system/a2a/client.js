"use strict";
/**
 * A2A Client：A（小柴）透過這裡把工作交給 B、C、D、E。
 * 先讀各 Agent 的 Agent Card 建立 Client，用 message/stream 送出一個 Task，邊收狀態邊收 artifact。
 * 同一個行程裡用本機 fetch 直接交給 A2A Server 的 JSON-RPC 處理器（訊息一樣整份序列化，和走網路相同）。
 *
 * 失敗處理：B、C、D 的 Task 失敗就丟錯，交給 A 原本的重試與「暫時無法提供」；E 叫不到一律回 BLOCK（fail closed）。
 */
const crypto = require("crypto");
const Sdk = require("./sdk.js");
const Cards = require("./cards.js");
const Runtime = require("./runtime.js");
const Server = require("./server.js");

class A2AError extends Error {
  constructor(agent, skill, message) {
    super("A2A " + agent.toUpperCase() + "/" + skill + "：" + message);
    this.name = "A2AError";
    this.agent = agent;
    this.skill = skill;
  }
}

const calls = []; // 最近的 A2A 呼叫（測試與稽核用）：{ agent, skill, state }

/** 本機傳輸：網址 /a2a/{id} 交給那個 Agent 的 JSON-RPC 處理器；串流用 SSE 格式回傳。 */
async function localFetch(url, init) {
  const m = /\/a2a\/([a-z])(?:[/?#]|$)/.exec(String(url));
  const out = await Server.handle(m ? m[1] : "", JSON.parse(init.body), true);
  if (out && typeof out[Symbol.asyncIterator] === "function") {
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      async start(c) {
        try {
          for await (const ev of out) c.enqueue(enc.encode("data: " + JSON.stringify(ev) + "\n\n"));
          c.close();
        } catch (err) {
          c.error(err);
        }
      },
    });
    return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }
  return new Response(JSON.stringify(out), { status: 200, headers: { "Content-Type": "application/json" } });
}

let factory = null;
const clients = new Map();
function clientFor(id) {
  if (!clients.has(id)) {
    const ready = Sdk.load().then(function (sdk) {
      const Cl = sdk.client;
      factory = factory || new Cl.ClientFactory({ transports: [new Cl.JsonRpcTransportFactory({ fetchImpl: localFetch })] });
      return factory.createFromAgentCard(Cards.cardFor(id));
    });
    ready.catch(function () {
      clients.delete(id);
    });
    clients.set(id, ready);
  }
  return clients.get(id);
}

function valueOf(artifact) {
  const part = (artifact.parts || []).find(function (p) {
    return p.content && p.content.$case === "data";
  });
  return part ? part.content.value : null;
}

/**
 * 送一個 Task 給 Agent id 的技能 skill。services 是不能序列化的主機服務（AI 寫手、資料集）；
 * on(kind, name, value) 收工作中的狀態（"status"）和每份 artifact（"artifact"）。回傳所有 artifact（依名稱）。
 */
async function send(id, skill, input, services, on) {
  const token = services ? Runtime.hold(services) : null;
  const record = { agent: id.toUpperCase(), skill: skill, state: "submitted" };
  calls.push(record);
  if (calls.length > 500) calls.splice(0, calls.length - 500);
  try {
    let client;
    try {
      client = await clientFor(id);
    } catch (err) {
      throw new A2AError(id, skill, "讀不到 Agent Card：" + ((err && err.message) || err));
    }
    const message = {
      messageId: crypto.randomUUID(),
      contextId: "",
      taskId: "",
      role: (await Sdk.load()).core.Role.ROLE_USER,
      parts: [{ content: { $case: "data", value: { skill: skill, input: input } }, metadata: {}, filename: "", mediaType: "application/json" }],
      metadata: token ? { runtime: token } : {},
      extensions: [],
      referenceTaskIds: [],
    };
    const artifacts = {};
    let failed = null,
      done = false;
    try {
      for await (const ev of client.sendMessageStream({ tenant: "", message: message, configuration: undefined, metadata: {} })) {
        const p = ev.payload || {};
        if (p.$case === "artifactUpdate") {
          const a = p.value.artifact;
          artifacts[a.name] = valueOf(a);
          if (on) on("artifact", a.name, artifacts[a.name]);
        } else if (p.$case === "statusUpdate") {
          const meta = p.value.metadata || {};
          const state = p.value.status.state;
          if (state === 4) failed = meta.error || "Task 失敗"; // TASK_STATE_FAILED
          else if (state === 3) done = true; // TASK_STATE_COMPLETED
          else if (on && meta.stage && meta.stage !== "started") on("status", meta.stage, meta.value);
        }
      }
    } catch (err) {
      throw new A2AError(id, skill, (err && err.message) || String(err));
    }
    if (failed !== null) throw new A2AError(id, skill, failed);
    if (!done) throw new A2AError(id, skill, "Task 沒有完成就結束");
    record.state = "completed";
    return artifacts;
  } catch (err) {
    record.state = "failed";
    throw err;
  } finally {
    if (token) Runtime.release(token);
  }
}

function pick(obj, keys) {
  const out = {};
  keys.forEach(function (k) {
    if (obj[k] !== undefined) out[k] = obj[k];
  });
  return out;
}

function applyReasons(env, list) {
  if (!env || !list) return;
  const zones = (env.payload.candidates || []).concat(env.payload.presessional || []);
  list.forEach(function (r) {
    zones.forEach(function (c) {
      if (c.program_id !== r.program_id) return;
      c.reason = r.reason;
      c.reason_by = r.reason_by;
      if (r.reason_rejected !== undefined) c.reason_rejected = r.reason_rejected;
    });
  });
}

/**
 * B 選校：分層和金額先回（信封），AI 理由寫完再補。ctx.background 有給的話，
 * 拿到信封就回，理由補完的等待放進 background（和原本 B 自己放的一樣）；沒給就等全部完成。
 */
async function runB(projection, ctx) {
  let env = null,
    gotEnv;
  const first = new Promise(function (resolve) {
    gotEnv = resolve;
  });
  const all = send(
    "b",
    "find_programmes",
    { projection: projection, ctx: pick(ctx, ["plan_id", "revision", "keep", "only", "today", "fx_snapshot_id"]) },
    { model: ctx.model || null, data: ctx.data || null },
    function (kind, name, value) {
      if (kind === "artifact" && name === "envelope") {
        env = value;
        gotEnv();
      }
    }
  );
  if (!ctx.background) {
    const arts = await all;
    applyReasons(env, arts.reasons);
    return env;
  }
  await Promise.race([first, all]);
  if (!env) await all; // 沒有信封就完成：上面會丟錯
  if (!env) throw new A2AError("b", "find_programmes", "沒有回傳信封");
  ctx.background.push(
    all.then(
      function (arts) {
        applyReasons(env, arts.reasons);
      },
      function (err) {
        console.error("B 的理由沒補回來，先用固定句型：" + (err && err.message)); // 和 AI 寫理由失敗一樣：留固定句型
      }
    )
  );
  return env;
}

/** C、D：數字算好時（numbers_ready）呼叫 ctx.onWriting，說明寫完回傳完整信封。 */
async function runWithEarly(id, skill, keys, projection, ctx) {
  const arts = await send(
    id,
    skill,
    { projection: projection, ctx: pick(ctx, keys) },
    { model: ctx.model || null },
    function (kind, stage, value) {
      if (kind === "status" && stage === "numbers_ready" && ctx.onWriting) ctx.onWriting(value || undefined);
    }
  );
  if (!arts.envelope) throw new A2AError(id, skill, "沒有回傳信封");
  return arts.envelope;
}

function runC(projection, ctx) {
  return runWithEarly("c", "fund_gap", ["plan_id", "revision", "consent_level", "cost_json", "insurance", "fx_snapshot_id", "twd_expenses_twd", "issues"], projection, ctx);
}

function runD(projection, ctx) {
  return runWithEarly("d", "payment_compare", ["plan_id", "revision", "cost_json", "fx_rate", "issues"], projection, ctx);
}

/** C、D 依信封寫說明：回 { text, by }。 */
async function explain(agent, payload, model, issues) {
  const id = agent.toLowerCase();
  const arts = await send(id, "explain", { payload: payload, issues: issues || null }, { model: model || null });
  return arts.explanation;
}

/** B 替指定學程寫理由：回傳更新後的學程（送去的是複本，結果以回傳為準）。 */
async function writeReasons(candidates, model) {
  const arts = await send("b", "write_reasons", { candidates: candidates }, { model: model || null });
  return arts.candidates || candidates;
}

/** E 審查。叫不到、Task 失敗、回傳不完整，一律當審查失敗：BLOCK，不放行。 */
async function review(input, ctx) {
  const plain = pick(ctx || {}, ["plan_id", "revision", "retry_count", "consent_refused"]);
  try {
    const arts = await send("e", "review", { input: input, ctx: plain }, { model: (ctx && ctx.model) || null });
    if (!arts.review || !arts.review.review_status) throw new A2AError("e", "review", "沒有回傳審查紀錄");
    return arts.review;
  } catch (err) {
    console.error("烏龜叫不到，不放行：" + (err && err.message));
    return require("../e/agent.js").blocked((err && err.message) || String(err), plain);
  }
}

module.exports = {
  A2AError: A2AError,
  calls: calls,
  explain: explain,
  localFetch: localFetch,
  review: review,
  runB: runB,
  runC: runC,
  runD: runD,
  send: send,
  writeReasons: writeReasons,
};
