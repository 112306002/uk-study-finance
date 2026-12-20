"use strict";
/**
 * 主機服務登記處：AI 寫手（含用量計算）、含學生上傳錄取信的資料集這些東西不能序列化進 A2A 訊息，
 * A 先登記、拿到一次性的 token 放在訊息 metadata；同一行程裡的 Agent 憑 token 取用，Task 結束就收回。
 */
const crypto = require("crypto");

const held = new Map();

function hold(services) {
  const token = crypto.randomUUID();
  held.set(token, services || {});
  return token;
}

function lookup(token) {
  return (token && held.get(token)) || {};
}

function release(token) {
  held.delete(token);
}

function size() {
  return held.size;
}

module.exports = { hold: hold, lookup: lookup, release: release, size: size };
