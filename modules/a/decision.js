/** Local counterfactuals only. The C engine owns fee inclusion, reserve and rounding. */
(function(root,factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../c/engine"));
  else root.ADecision = factory(root.CModule);
})(globalThis,function(C) {
  "use strict";
  function matchesRate(id,rate) {
    if (id == null || id === "") return true;
    return typeof id === "string" && Object.hasOwn(C.FX_SNAPSHOTS || {},id) &&
      C.fxSnapshot(id,"GBP")?.rate === rate;
  }
  function compute(published,overrides) {
    return C.calculatePlan({...published.snapshot.assumptions,fees:published.plan.lines,...overrides});
  }

  // Find the two adjacent hundredths on either side of the cap without inverting
  // the formula: C applies its own rounding and skips included or unknown fees.
  function fxBoundary(published,cap) {
    if (!Number.isFinite(cap) || cap < 0 || !published?.plan?.ok) return null;
    const lines = published.plan.lines;
    if (!lines.some(f=>f.known && f.currency==="GBP" && f.inclusion==="extra" && f.amount>0) ||
        lines.some(f=>!["GBP","TWD","NTD"].includes(f.currency) || f.amount < 0)) return null;
    const subtotal = cents => compute(published,{fxRate:cents/100,fxSnapshot:null}).knownSubtotal;
    let low = 0, high = 1;
    while (subtotal(high) <= cap) {
      if (!Number.isSafeInteger(high*2)) return null;
      high *= 2;
    }
    while (high-low > 1) {
      const middle = low + Math.floor((high-low)/2);
      if (subtotal(middle) <= cap) low = middle;
      else high = middle;
    }
    const over = subtotal(high);
    if (!Number.isFinite(over) || over<=cap || (low && low/100===high/100)) return null;
    return {basis:"known_subtotal",last_within:low ? low/100 : null,first_over:high/100,
      within_subtotal_twd:low ? subtotal(low) : null,over_subtotal_twd:over};
  }
  function simulate(published,input,months,cap) {
    const base = published.plan;
    function trial(id,values) {
      const funds = {...base.funds};
      if (values.extra_savings_twd !== undefined) funds.savings += values.extra_savings_twd;
      if (values.extra_cash_award_twd !== undefined) funds.scholarship += values.extra_cash_award_twd;
      const fees = base.lines.map(f => f.id === "living" && values.living_monthly_gbp !== undefined
        ? {...f,amount:values.living_monthly_gbp*months} : f);
      const result = compute(published,{funds,fees});
      return {id,known_subtotal_twd:result.knownSubtotal,available_twd:result.available,
        expense_change_twd:Number((result.knownSubtotal-base.knownSubtotal).toFixed(2)),
        funds_change_twd:Number((result.available-base.available).toFixed(2)),
        above_budget:Number.isFinite(cap) ? result.knownSubtotal>cap : null};
    }
    const fields = {extra_savings_twd:"savings",extra_cash_award_twd:"cash_award",living_monthly_gbp:"living"};
    const invalid = {hypothetical:true,error:"invalid_scenario",cases:[]};
    if (!input || typeof input!=="object" || Array.isArray(input) ||
        Object.keys(input).some(k=>!Object.hasOwn(fields,k) || !Number.isFinite(input[k]) || input[k]<0 ||
          input[k]>Number.MAX_SAFE_INTEGER/100)) return invalid;
    if (Object.hasOwn(input,"living_monthly_gbp") && (!Number.isSafeInteger(months) || months<1 ||
        !base.lines.some(f=>f.id==="living" && f.currency==="GBP" && f.inclusion==="extra" && f.known))) {
      return {...invalid,error:"invalid_duration"};
    }
    const cases = Object.keys(fields).filter(k=>Object.hasOwn(input,k)).map(k=>trial(fields[k],{[k]:input[k]}));
    if (cases.length>1) cases.push(trial("combined",{...input}));
    if (cases.some(row=>[row.available_twd,row.known_subtotal_twd].some(v=>!Number.isFinite(v) || Math.abs(v)>Number.MAX_SAFE_INTEGER/100))) return invalid;
    return {hypothetical:true,cases,inputs:{...input}};
  }
  function prioritize(reports,snapshots,cap) {
    const queue = [];
    for (const [key,report] of Object.entries(reports)) {
      const published = snapshots[key];
      for (const action of report.actions) {
        let reason = action.kind === "unknown" ? "unknown_amount" :
          action.kind === "self_reported" ? "unverified" : action.kind;
        if (action.kind==="self_reported" && Number.isFinite(cap) && report.known_subtotal_twd>cap &&
            published?.snapshot.snapshot_id===report.snapshot_id) {
          // Sensitivity only: compare the remaining lines, never write a zero fee.
          const fees = published.plan.lines.filter(f=>f.id!==action.id);
          if (compute(published,{fees}).knownSubtotal<=cap) reason="budget_sensitive";
        }
        const hint = reason==="budget_sensitive" ? "若校方確認這筆不用另付，已知小計就會回到預算內。" : "";
        queue.push({key,id:action.id,kind:action.kind,reason,text:hint+action.text});
      }
    }
    const ranks = {snapshot_invalid:0,budget_sensitive:1,unknown_amount:2,source_missing:2,unverified:3};
    return queue.sort((a,b)=>(ranks[a.reason] ?? 4)-(ranks[b.reason] ?? 4));
  }
  function describe(report) {
    const fx = report.fx_boundary, sim = report.simulation, lines = [];
    const money = n=>n.toLocaleString("zh-TW",{maximumFractionDigits:2});
    if (fx) {
      const within = fx.last_within===null ? "" : fx.last_within.toFixed(2)+" 時仍在預算內，";
      lines.push("只看已知小計，英鎊兌台幣匯率 "+within+fx.first_over.toFixed(2)+" 時已超出預算。這是試算界線，非匯率預測。");
    }
    if (sim?.error) lines.push("無法模擬，請核對金額、幣別及生活費月數。");
    if (sim?.cases.length) {
      lines.push("以下是假設，未改動原方案。只比較已知小計與可用資金，未核費用仍須確認。");
      for (const row of sim.cases) {
        const label = row.id==="living" ? "每月生活費改為 £"+money(sim.inputs.living_monthly_gbp) :
          row.id==="savings" ? "增加自備款 NT$"+money(row.funds_change_twd) :
          row.id==="cash_award" ? "額外現金獎學金 NT$"+money(row.funds_change_twd)+"（不含已列獎助或學費減免）" : "合併調整";
        const delta = row.expense_change_twd;
        const change = delta ? "（"+(delta>0 ? "增加" : "減少")+" NT$"+money(Math.abs(delta))+"）" : "";
        lines.push(label+"，已知小計 NT$"+money(row.known_subtotal_twd)+change+"，可用資金 NT$"+money(row.available_twd)+"。");
      }
    }
    return lines;
  }
  return {matchesRate,fxBoundary,simulate,prioritize,describe};
});
