const assert=require('node:assert/strict');
const c=require('../agents/coordinator');
const G=require('../modules/guided/flow');
const {full}=require('./a-profile-fixtures');
const {trusted}=require('./a-fixtures');
async function main() {
  const demo=c.demoCase(), profile=full();
  profile.finance.own_funds_twd=600000;
  profile.finance.family_support_twd=900000;
  const state={profile,selected:demo.selected,assumptions:demo.profile,pending:{}};
  const opts={profileMode:'full-profile',session:c.createSession(state),now:'2026-12-13T00:00:00Z'};
  const unknown=await c.run(state,opts);
  for (const key of demo.selected) {
    const report=unknown.reports[key];
    assert.equal(report.released,false);
    assert.equal(report.actions[0].kind,'unknown');
    assert.equal(report.final_total_twd,null);
    assert.equal(report.fees.find(f=>f.id==='school-insurance').amount,null);
  }
  state.pending=demo.pending;
  const self=await c.run(state,opts);
  for (const key of demo.selected) {
    const report=self.reports[key];
    assert.equal(report.actions[0].kind,'self_reported');
    assert.equal(report.confirmed_gap_twd,null);
    assert.equal(report.revision,2);
    assert.match(self.reply,/核對校方證明/);
  }
  console.log('PASS A7 two-school cost evidence moves from unknown to self-reported');
  const glasgow=self.reports.glasgow;
  // (34815 tuition + 1164 IHS + 558 visa + 18000 living) * 41 plus TWD 55000, then 5% reserve.
  assert.equal(glasgow.known_subtotal_twd,2405567.85);
  assert.equal(glasgow.budget.baseline,'inconclusive');
  assert.deepEqual(glasgow.budget.exceeds,['fx-up','worst']);
  assert.match(self.reply,/英鎊.*已知小計.*超過預算/);
  assert.ok(!self.reply.includes('確定可負擔'));
  const zero=structuredClone(state);
  zero.profile.finance.budget_cap_twd=0;
  const low=await c.run(zero,opts);
  assert.equal(low.reports.glasgow.budget.baseline,'exceeds');
  assert.equal(low.schools[0].trace[0],'B');
  console.log('PASS A7 scenario budget warnings with zero and unreleased amounts');
  const realA = c.AGENTS[0], prepareA=realA.prepare;
  realA.prepare = ctx => {
    const out=prepareA(ctx);
    for (const [key,raw] of Object.entries(out.data.snapshots)) {
      const clean=trusted(raw,raw.snapshot.snapshot_id);
      out.data.snapshots[key]={...raw,...clean};
    }
    return out;
  };
  try {
    const checked=await c.run(state,opts);
    for (const key of state.selected) {
      const report=checked.reports[key];
      assert.equal(report.actions[0].kind,'audit_required');
      assert.equal(report.released,false);
      assert.equal(report.final_total_twd,null);
      assert.equal(checked.agents[2].data.plans[key].released,false);
    }
    const changed=structuredClone(state);
    changed.profile.finance.own_funds_twd+=50000;
    const revised=await c.run(changed,opts);
    assert.equal(revised.reports.glasgow.revision,5);
    assert.equal(revised.agents[2].data.plans.glasgow.scenario.confirmed_gap_twd,655567.85);
    assert.equal(revised.reports.glasgow.confirmed_gap_twd,null);
    assert.equal(checked.reports.glasgow.revision,4);
    assert.ok(!revised.reply.includes('E 審查不是 PASS'),'explain missing audit, not an incorrect failed verdict');
  } finally {realA.prepare=prepareA;}
  console.log('PASS A7 synthetic sourced fees plus real E still require audit and a fresh revision');
  const misleading = {provider:'local-test',generate:async req=>req.template+'\n總成本已確定，可以放心申請，保證核貸。'};
  const safe=await c.run(state,{...opts,model:misleading});
  assert.equal(safe.summary_rejected,true);
  assert.ok(!safe.reply.includes('可以放心申請'));
  const flip = {provider:'local-test',generate:async req=>req.template.replace('£34,815','£2,000')};
  const swapped=await c.run(state,{...opts,model:flip});
  assert.equal(swapped.agents[1].summary_rejected,true,'a valid deposit cannot be substituted for tuition');
  console.log('PASS A7 unsupported promises and swapped amounts fall back to the source template');
}
main().catch(err => { console.error(err); process.exitCode = 1; });
