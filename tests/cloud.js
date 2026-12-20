"use strict";
const assert = require("node:assert/strict");
const { reserve } = require("../cloud/limits");
const { seal, open, refreshIfNeeded } = require("../cloud/state");
process.env.PLAN_KEY = require("node:crypto").randomBytes(32).toString("hex");
async function test() {
  let count = 0;
  class Conflict extends Error {}
  const store = {
    BlobPreconditionFailedError: Conflict,
    async get() {
      return count ? { statusCode: 200, blob: { etag: String(count) }, stream: JSON.stringify({ count }) } : null;
    },
    async put(key, data, opts) {
      if (count && opts.ifMatch !== String(count)) throw new Conflict();
      count = JSON.parse(data).count;
    },
  };
  const results = await Promise.all(Array.from({ length: 20 }, () => reserve(3, store)));
  assert.equal(results.filter(Boolean).length, 3);
  assert.equal(count, 3);
  assert.equal(await reserve(0, store), false);
  console.log("PASS 雲端共用上限與並行請求");
  const entry = { plan: { plan_id: "test", proposals: { a: 1, b: 2 } } };
  entry.crews = new Map([["1|exeter||", { steps: [1, 2] }]]);
  const record = seal(entry, "owner");
  assert.deepEqual(open(record.value, "owner", "test").plan, entry.plan);
  const restored = open(record.value, "owner", "test");
  restored.plan.state = "PRESENT";
  await refreshIfNeeded(restored, {});
  assert.deepEqual(restored.crews, entry.crews);
  assert.equal(restored.crews.has("2|exeter||"), false);
  console.log("PASS 重開沿用相同方案，條件版本改變不沿用");
  assert.throws(() => open(record.value, "other", "test"));
  assert.throws(() => open(record.value, "owner", "other"));
  console.log("PASS 跨瀏覽器和計畫隔離、兩份待確認文件");
}
test();
