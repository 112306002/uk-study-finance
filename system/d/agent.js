/**
 * D｜產品比較 Agent（原稿 D 分頁）。
 * 四類工具（匯款、換匯情境、支付工具、保險對照）都是程式，費率來自組員的 modules/d；匯率與金額來自 C。
 * Agentic 模式：
 *   - 重新規劃：全職學生的信用卡每家額度上限 NT$20,000（R-05），月生活費刷不下時改試算外幣簽帳金融卡或信用卡＋簽帳卡組合
 *   - 自我檢查：來源與更新日期、本行與合作標示、行銷用語、數字是否都來自工具
 *   - 模型只寫白話說明；E 退件時依 issues 修正重送
 * 排序只依年總成本；資料過期或缺來源的不排序；保險不排序。沒有任何本行或合作產品（欄位固定 false）。
 */
"use strict";

const Products = require("../../modules/d/products.js");
const Mcp = require("../mcp/client.js");
const Base = require("../../agents/base.js");
const Contract = require("../contract.js");

const Tools = require("./tools.js");
const { remittance, fxPlan, cards, STUDENT_CARD_LIMIT_TWD } = Tools;
const BANNED = ["推薦你", "建議你辦", "快來申請", "最划算", "一定要辦", "立即申辦", "建議投保", "幫你投保"];

function templateExplanation(payload) {
  const lines = [];
  (payload.schools || []).forEach(function (s) {
    const r = s.remittance;
    let line = s.university + "：";
    if (r.tuition_twd_est != null) line += "學費約 NT$" + r.tuition_twd_est.toLocaleString("en-US") + "，";
    line += r.note + "。";
    if (r.declaration_required) line += "單筆結匯達新臺幣 50 萬元，要填外匯收支申報書，不要拆單。";
    lines.push(line);
    if (s.cards && s.cards.replan) lines.push(s.cards.replan.reason + "，可以改用外幣簽帳金融卡，或信用卡加簽帳卡組合。");
  });
  lines.push("保險只做條件對照，不推薦保單，需要投保請洽登錄業務員。匯款前確認收款帳戶是學校官方公告的，小心假學校、假房東、假獎學金。");
  return lines.join("\n");
}

/** 交給 AI 寫說明的資料：各校的付款條件大多相同，只給範圍和重點，不整包送。 */
function explainFacts(payload) {
  const schools = payload.schools || [];
  const tuition = schools.map(function (s) { return s.remittance.tuition_twd_est; }).filter(function (n) { return typeof n === "number"; });
  const first = schools.find(function (s) { return s.cards && s.cards.cards; }) || {};
  const c = first.cards || null;
  return {
    schools_total: schools.length,
    tuition_twd_range: tuition.length ? { min: Math.min.apply(null, tuition), max: Math.max.apply(null, tuition) } : null,
    declaration_required: schools.some(function (s) { return s.remittance.declaration_required; }),
    declaration: { threshold_twd: 500000, rule: "單筆結匯達到這個金額要填申報書，不得拆單" },
    remittance_note: (schools[0] && schools[0].remittance.note) || null,
    living: c ? { monthly_twd: c.monthly_spend_twd, fees: c.cards.slice(0, 3).map(function (x) { return { label: x.label, fee_pct: x.fee_pct, year_fee_twd: x.year_fee_twd }; }), student_limit: c.student_limit, replan: c.replan ? { reason: c.replan.reason, options: c.replan.options.map(function (o) { return o.label; }) } : null } : null,
    student_card_rule: { max_issuers: 3, limit_per_issuer_twd: 20000, note: "全職學生適用，發卡機構會通知父母" },
    insurance: payload.insurance.lines.map(function (l) { return { name: l.name, mandatory: l.mandatory }; }),
    insurance_note: payload.insurance.referral,
  };
}

