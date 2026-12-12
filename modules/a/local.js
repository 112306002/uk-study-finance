/** Translate one authorized student case to independent, local school runs. */
(function(root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(
    require("./workflow"), require("../guided/flow"), require("../b/programmes"), require("../../shared/contract"), require("./report"), require("./decision"));
  else root.ALocal = factory(root.AWorkflow, root.GuidedFlow, root.BModule, root.Contract, root.AReport, root.ADecision);
})(globalThis, function(Workflow, G, B, Contract, Report, Decision) {
  "use strict";
  const clone = Contract.clone;
  function validPayments(data,key,school) {
    const payments = data?.payments?.[key];
    return !!payments &&
      ["deposit","tuition"].every(purpose=>{
        const row = payments[purpose], cmp = row?.compare;
        return cmp?.school_id===school && cmp.fee_purpose===purpose &&
          cmp.currency===row.outstanding?.currency && cmp.amount_due===row.outstanding?.amount;
      });
  }
  function sameCost(entry,published) {
    return entry?.ok && entry.snapshot_id===published.snapshot.snapshot_id &&
      Contract.contentKey(entry.scenario)===Contract.contentKey(published.scenario) &&
      Contract.contentKey(entry.plan)===Contract.contentKey(published.plan);
  }
  function sameReview(review,{snapshot,plan,scenario}) {
    return review?.reviewed_snapshot===Contract.contentKey({snapshot,plan,scenario});
  }
  function validCost(data,key,profile,published) {
    if (!sameCost(data?.plans?.[key],published) || Object.keys(data.plans).length !== 1) return false;
    // The legacy calculator has no receipt. Once present it must describe this school only.
    if (!("envelope" in data)) return true;
    const env = data.envelope, payload = env?.payload, schools = payload?.schools;
    return Contract.validateEnvelope(env,{agent:"C",plan_id:profile.plan_id,revision:profile.revision}).ok &&
      Array.isArray(schools) && schools.length === 1 && schools[0]?.school_id === key &&
      schools[0].status === env.status && ["ok","insufficient"].includes(env.status) &&
      Array.isArray(payload.missing_fields) && payload.missing_fields.every(field=>field?.school_id===key) &&
      (payload.fx_snapshot_id ?? null) === (data.plans[key].scenario.fx_snapshot_id ?? null) &&
      (data.plans[key].released || env.status === "insufficient");
  }
  function inputs(state, full) {
    if (!full) return state.profile;
    const {finance,goal} = state.profile;
    const flat = {};
    for (const {id} of G.FIELDS) flat[id] = state.assumptions?.[id];
    flat.fxSnapshotId = state.assumptions?.fxSnapshotId;
    flat.intakeYear = goal.intake.slice(0,4);
    flat.savings = finance.own_funds_twd;
    flat.family = finance.family_support_twd;
    return flat;
  }

  function failure(reason, reply, missing = []) {
    return {failure:{ok:false,blocked:true,reason,reply,missing,agents:[],review:[],trace:[],pending:[],
      audit:{ok:false,checks:[]},model_failed:false,summary_rejected:false}};
  }

  // Keep the five-agent API. Merge only school-indexed maps, never cross-school review data.
  function combine(parts) {
    const prep = clone(parts[0]);
    for (const part of parts.slice(1)) {
      for (const name of ["snapshots","programmes","awards","plans","payments","products","reviews","lines"]) {
        if (part.data[name]) Object.assign(prep.data[name],part.data[name]);
      }
      if (part.data.selected) prep.data.selected.push(...part.data.selected);
      const env = prep.data.envelope, other = part.data.envelope;
      if (env && other) {
        env.payload.schools.push(...other.payload.schools);
        env.payload.missing_fields.push(...other.payload.missing_fields);
        env.sources.push(...other.sources);
        env.assumptions = [...new Set([...env.assumptions,...other.assumptions])];
        if (other.status !== "ok") env.status = other.status;
      }
    }
    prep.facts = parts.map(part => part.facts);
    for (const field of ["pending","sources","mustInclude"]) {
      prep[field] = [...new Map(parts.flatMap(p => p[field]).map(item => [JSON.stringify(item),item])).values()];
    }
    prep.template = [...new Set(parts.flatMap(p => p.template.split("\n")))].join("\n");
    return prep;
  }

  async function prepare(state, opts, tools) {
    const {profile,agents,guard,roleContext} = tools;
    const [A,Programme,Cost,Finance,E] = agents;
    const full = opts.profileMode === "full-profile";
    const flat = inputs(state,full);
    const checked = G.validateProfile(flat || {});
    if (!checked.ok) return failure("assumptions_missing","請補齊試算條件，空白不會當成零。",Object.keys(checked.errors));
    if (!Decision.matchesRate(flat.fxSnapshotId,checked.values.fxRate)) {
      return failure("fx_snapshot_invalid","無法核對所選匯率，請重選匯率快照或改用自填假設。");
    }
    if (!Array.isArray(state.selected) || !state.selected.length) return failure("selection_missing","請先選擇學程。");
    const keys = [...new Set(state.selected)];
    const schools = [], completed = [], reports = {};
    const cap = profile.finance?.budget_cap_twd;
    const trace = [{module:"A",agent:A.id,phase:"計算"}];
    for (const key of keys) {
      guard("C");
      const catalogue = B.list().find(p => p.key === key);
      if (!catalogue) {
        schools.push({ok:false,key:null,reason:"programme_unknown",trace:[]});
        continue;
      }
      const awards = awardFlags(state,key);
      const local = {profile:flat, selected:[key], pending:{}, awards:{[key]:awards}, demo:!!state.demo};
      const applied = state.pending?.[key]?.applied;
      if (applied) local.pending[key] = {applied};
      const ctx = {}, preps = [];
      const {job,previous} = tools.version;
      const prior = previous?.cache[key];
      const reused = {};
      let startIndex = 0;
      if (prior && !job.change.rerunAgents.includes("B")) {
        preps[1] = clone(prior.b);
        ctx.b = preps[1].data;
        reused.B = prior.originB;
        startIndex = 1;
      }
      let edition = 0;
      function snapshotId() {
        return ["snap",encodeURIComponent(profile.plan_id),catalogue.program_id,profile.revision,++edition].join("-");
      }
      // Only card-count changes leave all school and financial inputs unchanged.
      // Rebind a detached copy and let E independently verify it against C again.
      if (startIndex === 1 && job.change.rerunAgents[0] === "D") {
        preps[0] = clone(prior.a);
        ctx.a = preps[0].data;
        ctx.c = clone(prior.c);
        const published = ctx.a.snapshots[key], entry = ctx.c.plans[key];
        const old = published.snapshot.snapshot_id;
        const id = {revision:profile.revision,snapshot_id:snapshotId()};
        const provenance = {source_revision:prior.originC,reason:"status.cards_held"};
        Object.assign(published.snapshot,id,{reused:provenance,published_at:new Date().toISOString()});
        Object.assign(published.scenario,id);
        Object.assign(entry.scenario,id);
        entry.snapshot_id = id.snapshot_id;
        preps[0].facts.snapshots[key].snapshot = clone(published.snapshot);
        preps[0].template = preps[0].template.replace(old,()=>id.snapshot_id);
        // Reuse the calculation, never carry an older C receipt into a new E review.
        if ("envelope" in ctx.c) {
          ctx.c = cost().data;
          if (!validCost(ctx.c,key,profile,published)) {
            schools.push({key,name:catalogue.school_name_zh,ok:false,agent:"C",reason:"invalid_response",trace:[]});
            continue;
          }
        }
        reused.C = prior.originC;
        startIndex = 2;
      }
      function cost() {
        return Cost.prepare(roleContext("C",state,ctx,opts));
      }
      function dispatch(agent, req) {
        const payload = {key};
        if (agent === "B") {
          delete reused.B;
          preps[1] = Programme.prepare({profile:req.payload.profile,state:{selected:[key], awards:local.awards}});
          ctx.b = preps[1].data;
          if (ctx.b.programmes[key]?.program_id !== catalogue.program_id) throw new Error("programme_mismatch");
        }
        if (agent === "C") {
          delete reused.C;
          if (req.payload.requiredInsurance) local.pending[key] = {applied:req.payload.requiredInsurance};
          const identity = {plan_id:profile.plan_id,revision:profile.revision,published_at:req.generated_at,
            snapshot_id:snapshotId()};
          preps[0] = A.prepare({state:local, programmes:ctx.b.programmes, identity});
          ctx.a = preps[0].data;
          if (!ctx.a.snapshots[key]?.ok) return {...req,status:"insufficient",payload:null};
          preps[2] = cost();
          ctx.c = preps[2].data;
          if (!validCost(ctx.c,key,profile,ctx.a.snapshots[key])) return {...req,status:"error",payload:null};
        }
        if (agent === "D") {
          preps[3] = Finance.prepare(roleContext("D",state,ctx,opts));
          if (!validPayments(preps[3].data,key,catalogue.school_id) || Object.keys(preps[3].data.payments).length!==1)
            return {...req,status:"error",payload:null};
          payload.requiredInsurance = preps[3].data.requiredInsurance;
        }
        if (agent === "E") {
          preps[4] = E.prepare(roleContext("E",state,ctx,opts));
          const review = preps[4].data.reviews[key];
          if (review && (Object.keys(preps[4].data.reviews).length!==1 || !sameReview(review,ctx.a.snapshots[key])))
            return {...req,status:"error",payload:null};
          payload.verdict = review?.verdict;
          payload.target = review?.target;
        }
        return {...req,payload};
      }
      const run = await Workflow.run({profile,key,revision:profile.revision,dispatch,guard,
        startIndex,demo:!full, now:opts.now, signal:opts.signal, timeoutMs:opts.timeoutMs, insurance:applied});
      guard("C");
      for (const module of run.trace) trace.push({phase:"計算",module,key,agent:agents.find(a=>a.module===module).id});
      schools.push({key,name:catalogue.school_name_zh,ok:run.ok,reason:run.reason,agent:run.agent,trace:run.trace,reused});
      if (!run.ok) continue;
      job.cache[key] = clone({a:preps[0],b:preps[1],c:ctx.c,originB:reused.B || profile.revision,originC:reused.C || profile.revision});
      const published = ctx.a.snapshots[key], review = preps[4].data.reviews[key];
      const profileRef = {plan_id:profile.plan_id,revision:profile.revision,snapshot_id:ctx.c.plans[key].snapshot_id};
      reports[key] = Report.composeReport({profileRef,snapshot:published.snapshot,agentResults:published,review});
      ctx.review = {[key]:reports[key].released ? review : null};
      preps[2] = cost();
      if (!validCost(preps[2].data,key,profile,published)) {
        Object.assign(schools.at(-1),{ok:false,agent:"C",reason:"invalid_response"});
        delete reports[key];
        delete job.cache[key];
        continue;
      }
      const entry = preps[2].data.plans[key];
      if (!reports[key].released && review.verdict === "PASS" && entry.release_note === "E 審查不是 PASS。") {
        const reason = reports[key].actions[0].text;
        preps[2].template = preps[2].template.replaceAll(entry.release_note,()=>reason);
        if (entry.c_result?.note === entry.release_note) entry.c_result.note = reason;
        const receipt = preps[2].data.envelope?.payload.schools[0];
        if (receipt?.note === entry.release_note) receipt.note = reason;
        entry.release_note = reason;
      }
      const report = reports[key];
      report.budget = Report.budgetCheck(report,cap,entry.sim);
      if (Number.isFinite(report.known_subtotal_twd) && report.known_subtotal_twd===published.plan.knownSubtotal) {
        report.fx_boundary = Decision.fxBoundary(published,cap);
        report.simulation = Decision.simulate(published,state.whatIf===undefined ? {} : state.whatIf,checked.values.livingMonths,cap);
      }
      trace.push({phase:"E 審核後放行",module:"C",key,agent:Cost.id});
      completed.push(preps);
    }
    if (!completed.length) {
      const out = failure("no_results","所選學程暫時無法提供試算，請核對學程與資料或稍後重試。");
      out.failure.schools = schools;
      return out;
    }
    const preps = agents.map((_,i)=>combine(completed.map(parts=>parts[i])));
    return {preps,trace,schools,reports,priorities:Decision.prioritize(reports,preps[0].data.snapshots,cap)};
  }

  function finish(result, batch) {
    result.schools = batch.schools;
    result.reports = batch.reports;
    result.priorities = batch.priorities;
    for (const [key,report] of Object.entries(batch.reports)) {
      const school = batch.schools.find(s=>s.key===key);
      if (report.budget?.messages.length) result.reply += "\n"+school.name+"預算演練："+report.budget.messages.join("");
      const lines = Decision.describe(report);
      if (lines.length) result.reply += "\n"+school.name+"試算\n"+lines.join("\n");
    }
    for (const action of batch.priorities) {
      const school = batch.schools.find(s=>s.key===action.key);
      result.pending.push({module:"A",id:action.key+"-"+action.kind,label:action.text});
      result.reply += "\n" + school.name + "下一步：" + action.text;
    }
    for (const school of batch.schools.filter(s => !s.ok)) {
      result.ok = false;
      const step = {B:"學程",C:"成本",D:"付款",E:"審查"}[school.agent] || "資料";
      result.reply += "\n" + (school.name || "未收錄的學程") + "的" + step + "未完成，暫時無法提供試算，請核對資料或稍後重試。";
    }
    return result;
  }
  // The existing browser cards serialize their data. Expose only student-safe fields,
  // keeping the internal calculation and the full review binding off the page.
  function studentPreview(result) {
    if (result.blocked || result.limited) return result;
    const [a,b,c,d,e] = result.agents;
    const inconsistent = () => failure("inconsistent_preview","學校、費用或審查版本不一致，請重新試算。").failure;
    const snapshots = {}, plans = {}, reviews = {};
    const keys = Object.keys(a.data.snapshots);
    if ([c.data.plans,d.data.payments,e.data.reviews].some(rows =>
      !rows || Object.keys(rows).length!==keys.length || keys.some(key=>!Object.hasOwn(rows,key)))) {
      return inconsistent();
    }
    for (const item of result.review) {
      const key = item.key, published = a.data.snapshots[key], entry = c.data.plans[key];
      const snapshot = published?.snapshot;
      if (!snapshot || b.data.programmes[key]?.program_id!==snapshot.program_id ||
          !sameCost(entry,published) || !validPayments(d.data,key,snapshot.school_id) ||
          !sameReview(e.data.reviews[key],published)) return inconsistent();
      const report = Report.composeReport({profileRef:entry.scenario,snapshot,agentResults:published,review:e.data.reviews[key]});
      if (report.released!==item.released) return inconsistent();
      snapshots[key] = {snapshot_id:report.snapshot_id,program_id:report.program_id,intake:report.intake};
      plans[key] = report;
      reviews[key] = {verdict:item.verdict,released:report.released,formal_demo:report.formal_demo};
    }
    a.data = {selected:a.data.selected,snapshots};
    c.data = {plans};
    e.data = {reviews,formal_demo:e.data.formal_demo};
    return result;
  }
  function awardFlags(state, key) {
    const catalogue = B.list().find(p => p.key === key);
    const awards = {};
    for (const item of catalogue?.scholarships || []) {
      if (state.awards?.[key]?.[item.id] === true) awards[item.id] = true;
    }
    return awards;
  }
  return {prepare,finish,awardFlags,studentPreview};
});
