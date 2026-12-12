var assert = require('assert');
var A = require('../modules/a/aggregate.js');
var G = require('../modules/guided/flow.js');
var E = require('../modules/e/review.js');

// Reproduces the real guided path: a student's text is not verified evidence.
var model = G.evaluate(G.demoState(), 'glasgow');
assert.strictEqual(model.review.verdict, 'PASS');
assert.strictEqual(model.summary.complete, false, 'unverified required insurance must not release');
['final_total_twd', 'confirmed_gap_twd', 'loan_amount_twd', 'monthly_payment_twd'].forEach(function (key) {
  assert.strictEqual(model.summary[key], null, key);
});
assert.ok(model.summary.known_subtotal_twd > 0);
assert.strictEqual(model.summary.formal_demo, '尚未放行');
console.log('PASS A1 unverified self-report cannot release');
// Trusted synthetic fixture: independent of student input and real-world fee claims.
function trusted(id) { return require('./a-fixtures.js').trusted(model.published,id); }
var good = trusted();
assert.strictEqual(A.summarize(good, A.reviewSnapshot(good,E.review)).complete, true);
var goodReview=A.reviewSnapshot(good,E.review);
[null, Object.assign({},goodReview,{verdict:'退修'}), Object.assign({},goodReview,{verdict:'轉真人'}), Object.assign({},goodReview,{blockers:[{code:'source'}]})].forEach(function (review) {
  var summary = A.summarize(good, review);
  assert.strictEqual(summary.complete, false);
  ['final_total_twd','confirmed_gap_twd','loan_amount_twd','monthly_payment_twd'].forEach(function (key) { assert.strictEqual(summary[key],null); });
});
['glasgow','edinburgh'].forEach(function(key) {
  ['none','extra'].forEach(function(flag) {
    var state = G.demoState();
    state.pending[key] = {choice:flag === 'none'?'none':'amount',source:'Synthetic school reply 2026-12-10',amount:'300',applied:{flag:'pending'}};
    assert.strictEqual(G.applyPending(state,key).ok,true);
    // Exercise the real self-report path, including a forged verified marker.
    var result = G.evaluate(state,key);
    assert.strictEqual(result.ok,true);
    assert.strictEqual(result.review.verdict,'PASS');
    result.published.snapshot.items.forEach(function(item) { if(item.fee.source_ref.self_reported) item.fee.source_ref.verified=true; });
    assert.strictEqual(A.summarize(result.published,A.reviewSnapshot(result.published,E.review)).complete,false);
  });
});
console.log('PASS A1 gate and trusted positive control');
var Coordinator=require('../agents/coordinator.js');
var result=Coordinator.runSync(Coordinator.demoCase());
var plans=result.agents.filter(function(a){return a.module==='C';})[0].data.plans;
assert.deepStrictEqual(Object.keys(plans).sort(),['edinburgh','glasgow']);
Object.keys(plans).forEach(function(key){
 assert.strictEqual(plans[key].released,false,'chat bypass '+key);
 assert.strictEqual(plans[key].sim.confirmed,false);
});
console.log('PASS A1 chat entry uses the same release gate');
