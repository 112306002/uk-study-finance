"use strict";
/**
 * D 的四類計算工具（匯款、換匯情境、支付工具、保險對照），由 MCP Server「payment-compare」對外提供。
 * 內容原本寫在 system/d/agent.js，搬到這裡讓 MCP Server 和 D 共用同一份，計算一字未改。
 */
const Pay = require("../../modules/d/payments.js");
const Products = require("../../modules/d/products.js");

const STUDENT_CARD_LIMIT_TWD = 20000; // 信用卡業務機構管理辦法第 23 條：全職學生每家額度不超過新臺幣 2 萬元
const STUDENT_CARD_ISSUERS_MAX = 3;   // 以 3 家發卡機構為限
const DECLARATION_TWD = 500000;       // 單筆結匯達等值新臺幣 50 萬元以上須填申報書（R-07）

function round(n) { return Math.round(n); }

/** remittance_calc：學費怎麼匯。學校收不收、有沒有報價照組員資料；沒有報價就不排名。 */
function remittance(schoolRef, tuitionGbp, fxRate) {
  const amountTwd = tuitionGbp != null && fxRate ? round(tuitionGbp * fxRate) : null;
  const channels = Pay.compare({ school_id: schoolRef, fee_purpose: "tuition", amount_due: tuitionGbp, currency: "GBP" });
  const accounts = tuitionGbp != null && fxRate ? Products.compare({ amountGbp: tuitionGbp, fxRate: fxRate, count: 1 }).fxAccounts : [];
  return {
    tuition_gbp: tuitionGbp,
    tuition_twd_est: amountTwd,
    declaration_required: amountTwd != null ? amountTwd >= DECLARATION_TWD : null,
    channels: (channels.channels || []).map(function (c) { return { name: c.name, school_acceptance: c.school_acceptance, source_url: c.source_url || null, own_bank: false, partner: false }; }),
    ranking: channels.ranking || null,
    bank_side_fees: accounts.map(function (a) { return { label: a.label, fee_twd: a.feeTwd == null ? null : a.feeTwd, excludes_spread: !a.spreadIncluded, status: a.status }; }),
    note: (channels.channels || []).length ? (channels.ranking ? channels.message : "學校認可的管道對台灣付款人沒有公開報價，不排名、不選最便宜") : "這所學校的付款管道還沒收錄，請看學校付款頁",
  };
}

/** fx_plan_sim：一次換 vs 分 3 批換，在基準與 ±10% 匯率下各要多少台幣。只呈現差異，不預測匯率。 */
function fxPlan(needGbp, fxRate) {
  if (needGbp == null || !fxRate) return null;
  const rates = { base: fxRate, up: fxRate * 1.1, down: fxRate * 0.9 };
  return {
    need_gbp: needGbp,
    lump_sum_twd: round(needGbp * fxRate),
    split_three_twd: {
      all_base: round(needGbp * fxRate),
      rising: round(needGbp / 3 * (rates.base + (rates.base + rates.up) / 2 + rates.up)),
      falling: round(needGbp / 3 * (rates.base + (rates.base + rates.down) / 2 + rates.down)),
    },
    note: "分批換匯是情境演練：匯率上升時先換比較省、下降時晚換比較省，本站不預測匯率",
  };
}

/** card_compare：月生活費用刷卡的年淨成本，與學生卡額度檢查；額度不足時重新規劃。 */
function cards(monthlyGbp, months, fxRate, status) {
  if (monthlyGbp == null || !months || !fxRate) return null;
  const compared = Products.compare({ amountGbp: monthlyGbp, fxRate: fxRate, count: 1 });
  const monthlyTwd = round(monthlyGbp * fxRate);
  const list = compared.cards.map(function (c) {
    const yearFee = c.feeTwd == null ? null : c.feeTwd * months;
    return { label: c.label, fee_pct: c.feePct == null ? null : c.feePct, monthly_fee_twd: c.feeTwd == null ? null : c.feeTwd, year_fee_twd: yearFee, status: c.status, own_bank: false, partner: false };
  });
  const ranked = list.filter(function (c) { return c.year_fee_twd != null; }).sort(function (a, b) { return a.year_fee_twd - b.year_fee_twd; });
  const student = status && status.full_time_student === true;
  const held = status && typeof status.cards_held === "number" ? status.cards_held : null;
  let limit = null;
  let replan = null;
  if (student) {
    const issuers = Math.min(STUDENT_CARD_ISSUERS_MAX, Math.max(1, held || 1));
    limit = { per_card_twd: STUDENT_CARD_LIMIT_TWD, issuers_max: STUDENT_CARD_ISSUERS_MAX, usable_twd: issuers * STUDENT_CARD_LIMIT_TWD, monthly_need_twd: monthlyTwd, enough: monthlyTwd <= issuers * STUDENT_CARD_LIMIT_TWD, note: "全職學生以 3 家發卡機構為限、每家額度不超過新臺幣 2 萬元，發卡機構會通知父母" };
    if (!limit.enough) {
      const debit = compared.fxAccounts.map(function (a) { return { label: a.label, per_transfer_fee_twd: a.feeTwd == null ? null : a.feeTwd, status: a.status }; });
      replan = {
        reason: "每月生活費約 NT$" + monthlyTwd.toLocaleString("en-US") + "，超過學生信用卡可用額度 NT$" + limit.usable_twd.toLocaleString("en-US"),
        options: [
          { id: "fx-debit", label: "外幣帳戶＋外幣簽帳金融卡：直接扣外幣存款，不占信用額度", accounts: debit },
          { id: "combo", label: "信用卡＋簽帳卡組合：信用卡支付 NT$" + limit.usable_twd.toLocaleString("en-US") + " 以內，其餘用簽帳卡", credit_twd: limit.usable_twd, debit_twd: monthlyTwd - limit.usable_twd },
        ],
      };
    }
  }
  return { monthly_spend_gbp: monthlyGbp, monthly_spend_twd: monthlyTwd, months: months, cards: list, ranking: ranked.map(function (c) { return c.label; }), ranking_basis: "年手續費由低到高（不含匯差與回饋）", student_limit: limit, replan: replan };
}

/** insurance_lines：保險項目對照，不排序、不推薦保單。 */
function insurance() {
  return Products.insurance();
}

module.exports = { remittance, fxPlan, cards, insurance, STUDENT_CARD_LIMIT_TWD, STUDENT_CARD_ISSUERS_MAX, DECLARATION_TWD };
