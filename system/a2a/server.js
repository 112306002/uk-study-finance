"use strict";
/**
 * A2A Server：B、C、D、E 各自一個 A2A 端點（JSON-RPC + 串流）。
 * 每次呼叫是一個 A2A Task：送出 → 工作中（數字算好時先送 numbers_ready）→ 產出 artifact → 完成／失敗。
 *
 * 主機服務（AI 寫手、含學生上傳錄取信的資料集）不能放進 A2A 訊息，由 runtime.js 依訊息 metadata 的 token 取用；
 * 從 HTTP 進來的外部呼叫不認 token：沒有 AI 寫手、用公開資料集，只做規則與工具計算。
 */
const crypto = require("crypto");
const Sdk = require("./sdk.js");
const Cards = require("./cards.js");
const Runtime = require("./runtime.js");

/** 只留最近的 Task，避免長時間執行時記憶體一直長。 */
class RecentTaskStore {
  constructor(max) {
    this.max = max || 200;
    this.tasks = new Map();
  }
  async save(task) {
    this.tasks.delete(task.id);
    this.tasks.set(task.id, task);
    while (this.tasks.size > this.max) this.tasks.delete(this.tasks.keys().next().value);
  }
  async load(taskId) {
    return this.tasks.get(taskId);
  }
  async list() {
    return { tasks: Array.from(this.tasks.values()), nextPageToken: "", pageSize: this.tasks.size, totalSize: this.tasks.size };
  }
}

function dataPart(value) {
  return { content: { $case: "data", value: value }, metadata: {}, filename: "", mediaType: "application/json" };
}
function textPart(text) {
  return { content: { $case: "text", value: text }, metadata: {}, filename: "", mediaType: "text/plain" };
}
function now() {
  return new Date().toISOString();
}

/** 各 Agent 的技能：(input, services, emit) → 結果；emit(stage, value) 送出工作中的狀態。 */
function skillsOf(id) {
  if (id === "b") {
    const BAgent = require("../b/agent.js");
    return {
      async find_programmes(input, svc, emit) {
        const background = [];
        const env = await BAgent.run(input.projection, Object.assign({}, input.ctx, { data: svc.data || null, model: svc.model || null, background: background }));
        emit.artifact("envelope", env); // 分層和金額都好了：A 可以先叫 C、D
        await Promise.all(background);
        const zones = (env.payload.candidates || []).concat(env.payload.presessional || []);
        return {
          name: "reasons",
          value: zones.map(function (c) {
            return { program_id: c.program_id, reason: c.reason, reason_by: c.reason_by, reason_rejected: c.reason_rejected };
          }),
        };
      },
      async write_reasons(input, svc) {
        const picks = input.candidates || [];
        await BAgent.writeReasons(picks, svc.model || null, picks);
        return { name: "candidates", value: picks };
      },
    };
  }
  if (id === "c" || id === "d") {
    const Agent = require(id === "c" ? "../c/agent.js" : "../d/agent.js");
    const run = async function (input, svc, emit) {
      const env = await Agent.run(
        input.projection,
        Object.assign({}, input.ctx, {
          model: svc.model || null,
          onWriting: function (early) {
            emit.status("numbers_ready", early || null); // 數字算完，只剩說明文字
          },
        })
      );
      return { name: "envelope", value: env };
    };
    const skills = {
      async explain(input, svc) {
        return { name: "explanation", value: await Agent.explain(input.payload, svc.model || null, input.issues || null) };
      },
    };
    skills[id === "c" ? "fund_gap" : "payment_compare"] = run;
    return skills;
  }
  if (id === "e") {
    const EAgent = require("../e/agent.js");
    return {
      async review(input, svc) {
        return { name: "review", value: await EAgent.review(input.input, Object.assign({}, input.ctx, { model: svc.model || null })) };
      },
    };
  }
  return {};
}

function executorFor(id, trusted) {
  const skills = skillsOf(id);
  return {
    async execute(ctx, bus) {
      const sdk = await Sdk.load();
      const S = sdk.server,
        TaskState = sdk.core.TaskState,
        Role = sdk.core.Role;
      const taskId = ctx.taskId,
        contextId = ctx.contextId;
      const msg = ctx.userMessage;
      const status = function (state, metadata, message) {
        bus.publish(
          S.AgentEvent.statusUpdate({
            taskId: taskId,
            contextId: contextId,
            status: { state: state, message: message, timestamp: now() },
            metadata: metadata || {},
          })
        );
      };
      let n = 0;
      const emit = {
        status: function (stage, value) {
          status(TaskState.TASK_STATE_WORKING, { stage: stage, value: value });
        },
        artifact: function (name, value) {
          bus.publish(
            S.AgentEvent.artifactUpdate({
              taskId: taskId,
              contextId: contextId,
              artifact: { artifactId: taskId + "-" + ++n, name: name, description: "", parts: [dataPart(value)], metadata: {}, extensions: [] },
              append: false,
              lastChunk: true,
              metadata: {},
            })
          );
        },
      };
      bus.publish(
        S.AgentEvent.task({
          id: taskId,
          contextId: contextId,
          status: { state: TaskState.TASK_STATE_SUBMITTED, message: undefined, timestamp: now() },
          artifacts: [],
          history: [msg],
          metadata: {},
        })
      );
      try {
        const part = (msg.parts || []).find(function (p) {
          return p.content && p.content.$case === "data";
        });
        const req = part ? part.content.value : {};
        const fn = skills[req.skill];
        if (!fn) throw new Error("Agent " + id.toUpperCase() + " 沒有技能 " + req.skill);
        const svc = trusted ? Runtime.lookup((msg.metadata || {}).runtime) : {};
        status(TaskState.TASK_STATE_WORKING, { stage: "started" });
        const out = await fn(req.input || {}, svc, emit);
        emit.artifact(out.name, out.value);
        status(TaskState.TASK_STATE_COMPLETED);
      } catch (err) {
        const text = (err && err.message) || String(err);
        status(TaskState.TASK_STATE_FAILED, { error: text }, {
          messageId: crypto.randomUUID(),
          contextId: contextId,
          taskId: taskId,
          role: Role.ROLE_AGENT,
          parts: [textPart(text)],
          metadata: {},
          extensions: [],
          referenceTaskIds: [],
        });
      }
      bus.finished();
    },
    async cancelTask() {},
  };
}

/** 每個 Agent 的 JSON-RPC 處理器；trusted=false 是給 HTTP 外部呼叫的那一份。 */
const handlers = { true: {}, false: {} };
async function rpcFor(id, trusted) {
  const key = String(!!trusted);
  if (!Cards.AGENTS[id]) return null;
  const S = (await Sdk.load()).server;
  if (!handlers[key][id]) {
    const handler = new S.DefaultRequestHandler(Cards.cardFor(id), new RecentTaskStore(), executorFor(id, !!trusted));
    handlers[key][id] = new S.JsonRpcTransportHandler(handler);
  }
  return handlers[key][id];
}

/** 處理一個 JSON-RPC 請求；串流回應回傳 async iterator，一般回應回傳物件。 */
async function handle(id, body, trusted) {
  const rpc = await rpcFor(id, trusted);
  if (!rpc) throw new Error("沒有 Agent " + id);
  const S = (await Sdk.load()).server;
  return rpc.handle(body, new S.ServerCallContext());
}

module.exports = { handle: handle, RecentTaskStore: RecentTaskStore };
