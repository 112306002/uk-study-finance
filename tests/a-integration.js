const assert = require("node:assert/strict");
const coordinator = require("../agents/coordinator");
const cost = coordinator.AGENTS[2];
const original = cost.prepare;

// Exercise the optional C interface even on the A-only branch.
function withEnvelope(transform = () => {}) {
  cost.prepare = ctx => {
    const prep = original(ctx);
    const key = ctx.a.selected[0], snap = ctx.a.snapshots[key].snapshot;
    prep.data.envelope ??= {
      plan_id:snap.plan_id, revision:snap.revision, agent:"C", status:"insufficient",
      payload:{schools:[{school_id:key,status:"insufficient"}],missing_fields:[],fx_snapshot_id:null},
      assumptions:[],sources:[],generated_at:snap.published_at,ai_generated:true
    };
    transform(prep.data.envelope,key,ctx);
    return prep;
  };
}
async function main() {
  const state = coordinator.demoCase();
  state.revision=3;
  withEnvelope();
  const result = await coordinator.run(state);
  const envelope = result.agents[2].data.envelope;
  assert.deepEqual(envelope.payload.schools.map(s=>s.school_id),state.selected);
  assert.equal(envelope.plan_id,"demo-plan");
  assert.equal(envelope.revision,3);
  assert.equal(envelope.status,"insufficient");
  console.log("PASS A8 preserves both C school receipts and their revision");
  for (const change of [env=>env.revision--,env=>env.payload.schools[0].school_id="edinburgh",env=>env.payload.schools=[]]) {
    withEnvelope((env,key)=>{if(key==="glasgow")change(env);});
    const mixed = await coordinator.run(state);
    assert.equal(mixed.ok,false);
    assert.deepEqual(Object.keys(mixed.reports),["edinburgh"]);
  }
  console.log("PASS A8 rejects stale or cross-school C data in isolation");
  withEnvelope();
  const fake = {provider:"synthetic",generate:async req=>req.template.replace("£34,815","£2,000")};
  const correction = await coordinator.run(state,{model:fake});
  const out = correction.agents[2];
  assert.equal(out.data.envelope.payload.explanation === out.summary,true);
  assert.equal(out.data.envelope.payload.explanation_by,out.summary_source);
  console.log("PASS A8 receipt and accepted explanation agree");
  const session = coordinator.createSession(state);
  let sent = 0;
  const model = {provider:"synthetic",generate:async () => {
    sent++;
    coordinator.revokeSession(session);
    return "保證借到 NT$999,999,999";
  }};
  const stopped = await coordinator.run(state,{session,model});
  assert.equal(stopped.blocked,true);
  assert.equal(sent,1,"no further model attempts after withdrawal");
  console.log("PASS A8 revocation also stops model retries");
  let now = "2026-12-13T01:00:00Z", attempts=0;
  const expires = coordinator.demoCase();
  expires.consent.consent_expires_at="2026-12-13T01:00:01Z";
  const until = await coordinator.run(expires,{now:()=>now,model:{provider:"test",generate:async()=>{
    attempts++;
    now=expires.consent.consent_expires_at;
    return "保證借到 NT$999,999,999";
  }}});
  assert.equal(until.blocked,true);
  assert.equal(attempts,1,"authorization required even on automatic retries");
  console.log("PASS A8 expiry stops model retries");
  withEnvelope();
  const demo=coordinator.demoCase();
  const fullState={demo:true,selected:demo.selected,pending:demo.pending,assumptions:demo.profile,
    profile:require("./a-profile-fixtures").full()};
  const opts={session:coordinator.createSession(fullState),profileMode:"full-profile",now:"2026-12-13T00:00:00Z"};
  const first=await coordinator.run(fullState,opts);
  fullState.profile.status.cards_held++;
  const audit=coordinator.AGENTS[4],prepare=audit.prepare,seen=[];
  audit.prepare=ctx=>{seen.push(ctx.c.envelope?.revision);return prepare(ctx);};
  try {
    const second=await coordinator.run(fullState,opts);
    assert.equal(second.ok,true);
    assert.deepEqual(seen,[2,2]);
    assert.equal(first.agents[2].data.envelope.revision,1);
  } finally { audit.prepare=prepare; }
  console.log("PASS A8 card-only changes send E current C receipts and preserve old receipts");
  cost.prepare=original;
  const fxCase=structuredClone(fullState);
  const fxOpts={profileMode:"full-profile",now:"2026-12-13T00:00:00Z"};
  fxCase.assumptions.fxSnapshotId="fx_20261202_1000";
  fxCase.assumptions.fxRate="41.2";
  const locked=await coordinator.run(fxCase,fxOpts);
  if (require("../modules/c/engine").fxSnapshot) {
    assert.equal(locked.agents[2].data.envelope.payload.fx_snapshot_id,fxCase.assumptions.fxSnapshotId);
    assert.equal(locked.reports.glasgow.fx_boundary.last_within,42.64);
  } else assert.equal(locked.reason,"fx_snapshot_invalid");
  fxCase.assumptions.fxRate="41";
  assert.equal((await coordinator.run(fxCase,fxOpts)).reason,"fx_snapshot_invalid");
  fxCase.assumptions.fxSnapshotId="constructor";
  assert.equal((await coordinator.run(fxCase,fxOpts)).reason,"fx_snapshot_invalid");
  console.log("PASS A8 full profile preserves locked rates or refuses unsupported and mismatched snapshots");
}
main().catch(err => { console.error(err); process.exitCode = 1; }).finally(()=>{cost.prepare=original;});
