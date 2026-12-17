(function(root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../../shared/contract"));
  else root.ARevision = factory(root.Contract);
})(globalThis, function(Contract) {
  "use strict";
  const order = ["B","C","D","E"];
  function diffProfile(before,after) {
    const changedFields = [];
    function walk(a,b,path) {
      if (Contract.contentKey(a) === Contract.contentKey(b)) return;
      if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
        for (const key of new Set([...Object.keys(a),...Object.keys(b)])) walk(a[key],b[key],path ? path+"."+key : key);
      } else if (path !== "revision") changedFields.push(path);
    }
    walk(before,after,"");
    let start = 4, unknown = false;
    for (const field of changedFields) {
      if (field === "status.cards_held") start = Math.min(start,2);
      else if (/^finance\.(own_funds_twd|family_support_twd|family_income_band|expected_monthly_income_twd|other_unsecured_debt)$/.test(field)
        || /^(savings|family|fxRate|monthlyCap|livingMonthly|livingMonths|reservePct|otherGbp|twdExpenses|ratePct|termMonths|courseMonths|awardedTwd|otherScholarshipTwd|fxShockPct)$/.test(field)) start = Math.min(start,1);
      else {
        start = 0;
        if (!/^(academic\.|goal\.|consent\.|status\.|finance\.budget_cap_twd$|plan_id$|intakeYear$|special_status$)/.test(field)) unknown = true;
      }
    }
    return {changedFields,rerunAgents:order.slice(start),reason:unknown ? "unknown_change" : start===4 ? "unchanged" : "inputs_changed"};
  }
  function next(session,state,mode,profile) {
    const previous = session.context;
    const full = mode === "full-profile";
    const {profile:input,revision:ignored,...extras} = state;
    const fields = full ? input : {...input,status:state.status,consent:state.consent};
    const other = Contract.contentKey([mode || "existing-demo",extras]);
    const samePlan = previous && previous.plan_id === profile.plan_id;
    const change = samePlan && previous.other === other ? diffProfile(previous.fields,fields) :
      {rerunAgents:order.slice(),changedFields:[],reason:samePlan ? "case_changed" : "new_plan"};
    const revision = samePlan ? Math.max(previous.revision+1,profile.revision) : profile.revision;
    const job = {plan_id:profile.plan_id,revision,other,fields:Contract.clone(fields),change,cache:{}};
    session.context = job;
    if (full) state.profile.revision = revision;
    else state.revision = revision;
    return {job,previous: samePlan ? previous : null};
  }
  function fingerprint(state,opts) {
    const {profile,revision,...other} = state;
    const {revision:version,...fields} = profile || {};
    return Contract.contentKey([opts.profileMode || "existing-demo",other,fields]);
  }
  return {diffProfile,next,fingerprint};
});
