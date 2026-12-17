/** Student-facing projection. Never expose the internal binding string or raw review. */
(function(root,factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./aggregate"),require("../../shared/contract"));
  else root.AReport = factory(root.AModule,root.Contract);
})(globalThis,function(A,Contract) {
  "use strict";
  function composeReport({profileRef,snapshot,agentResults,review}) {
    const matches = snapshot && snapshot.publication_state === "published" &&
      Array.isArray(snapshot.items) && snapshot.items.length > 0 &&
      snapshot.items.every(item=>item?.fee && item.fee_id === item.fee.fee_id &&
        item.item_version === item.fee.item_version && item.fee.program_id === snapshot.program_id &&
        item.fee.school_id === snapshot.school_id && item.fee.intake === snapshot.intake) &&
      ["plan_id","revision","snapshot_id"].every(k => profileRef?.[k] === snapshot[k])
      && Contract.contentKey(snapshot) === Contract.contentKey(agentResults?.snapshot);
    const summary = A.summarize(matches ? agentResults : null,review);
    const audit = typeof review?.audit_log_id === "string" ? review.audit_log_id.trim() : "";
    const actions = [], fees = [];
    const required = matches && Array.isArray(snapshot.required_fee_ids) ? snapshot.required_fee_ids : [];
    if (matches && Array.isArray(snapshot.items)) {
      for (const {fee_id:id,item_version:version,fee} of snapshot.items) {
        const source = fee.source_ref || {};
        const kind = fee.inclusion_flag === "待確認" ? "unknown" : source.self_reported ? "self_reported" :
          fee.assumption || source.assumption ? "assumption" : /^https?:\/\//.test(source.url) ? "sourced" : "source_missing";
        const needed = required.includes(id);
        fees.push({id,version,required:needed,name:fee.name,inclusion:fee.inclusion_flag,kind,
          url:kind==="sourced" ? source.url : null,checked:kind==="sourced" ? source.consulted || null : null,
          amount:["unknown","source_missing"].includes(kind) ? null : fee.amount,currency:fee.currency});
        if (needed && kind === "unknown") actions.push({id,kind,text:"向校方確認「"+fee.name+"」是否另收，請保留含學年與金額的回覆。"});
        if (needed && kind === "self_reported") actions.push({id,kind,text:"「"+fee.name+"」仍是自報，請交由審查者核對校方證明。"});
        if (needed && kind === "source_missing") actions.push({id,kind,text:"請補「"+fee.name+"」的原始來源。"});
      }
    }
    if (!matches || !required.length || required.some(id=>!fees.some(f=>f.id===id))) {
      actions.push({kind:"snapshot_invalid",text:"請重新建立本校完整費用清單。"});
    } else if (!summary.complete && !actions.length) {
      actions.push({kind:"review_required",text:"請重新送審本次方案，先不要引用確定值。"});
    } else if (!audit && !actions.length) {
      actions.push({kind:"audit_required",text:"等候審查者提供這一版的稽核紀錄。"});
    }
    const released = summary.complete && !!audit && actions.length === 0;
    return {released,formal_demo:"尚未放行",fees,actions,
      plan_id:matches ? snapshot.plan_id : null,revision:matches ? snapshot.revision : null,
      snapshot_id:matches ? snapshot.snapshot_id : null,program_id:matches ? snapshot.program_id : null,
      intake:matches ? snapshot.intake : null,audit_log_id:released ? audit : null,
      known_subtotal_twd:matches ? summary.known_subtotal_twd ?? null : null,
      final_total_twd:released ? summary.final_total_twd : null,
      confirmed_gap_twd:released ? summary.confirmed_gap_twd : null,
      loan_amount_twd:released ? summary.loan_amount_twd : null,
      monthly_payment_twd:released ? summary.monthly_payment_twd : null};
  }
  // Only compare existing C outputs. A subtotal below the cap does not establish affordability.
  function budgetCheck(report,cap,simulation) {
    if (!Number.isFinite(cap) || cap < 0 || !Number.isFinite(report.known_subtotal_twd)) return null;
    const baseline = report.known_subtotal_twd > cap ? "exceeds" : report.released ? "within_estimate" : "inconclusive";
    const exceeds = [], messages = [];
    if (baseline === "exceeds") messages.push("基準的已知小計已超過預算，請先核對可以調整的支出。");
    if (baseline === "inconclusive") messages.push("目前小計未超過預算，仍須核對必要費用才能判斷。");
    if (simulation?.ok) {
      for (const item of simulation.scenarios) {
        if (item.id !== "baseline" && Number.isFinite(item.knownSubtotal) && item.knownSubtotal > cap) {
          exceeds.push(item.id);
          messages.push(item.label+" 情境的已知小計超過預算。");
        }
      }
    }
    return {baseline,exceeds,messages};
  }
  return {composeReport,budgetCheck};
});
