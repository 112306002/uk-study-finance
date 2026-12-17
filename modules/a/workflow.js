/** One school per run. A owns the local context, workers receive only their projection. */
(function(root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./handoff"), require("./profile"), require("./consent"));
  else root.AWorkflow = factory(root.AHandoff, root.AProfile, root.AConsent);
})(globalThis, function(Handoff, Profile, Consent) {
  "use strict";
  const order = ["B","C","D","E"];
  // Same default as agents/model.js. A late worker cannot publish a result.
  async function send(dispatch, agent, req, {signal, timeoutMs = 180000}) {
    let timer, stop;
    const deadline = new Promise((_, reject) => {
      stop = () => reject({stopped:"aborted"});
      signal?.addEventListener("abort",stop,{once:true});
      timer = setTimeout(() => reject({stopped:"timeout"}),timeoutMs);
    });
    try {
      return await Promise.race([deadline, dispatch(agent, structuredClone(req))]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort",stop);
    }
  }
  async function run(opts) {
    const {profile, revision, key, dispatch} = opts;
    const results = {}, trace = [];
    const fail = (reason, agent) => ({ok:false, reason, agent, trace});
    if (!opts.demo && !Profile.validateProfile(profile, {mode:"full-profile"}).ok) return fail("profile_invalid","A");
    if (!profile || typeof profile.plan_id !== "string" || !profile.plan_id.trim() ||
        !Number.isSafeInteger(revision) || revision < 1 || revision !== profile.revision) return fail("identity_invalid","A");
    function check(agent) {
      if (opts.guard) opts.guard(agent);
      const now = typeof opts.now === "function" ? opts.now() : opts.now ?? Date.now();
      return Consent.canDispatch(profile, agent, now).ok;
    }
    let repairs = 0;
    let insurance = opts.insurance, supplement = false;
    for (let i=opts.startIndex || 0; i<order.length; i++) {
      const agent = order[i];
      if (!check(agent)) return fail("permission_denied",agent);
      const req = {agent, plan_id:profile.plan_id, revision, status:"ok", generated_at:new Date().toISOString(),
        request_id:JSON.stringify([profile.plan_id,revision,key,agent,trace.length]),
        payload:{key,profile:Profile.projectProfile(profile,agent)}, sources:[], assumptions:[], ai_generated:false};
      if (agent === "C" && insurance) req.payload.requiredInsurance = insurance;
      let res;
      for (let attempt=0; attempt<3; attempt++) {
        if (!check(agent)) return fail("permission_denied",agent);
        if (opts.signal?.aborted) return fail("aborted",agent);
        trace.push(agent);
        try {
          res = await send(dispatch, agent, req, opts);
        } catch (error) {
          if (error?.runStopped) throw error;
          if (["aborted","timeout"].includes(error?.stopped)) return fail(error.stopped,agent);
          if (error?.retryable === true && attempt < 2) continue;
          return fail("worker_failed",agent);
        }
        if (!check(agent)) return fail("permission_denied",agent);
        if (!Handoff.validateEnvelope(res,req).ok || res.request_id !== req.request_id) return fail("invalid_response",agent);
        if (res.status !== "error" || res.payload?.retryable !== true) break;
      }
      if (res.status !== "ok") return fail(res.status,agent);
      results[agent] = res.payload;
      if (agent === "E" && !["PASS","退修","轉真人"].includes(res.payload.verdict)) return fail("invalid_review",agent);
      if (agent === "D" && res.payload.requiredInsurance) {
        const {flag, amount, source} = res.payload.requiredInsurance;
        if (!["extra","none"].includes(flag) || typeof source !== "string" || !source.trim() ||
            (flag === "extra" ? !Number.isFinite(amount) || amount <= 0 : amount !== 0)) return fail("invalid_insurance",agent);
        if (flag !== insurance?.flag || amount !== insurance?.amount || source !== insurance?.source) {
          insurance = {flag,amount,source};
          supplement = true;
          i = 0;
        }
      } else if (agent === "C" && supplement) {
        supplement = false;
        i = 2;
      }
      if (agent === "E" && res.payload.verdict === "退修" && res.payload.target) {
        const start = order.indexOf(res.payload.target);
        if (start < 0 || start >= 3 || ++repairs > 2) return fail("human_review",agent);
        i = start - 1;
      }
    }
    return {ok:true, results, trace};
  }
  return {run};
});
