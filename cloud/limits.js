"use strict";
// 全部執行個體共用一個計數器。先取得名額才可向模型發出一次請求。
async function reserve(limit, store) {
  if (!Number.isSafeInteger(limit) || limit < 1) return false;
  const { get, put, BlobPreconditionFailedError } = store || (await import("@vercel/blob"));
  const key = "demo-usage-v1.json";
  for (let tries = 0; tries < 8; tries++) {
    const r = await get(key, { access: "private", useCache: false });
    if (r && (r.statusCode !== 200 || !r.blob.etag)) return false;
    const n = r ? (await new Response(r.stream).json()).count : 0;
    if (!Number.isSafeInteger(n) || n < 0 || n >= limit) return false;
    try {
      await put(key, JSON.stringify({ count: n + 1 }), {
        access: "private",
        addRandomSuffix: false,
        ...(r ? { allowOverwrite: true, ifMatch: r.blob.etag } : { allowOverwrite: false }),
      });
      return true;
    } catch (e) {
      if (r && !(e instanceof BlobPreconditionFailedError)) throw e;
      if (!r && tries > 0) throw e;
    }
  }
  return false;
}
async function remaining() {
  const limit = Number(process.env.AI_LIMIT);
  if (!Number.isSafeInteger(limit) || limit < 1 || !process.env.BLOB_READ_WRITE_TOKEN) return 0;
  try {
    const { get } = await import("@vercel/blob");
    const r = await get("demo-usage-v1.json", { access: "private", useCache: false });
    if (!r) return limit;
    if (r.statusCode !== 200 || !r.blob.etag) return 0;
    const { count } = await new Response(r.stream).json();
    return Number.isSafeInteger(count) && count >= 0 ? Math.max(0, limit - count) : 0;
  } catch {
    return 0;
  }
}
module.exports = { reserve, remaining };