async function explain(payload, model, issues) {
  if (!model) return { text: templateExplanation(payload), by: "規則模板（沒有模型）" };
  const facts = explainFacts(payload);
  let feedback = (issues || []).map(function (i) { return "- " + i.rule_id + "：" + i.description + "；修正方向：" + i.suggested_fix; }).join("\n");
  for (let attempt = 0; attempt < 3; attempt++) {
    let text;
    try {
      text = await model.text({
        system: Base.SYSTEM_PROMPT + "\n你是 D 產品比較 Agent，說明學費匯款、生活費支付與保險的差異，語氣專業精簡。只比較、不推薦，不得用行銷語氣；學生卡要提示家數與每家額度上限、會通知父母；結匯達到申報金額要提醒申報、不得拆單；提醒留學詐騙。100 字以內。寫純文字一段，不用標題、粗體或條列；金額寫成 NT$ 加千分位的完整數字，不要用「萬」。",
        messages: [{ role: "user", content: "試算結果：\n" + JSON.stringify(facts) + (feedback ? "\n\n上一版被退回，請修正：\n" + feedback : "") }],
        effort: "low",
      });
    } catch (err) {
      return { text: templateExplanation(payload), by: "規則模板（模型呼叫失敗：" + err.message + "）" };
    }
    const check = Base.verifySummary(text, { facts: facts });
    const banned = BANNED.filter(function (w) { return text.indexOf(w) !== -1; });
    if (check.ok && !banned.length) return { text: text, by: model.model };
    feedback = check.problems.concat(banned.map(function (w) { return "出現行銷用語「" + w + "」"; })).map(function (p) { return "- " + p; }).join("\n");
  }
  return { text: templateExplanation(payload), by: "規則模板（模型說明 3 次都沒通過數字或用字檢查）" };
}

/**
 * ctx：{ plan_id, revision, cost_json（B 交給 C 的同一份）, fx_rate（C 的同一個快照）, model, issues }
 * projection 是 A 依欄位分配表分給 D 的畫像子集（持卡數、全職學生、年齡、城市）。
 */
async function run(projection, ctx) {
  const status = projection.status || {};
  const fx = ctx.fx_rate;
  // 四類計算都透過 MCP（D 的 payment-compare Server）呼叫
  const pay = ctx.tools || Mcp.toolbox("payment-compare", "D");
  const schools = await Promise.all(
    (ctx.cost_json || []).map(async function (p) {
      const tuition = p.costs && p.costs.tuition ? p.costs.tuition.amount : null;
      const living = p.costs && p.costs.living ? p.costs.living : {};
      const parts = await Promise.all([
        pay.call("remittance_calc", { school_ref: p.school_ref || p.program_id, tuition_gbp: tuition, fx_rate: fx }),
        living.monthly != null && living.months ? pay.call("fx_plan", { need_gbp: living.monthly * living.months, fx_rate: fx }) : null,
        pay.call("card_compare", { monthly_gbp: living.monthly == null ? null : living.monthly, months: living.months, fx_rate: fx, status: status }),
      ]);
      return {
        school_id: p.program_id,
        university: p.university,
        fx_rate: fx || null,
        remittance: parts[0],
        fx_plan: parts[1],
        cards: parts[2],
      };
    })
  );
  const insurance = await pay.call("insurance_lines", {});
  const payload = {
    schools: schools,
    insurance: { lines: insurance.lines.map(function (l) { return { name: l.name, category: l.category, mandatory: l.mandatory, covers: l.covers }; }), note: insurance.totalNote, ranked: false, referral: "需要投保請洽登錄業務員或保險代理人，本站不推薦保單" },
    reminders: ["匯款前確認收款帳戶是學校官方公告的；小心假學校、假房東、假獎學金", "付款工具依手續費由低至高排列，本站未與任何機構合作"],
    explanation: null,
    explanation_by: null,
  };
  const writing = explain(payload, ctx.model, ctx.issues);
  if (ctx.onWriting) ctx.onWriting(); // 數字都算好了，只剩 AI 寫說明：讓其他人可以先動
  const exp = await writing;
  payload.explanation = exp.text;
  payload.explanation_by = exp.by;
  const sources = [];
  Products.cards().forEach(function (c) { (c.sourceUrls || []).forEach(function (u) { sources.push({ field: "cards." + c.id, url: u, updated_at: c.checkedAt || null }); }); });
  Products.fxAccounts().forEach(function (a) { (a.sourceUrls || []).forEach(function (u) { sources.push({ field: "fx_accounts." + a.id, url: u, updated_at: a.checkedAt || null }); }); });
  return Contract.envelope({
    plan_id: ctx.plan_id, revision: ctx.revision, agent: "D",
    status: schools.length ? "ok" : "insufficient",
    payload: payload,
    assumptions: ["刷卡與匯款費用不含匯差與回饋", "分批換匯以 3 批、匯率 ±10% 演練"],
    sources: sources,
    ai_generated: exp.by.indexOf("規則模板") !== 0,
  });
}

module.exports = { run: run, explain: explain, templateExplanation: templateExplanation, cards: cards, fxPlan: fxPlan, remittance: remittance, STUDENT_CARD_LIMIT_TWD: STUDENT_CARD_LIMIT_TWD, BANNED: BANNED };
