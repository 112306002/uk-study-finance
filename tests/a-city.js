const assert = require("node:assert/strict");
const c = require("../agents/coordinator");
const {loadApp} = require("./fake-dom");

async function isolate(role, damage) {
  const worker = c.AGENTS.find(a=>a.module===role), original=worker.prepare;
  worker.prepare=ctx=>{
    const prep=original(ctx);
    damage(prep.data);
    return prep;
  };
  try {
    const out=await c.run(c.demoCase());
    assert.equal(out.ok,false,role+" must reject mismatched results");
    assert.equal(out.schools[0].agent,role);
    assert.deepEqual(Object.keys(out.reports),["edinburgh"]);
    assert.deepEqual(out.priorities.map(item=>item.key),["edinburgh"]);
    assert.equal(out.agents[3].data.payments.glasgow,undefined);
    assert.equal(out.reports.edinburgh.known_subtotal_twd,2972321.1);
  } finally { worker.prepare=original; }
}
async function main(){
  await isolate("C",d=>{if(d.plans.glasgow) d.plans.glasgow.scenario.known_subtotal_twd++;});
  console.log("PASS A12 inconsistent cost subtotal isolated");
  await isolate("D",d=>{if(d.payments.glasgow) d.payments.glasgow.tuition.compare.school_id="edinburgh";});
  console.log("PASS A12 cross-school payment isolated");
  await isolate("E",d=>{if(d.reviews.glasgow) d.reviews.glasgow.reviewed_snapshot="previous";});
  console.log("PASS A12 stale review isolated even for self reports");
  const app=loadApp();
  app.dispatch("click",{"data-ai-action":"run-demo"});
  const html=app.html("ai-root");
  assert.ok(html.includes("已知小計") && html.includes("尚未確定"));
  assert.equal(/reviewed_snapshot|finalTotal|confirmedGap|loanAmount|monthlyPayment|show_final_total/.test(html),false);
  const view=app.sandbox.AgentUI.controller.view.result;
  assert.equal(view.agents[2].data.plans.glasgow.known_subtotal_twd,2405567.85);
  assert.equal(view.agents[2].data.plans.glasgow.final_total_twd,null);
  assert.equal(view.agents[4].data.reviews.glasgow.released,false);
  assert.ok(c.runSync(c.demoCase()).agents[4].data.reviews.glasgow.reviewed_snapshot);
  console.log("PASS A13 student preview withholds internal calculations without changing worker data");
  const d=c.AGENTS[3], calc=d.prepare;
  d.prepare=ctx=>{
    const out=calc(ctx);
    out.data.payments.glasgow.deposit.compare.fee_purpose="tuition";
    return out;
  };
  try {
    const bad=c.previewStudent(c.demoCase());
    assert.equal(bad.blocked,true);
    assert.equal(bad.reason,"inconsistent_preview");
    assert.deepEqual(bad.agents,[]);
  } finally { d.prepare=calc; }
  console.log("PASS A12 mismatched tuition and deposit stop the synchronous preview");
  const G=require("../modules/guided/flow");
  const form=G.demoState();
  const session=c.createSession(form);
  const opts={session,now:"2026-12-13T02:00:00Z"};
  form.consent=c.demoCase().consent;
  form.profile.budget_cap_twd=2500000;
  form.whatIf={living_monthly_gbp:1400};
  const baseline=JSON.stringify(form);
  const two=await c.runStudent(form,opts);
  assert.equal(JSON.stringify(form),baseline);
  assert.equal(two.reports.glasgow.fx_boundary.last_within,42.64);
  assert.equal(two.reports.edinburgh.simulation.cases[0].expense_change_twd,-51660);
  assert.equal(two.reports.edinburgh.monthly_payment_twd,null);
  assert.deepEqual(two.schools.map(s=>s.key),form.selected);
  assert.equal(two.agents,undefined);
  assert.doesNotMatch(JSON.stringify(two),/reviewed_snapshot|finalTotal|confirmedGap|loanAmount|monthlyPayment|show_final_total/);
  console.log("PASS A13 authorized guided input returns decisions without internal worker output");
  const badForm=structuredClone(form);
  badForm.profile.budget_cap_twd="250萬";
  const invalid=await c.runStudent(badForm,opts);
  assert.equal(invalid.reason,"budget_invalid");
  assert.equal(invalid.reports,undefined);
  assert.equal(session.result,null);
  assert.equal(session.context.saved,null);
  console.log("PASS A13 invalid budget clears previous results before dispatch");
  form.selected=["edinburgh"];
  form.profile.budget_cap_twd=2970000;
  const ed=await c.runStudent(form,opts);
  assert.deepEqual(Object.keys(ed.reports),["edinburgh"]);
  assert.equal(ed.priorities[0].reason,"budget_sensitive");
  assert.doesNotMatch(ed.reply,/格拉斯哥/);
  const field=form.pending.edinburgh;
  field.choice="amount";
  field.amount="400";
  field.source="";
  assert.equal(G.applyPending(form,"edinburgh").ok,false);
  const noProof=await c.runStudent(form,opts);
  assert.equal(noProof.priorities[0].reason,"unknown_amount");
  assert.equal(noProof.reports.edinburgh.fees.find(f=>f.id==="school-insurance").amount,null);
  field.source="虛構案例 2026 年 12 月通知";
  assert.equal(G.applyPending(form,"edinburgh").ok,true);
  const fixed=await c.runStudent(form,opts);
  assert.equal(fixed.reports.edinburgh.known_subtotal_twd,2976626.1);
  assert.equal(fixed.reports.edinburgh.final_total_twd,null);
  assert.equal((await c.runStudent(form,opts)).revision,fixed.revision);
  form.selected=["glasgow"];
  const single=await c.runStudent(form,opts);
  assert.deepEqual(Object.keys(single.reports),["glasgow"]);
  assert.doesNotMatch(single.reply,/愛丁堡/);
  assert.equal(single.reports.glasgow.known_subtotal_twd,2405567.85);
  form.consent.consent_level=1;
  const publicOnly=await c.runStudent(form,opts);
  assert.equal(publicOnly.limited,true);
  assert.equal(publicOnly.reports,undefined);
  assert.equal(session.context,null);
  c.revokeSession(session);
  assert.equal((await c.runStudent(form,opts)).reason,"consent_revoked");
  assert.equal((await c.runStudent(G.demoState())).blocked,true);
  console.log("PASS A14 switch schools, correct evidence, replay, downgrade and revoke");
  const e=c.AGENTS[4], audit=e.prepare;
  e.prepare=ctx=>{
    const out=audit(ctx);
    delete out.data.reviews.glasgow;
    return out;
  };
  try {
    assert.equal(c.previewStudent(c.demoCase()).reason,"inconsistent_preview");
  } finally { e.prepare=audit; }
  console.log("PASS A12 missing school review cannot silently disappear from preview");
}
main().catch(err=>{console.error(err);process.exitCode=1;});
