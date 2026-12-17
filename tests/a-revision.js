const assert = require('node:assert/strict');
const {full} = require('./a-profile-fixtures');
const {diffProfile} = require('../modules/a/revision');
const c = require('../agents/coordinator');
async function main() {
  const before = full(), after = full();
  after.finance.own_funds_twd = 50000;
  assert.deepEqual(diffProfile(before,after).rerunAgents,['C','D','E']);
  console.log('PASS A6 funds avoid reselection');
  for (const [group,key,value,first] of [
    ['finance','budget_cap_twd',0,'B'],['academic','language_test',{},'B'],['goal','intake','2028-09','B'],
    ['status','cards_held',2,'D'],['finance','family_support_twd',123,'C']
  ]) {
    const changed = full(); changed[group][key]=value;
    assert.equal(diffProfile(before,changed).rerunAgents[0],first);
  }
  assert.deepEqual(diffProfile(before,full()).rerunAgents,[]);
  assert.equal(diffProfile(before,{...before,new_rule:true}).reason,'unknown_change');
  const demo = c.demoCase(), state = {profile:before,selected:demo.selected,assumptions:demo.profile,pending:demo.pending};
  const options = {profileMode:'full-profile',now:'2026-12-13T00:00:00Z'};
  const session = c.createSession(state), opts = {...options,session};
  const first = await c.run(state,opts), saved = JSON.stringify(first);
  const b = c.AGENTS[1], prepare=b.prepare;
  let calls=0;
  b.prepare = ctx => {calls++;return prepare(ctx);};
  const second = await c.run({...state,profile:after},opts);
  b.prepare=prepare;
  assert.equal(calls,0);
  assert.equal(second.revision,2);
  assert.equal(second.schools[0].reused.B,1);
  assert.equal(JSON.stringify(first),saved);
  const fresh = await c.run({...state,profile:{...after,revision:2}},options);
  for (const key of state.selected) {
    assert.deepEqual(second.agents[2].data.plans[key].scenario,fresh.agents[2].data.plans[key].scenario);
    assert.equal(second.agents[0].data.snapshots[key].snapshot.revision,2);
  }
  const cards = structuredClone(after); cards.status.cards_held++;
  const third = await c.run({...state,profile:cards},opts);
  assert.deepEqual(third.schools[0].trace,['D','E']);
  assert.deepEqual(third.schools[0].reused,{B:1,C:2});
  const freshCards = await c.run({...state,profile:{...cards,revision:3}},options);
  for (const key of state.selected) {
    assert.deepEqual(third.agents[2].data.plans[key].scenario,freshCards.agents[2].data.plans[key].scenario);
    assert.equal(third.agents[0].data.snapshots[key].snapshot.revision,3);
    const binding = JSON.parse(third.agents[4].data.reviews[key].reviewed_snapshot);
    assert.equal(binding.snapshot.revision,3);
  }
  assert.equal(third.audit.ok,true);
  const duplicate = await c.run({...state,profile:cards},opts);
  assert.equal(duplicate.revision,3);
  assert.deepEqual(duplicate.change.rerunAgents,[]);
  assert.equal(session.history.length,3);
  const edited = {...state,profile:structuredClone(cards)};
  edited.profile.finance.own_funds_twd++;
  const [one,two] = await Promise.all([c.run(edited,opts),c.run(edited,opts)]);
  assert.equal(one.revision,4);
  assert.equal(two.revision,4);
  assert.equal(session.history.length,4);
  let started, release;
  const ready = new Promise(resolve=>{started=resolve;});
  const model = {provider:'deferred',generate:req=>new Promise(resolve=>{started();release=()=>resolve(req.template);})};
  const slow = c.run(state,{...opts,model});
  await ready;
  const latest = await c.run(edited,opts);
  release();
  assert.equal((await slow).reason,'run_superseded');
  assert.equal(session.result.revision,latest.revision);
  const older = c.run(state,{...opts,model});
  await new Promise(resolve=>setImmediate(resolve));
  const invalid = structuredClone(edited);
  invalid.profile.academic.grade_scale=null;
  assert.equal((await c.run(invalid,opts)).blocked,true);
  release();
  assert.equal((await older).reason,'run_superseded');
  assert.equal(session.result,null);
  console.log('PASS A6 deduplication, partial/full parity and late responses');
  const downgraded = structuredClone(edited);
  downgraded.profile.consent.consent_level=1;
  assert.equal((await c.run(downgraded,opts)).limited,true);
  assert.equal(session.context,null,'public-only session must discard prior financial caches');
  assert.equal(session.history,null);
  console.log('PASS A6 downgrade clears financial history');
  const callsToModel = [];
  const counter = {provider:'local-counter',generate:async req=>{callsToModel.push(req.prompt);return req.template;}};
  const measured = {...options,session:c.createSession(state),model:counter};
  await c.run(state,measured);
  callsToModel.length=0;
  const partial = await c.run({...state,profile:after},measured);
  assert.equal(partial.audit.ok,true);
  assert.equal(callsToModel.some(s=>s.includes('選校與獎學金（B）')),false,'unchanged B should not incur another model request');
  console.log('PASS A6 reuse avoids B model calls too');
}
const watchdog = setTimeout(()=>{throw new Error("revision test did not settle");},30000);
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(()=>clearTimeout(watchdog));
