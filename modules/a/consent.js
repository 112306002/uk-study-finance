/** Local Demo consent checks. Not authentication or a legal consent record. */
(function(root,factory){
  if(typeof module === "object" && module.exports)module.exports=factory();
  else root.AConsent=factory();
})(typeof globalThis !== "undefined" ? globalThis : this,function(){
  "use strict";
  function time(value){
    if(typeof value === "number")return isFinite(value) ? value : NaN;
    if(value instanceof Date)return value.getTime();
    if(typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T.*(?:Z|[+-]\d{2}:\d{2}))?$/.test(value))return NaN;
    var parts=value.slice(0,10).split("-").map(Number);
    var calendar=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]));
    if(calendar.getUTCFullYear() !== parts[0] || calendar.getUTCMonth()+1 !== parts[1] || calendar.getUTCDate() !== parts[2])return NaN;
    return Date.parse(value);
  }
  function canDispatch(profile,agent,now){
    if(["B","C","D","E"].indexOf(agent) < 0)return {ok:false,reason:"unknown_agent"};
    var consent=profile && profile.consent;
    if(!consent || !Number.isSafeInteger(consent.consent_level) || consent.consent_level < 1 || consent.consent_level > 3)return {ok:false,reason:"consent_required"};
    var expires=time(consent.consent_expires_at),current=time(now);
    if(!isFinite(expires) || !isFinite(current) || current >= expires)return {ok:false,reason:"consent_expired_or_invalid"};
    if(agent !== "B" && consent.consent_level < 2)return {ok:false,reason:"financial_consent_required"};
    return {ok:true,reason:null};
  }
  function createSession(state){
    return {state:JSON.parse(JSON.stringify(state || {})),result:null,generation:0,revoked:false};
  }
  function revokeSession(session){
    if(!session || typeof session !== "object")return;
    var seen=new WeakSet();
    function clear(value){
      if(!value || typeof value !== "object" || seen.has(value))return;
      seen.add(value);Object.keys(value).forEach(function(key){clear(value[key]);delete value[key];});
      if(Array.isArray(value))value.length=0;
    }
    ["state","profile","result","results","preps","context","history","snapshots"].forEach(function(key){clear(session[key]);if(Object.prototype.hasOwnProperty.call(session,key))session[key]=null;});
    session.revoked=true;session.generation=(session.generation || 0)+1;
  }
  return {canDispatch:canDispatch,createSession:createSession,revokeSession:revokeSession};
});
