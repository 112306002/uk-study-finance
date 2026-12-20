"use strict";

const A = require("../system/a/agent.js");
const BEngine = require("../system/b/engine.js");
const L = require("../system/llm.js");
const Store = require("./store.js");
const TTL_MS = 2 * 60 * 60 * 1000;
const MAX_PLANS = 500; // 記憶體上限：同時最多這麼多份規劃

const STATE_AGENT = { RUN_B: "B", RUN_C: "C", RUN_D: "D", AGGREGATE: "A", REVIEW: "E" };
const plans = new Map();
const usage = { input: 0, output: 0, calls: 0 };
const model =
  process.env.SHIBA_CLOUD && !(Number(process.env.AI_LIMIT) > 0)
    ? null
    : L.createModel({
        log: function (x) {
          usage.calls += 1;
          usage.input += (x.usage && x.usage.input_tokens) || 0;
          usage.output += (x.usage && x.usage.output_tokens) || 0;
        },
      });
const data = BEngine.loadData();

/** 給前端看的規劃狀態：不含逐字稿以外的內部資料。 */
function publicPlan(plan) {
  return {
    plan_id: plan.plan_id,
    revision: plan.revision,
    state: plan.state,
    use_model: plan.use_model,
    consent: {
      level: plan.profile.consent.consent_level,
      expires_at: plan.profile.consent.consent_expires_at,
      ai: plan.profile.consent.uses_offshore_model,
    },
    profile_summary: A.summaryOfProfile(plan.profile),
    trace: plan.trace.slice(-30),
    history: plan.history,
    ticket: plan.ticket,
    saved: !!plan.saved,
    known: A.knownAbout(plan),
    notes: plan.notes || [],
  };
}

function sweep() {
  const now = Date.now();
  for (const [id, entry] of plans) if (now - entry.touched > TTL_MS) plans.delete(id);
}

function keep(plan) {
  try {
    return Store.save(plan);
  } catch (err) {
    console.error("存檔失敗", err && err.message);
    return false;
  }
}

/** 同一份規劃、同一所學校、同一個條件和同樣的筆記，找到的路才算同一組。 */
function crewKey(plan, program, wish) {
  // 補答家庭年收入／畢業月薪不會改版本號，但會改利息補助和還款，所以也放進來
  const f = (plan.profile && plan.profile.finance) || {};
  return [
    plan.revision,
    program,
    wish,
    (plan.notes || []).join("|"),
    f.family_income_band || "",
    f.expected_monthly_income_twd == null ? "" : f.expected_monthly_income_twd,
  ].join("|");
}

module.exports = { MAX_PLANS, STATE_AGENT, crewKey, data, keep, model, plans, publicPlan, sweep, usage };
