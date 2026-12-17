const assert = require('node:assert/strict');
const fixture = require('./a-profile-fixtures');
const workflow = require('../modules/a/workflow');
const profile = fixture.full();
const base = {profile, revision:1, key:'glasgow', now:'2026-12-13T00:00:00Z'};
const reply = (req, payload = {}) => ({...req, payload});
async function main() {
  const calls = [];
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const running = workflow.run({...base, dispatch:async (agent, req) => {
    calls.push(agent);
    if (agent === 'B') await waiting;
    return reply(req, agent === 'E' ? {verdict:'PASS'} : {key:base.key});
  }});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['B']);
  release();
  assert.equal((await running).ok, true);
  assert.deepEqual(calls, ['B','C','D','E']);
  console.log('PASS A5 ordered dispatch');
  const attempts = [];
  const temporary = await workflow.run({...base,dispatch:async (agent,req) => {
    attempts.push(req.request_id);
    return {...req,status:'error',payload:{retryable:true}};
  }});
  assert.equal(temporary.ok,false);
  assert.equal(attempts.length,3);
  assert.equal(new Set(attempts).size,1);
  let malformed = 0;
  const bad = await workflow.run({...base,dispatch:async (agent,req) => {
    malformed++; return {...req,revision:0,status:'error',payload:{retryable:true}};
  }});
  assert.equal(bad.reason,'invalid_response');
  assert.equal(malformed,1);
  const revise = async (agent,req) => reply(req, agent === 'E' ? {verdict:'退修',target:'D'} : {key:req.payload.key});
  const repairs = await workflow.run({...base,dispatch:revise});
  assert.deepEqual(repairs.trace,['B','C','D','E','D','E','D','E']);
  assert.equal(repairs.reason,'human_review');
  const insurance = await workflow.run({...base,dispatch:async (agent,req) =>
    reply(req,agent==='D'?{requiredInsurance:{flag:'extra',amount:30,source:'Synthetic notice'}}:
      agent==='E'?{verdict:'PASS'}:{key:base.key,insurance:req.payload.requiredInsurance})});
  assert.deepEqual(insurance.trace,['B','C','D','C','E']);
  assert.equal(insurance.results.C.insurance.amount,30);
  const reviewed = (fn,signal) => workflow.run({...base,timeoutMs:15,signal,dispatch:async (agent,req) =>
    agent==='E' ? fn(req) : reply(req,{key:base.key})});
  assert.equal((await reviewed(req=>reply(req,{}))).reason,'invalid_review');
  assert.equal((await reviewed(req=>({...req,status:'error'}))).ok,false);
  const timed = await reviewed(()=>new Promise(resolve=>setTimeout(()=>resolve(null),60)));
  assert.equal(timed.reason,'timeout');
  const abort = new AbortController();
  abort.abort();
  assert.equal((await reviewed(()=>null,abort.signal)).reason,'aborted');
  const coordinator = require('../agents/coordinator');
  const demo = coordinator.demoCase();
  const state = {profile, selected:demo.selected, assumptions:demo.profile, pending:demo.pending};
  const opts = {profileMode:'full-profile',now:base.now};
  const result = await coordinator.run(state,opts);
  const school = result.agents[0].data.snapshots.glasgow;
  assert.ok(school?.ok,'full profile and explicit assumptions produce a real snapshot');
  assert.equal(school.snapshot.plan_id,profile.plan_id);
  assert.equal(school.plan.available,200000,'canonical funds override the flat demo fields');
  assert.deepEqual(result.review.map(item=>item.released),[false,false]);
  assert.equal(result.audit.ok,true);
  console.log('PASS A5 full-profile with real workers');
  const realE = coordinator.AGENTS[4], original = realE.prepare;
  realE.prepare = ctx => {
    if (ctx.c.plans.glasgow) return {data:{reviews:{}}};
    return original(ctx);
  };
  try {
    const partial = await coordinator.run(state,opts);
    assert.equal(partial.ok,false);
    assert.deepEqual(partial.review.map(item=>item.key),['edinburgh']);
    assert.equal(partial.schools[0].reason,'invalid_review');
    assert.equal(partial.agents[2].data.plans.glasgow,undefined);
    assert.match(partial.reply,/格拉斯哥大學.*審查/);
  } finally { realE.prepare = original; }
  const missing = await coordinator.run({...state,assumptions:{}},opts);
  assert.ok(missing.missing.includes('fxRate'));
  assert.deepEqual(missing.agents,[]);
  const sequence = [], realB = coordinator.AGENTS[1], prepareB = realB.prepare;
  const agg = require('../modules/a/aggregate'), publish = agg.buildStudentPlan;
  realB.prepare = ctx => { sequence.push('B'); return prepareB(ctx); };
  agg.buildStudentPlan = input => { sequence.push('C'); return publish(input); };
  try {
    coordinator.runSync(demo);
    assert.equal(sequence[0],'B','sync preview must also wait for B');
  } finally { realB.prepare=prepareB; agg.buildStudentPlan=publish; }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
