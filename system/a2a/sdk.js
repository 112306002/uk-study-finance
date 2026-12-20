"use strict";
/**
 * A2A SDK 用 import() 載入 ESM 版本：它的 CommonJS 版本會 require() 只有 ESM 的 jose，
 * 部分 Node 執行環境（含 Vercel）會在啟動時就失敗。第一次用到 A2A 時才載入，之後共用同一份。
 */
let loading = null;

function load() {
  if (!loading) {
    loading = Promise.all([import("@a2a-js/sdk"), import("@a2a-js/sdk/server"), import("@a2a-js/sdk/client")]).then(
      function (m) {
        return { core: m[0], server: m[1], client: m[2] };
      }
    );
    loading.catch(function () {
      loading = null; // 載入失敗下次重試；這次的呼叫照各自的失敗處理（E 不放行，B、C、D 重試）
    });
  }
  return loading;
}

module.exports = { load: load };
