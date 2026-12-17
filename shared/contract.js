/**
 * A v0.3 候選契約的結構檢查。
 * 組員尚未在協調頁確認；程式先按這一版，並在畫面上標明。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Contract = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var FLAGS = ["已含", "另計", "待確認", "無此費用"];
  var TO_ENGINE = { 已含: "included", 另計: "extra", 待確認: "pending", 無此費用: "none" };
  var FROM_ENGINE = { included: "已含", extra: "另計", pending: "待確認", none: "無此費用" };
  var REQUIRED = [
    "fee_id",
    "item_version",
    "school_id",
    "program_id",
    "intake",
    "coverage_start",
    "coverage_end",
    "fee_type",
    "currency",
    "amount",
    "status",
    "inclusion_flag",
    "included_in_fee_id",
    "source_ref",
  ];

  function has(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function hasEvidence(fee) {
    var src = fee.source_ref || {};
    // 學生自報（self_reported）要有說明文字才算有來源；畫面與 E 會另外標「非本站查證」。
    var selfReported = !!(src.self_reported && typeof src.label === "string" && src.label.trim());
    return !!(src.url || src.assumption || fee.assumption || fee.zero_evidence || selfReported);
  }

  function validateFeeSnapshot(fee) {
    if (!fee || typeof fee !== "object") return "不是費用快照";
    for (var i = 0; i < REQUIRED.length; i++) {
      if (!has(fee, REQUIRED[i])) return "缺必填欄 " + REQUIRED[i] + "，拒收，不把缺欄當成 null。";
    }
    if (["fee_id","school_id","program_id","intake"].some(function(k){return !nonempty(fee[k]);})) return "費用身分無效";
    if (fee.amount !== null && (typeof fee.amount !== "number" || !isFinite(fee.amount))) return "金額必須是有限數值或 null";
    if (Object.prototype.hasOwnProperty.call(Object.prototype, fee.fee_id)) return "fee_id 為保留識別，拒收";
    if (!Number.isSafeInteger(fee.item_version) || fee.item_version < 1) {
      return "item_version 無效";
    }
    if (FLAGS.indexOf(fee.inclusion_flag) < 0) return "inclusion_flag 無效";
    if (!fee.source_ref || typeof fee.source_ref !== "object") return "source_ref 無效";
    if (fee.inclusion_flag === "待確認") {
      if (fee.amount !== null) return "待確認的 amount 必須是 null";
      if (fee.status !== "待查") return "待確認必須是待查";
    }
    if (fee.inclusion_flag === "另計") {
      if (typeof fee.amount !== "number" || fee.amount < 0) return "另計須為非負金額";
      if (fee.status !== "已查明") return "另計須已查明";
      if (!hasEvidence(fee)) return "另計缺來源或假設標記";
    }
    if (fee.inclusion_flag === "無此費用") {
      if (fee.amount !== 0) return "無此費用的 amount 必須是 0";
      if (!fee.zero_evidence) return "無此費用缺零費證據，不能填 0";
      if (fee.status !== "已查明") return "無此費用須已查明";
    }
    if (fee.inclusion_flag === "已含") {
      if (typeof fee.amount !== "number" || fee.amount < 0) return "已含須為非負金額";
      if (!fee.included_in_fee_id) return "已含缺 included_in_fee_id";
      if (fee.included_in_fee_id === fee.fee_id) return "已含不可自指";
      if (!hasEvidence(fee)) return "已含缺包含證據";
      if (fee.status !== "已查明") return "已含須已查明";
    }
    return null;
  }

  // Sort object keys recursively: JSON property order is not a version change.
  function canonical(value) {
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    if (value && typeof value === "object") return "{" + Object.keys(value).sort().filter(function(k){return value[k] !== undefined;}).map(function(k){return JSON.stringify(k) + ":" + canonical(value[k]);}).join(",") + "}";
    return JSON.stringify(value);
  }

  function contentKey(fee) { return canonical(fee); }

  function inclusionGraphError(fees) {
    var byId = {};
    fees.forEach(function (fee) {
      byId[fee.fee_id] = fee;
    });
    var ids = Object.keys(byId);
    for (var i = 0; i < ids.length; i++) {
      var fee = byId[ids[i]];
      if (fee.inclusion_flag !== "已含") continue;
      var seen = {};
      var cursor = fee;
      while (cursor && cursor.inclusion_flag === "已含") {
        if (seen[cursor.fee_id]) return "包含關係循環（" + cursor.fee_id + "）";
        seen[cursor.fee_id] = true;
        var target = byId[cursor.included_in_fee_id];
        if (!target) return "包含目標不在同一快照（" + cursor.included_in_fee_id + "）";
        if (target.inclusion_flag !== "另計" && target.inclusion_flag !== "已含") {
          return "包含目標必須是有效的另計項（" + target.fee_id + "）";
        }
        cursor = target;
      }
    }
    return null;
  }

  function record(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function nonempty(value) { return typeof value === "string" && !!value.trim(); }

  // Checks identity and structure only; status=error is valid transport, not permission to publish.
  function validateEnvelope(envelope, expected) {
    var errors = [];
    if (!record(envelope) || !record(expected)) return {ok:false, errors:["缺交接資料或預期身分"]};
    ["plan_id", "revision", "agent"].forEach(function (key) {
      if (!has(expected,key) || !has(envelope,key) || envelope[key] !== expected[key]) errors.push(key + " 不符");
    });
    if (!nonempty(envelope.plan_id)) errors.push("plan_id 無效");
    if (!Number.isSafeInteger(envelope.revision) || envelope.revision < 1) errors.push("revision 無效");
    if (["B","C","D","E"].indexOf(envelope.agent) < 0) errors.push("agent 無效");
    if (["ok","insufficient","error"].indexOf(envelope.status) < 0) errors.push("status 無效");
    if (!nonempty(envelope.generated_at) || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(envelope.generated_at) || !isFinite(Date.parse(envelope.generated_at))) errors.push("generated_at 無效");
    if (!has(envelope,"payload") || (envelope.status === "ok" ? !record(envelope.payload) : envelope.payload !== null && !record(envelope.payload))) errors.push("payload 無效");
    if (!Array.isArray(envelope.assumptions)) errors.push("assumptions 無效");
    if (!Array.isArray(envelope.sources)) errors.push("sources 無效");
    if (typeof envelope.ai_generated !== "boolean") errors.push("ai_generated 無效");
    ["school_id","program_id","intake"].forEach(function(key){
      if (has(expected,key) && (!record(envelope.payload) || envelope.payload[key] !== expected[key])) errors.push(key + " 不符");
    });
    if (has(expected,"required_fee_ids")) {
      var items = envelope.payload && envelope.payload.items;
      if (!Array.isArray(expected.required_fee_ids) || !Array.isArray(items) || expected.required_fee_ids.some(function(id){return !items.some(function(item){return item && item.fee_id === id;});})) errors.push("缺必要費用識別");
    }
    return {ok: errors.length === 0, errors: errors};
  }

  return {
    validateEnvelope: validateEnvelope,
    FLAGS: FLAGS,
    REQUIRED: REQUIRED,
    toEngineInclusion: function (flag) {
      return TO_ENGINE[flag] || "pending";
    },
    fromEngineInclusion: function (flag) {
      return FROM_ENGINE[flag] || "待確認";
    },
    clone: clone,
    validateFeeSnapshot: validateFeeSnapshot,
    contentKey: contentKey,
    inclusionGraphError: inclusionGraphError,
  };
});
