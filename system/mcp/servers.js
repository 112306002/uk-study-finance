"use strict";
/**
 * 四個 MCP Server（Model Context Protocol，官方 SDK @modelcontextprotocol/sdk）。
 * 每個 Agent 的計算工具都放在自己的 MCP Server 上，Agent 只能透過 MCP Client 呼叫：
 *
 *   fin-calc         C 的資金計算（8 個工具＋貸款條件表資源），照 agent_c/fin_calc_mcp.py 的介面；B 只能用 fx_rate
 *   programme-data   B 的課程資料：查詢符合條件的課程、檢查來源與更新日期
 *   payment-compare  D 的付款比較：學費匯款、分批換匯、刷卡與學生卡額度、保險對照
 *   compliance-rules E 的合規規則庫 R-01～R-13
 *
 * 工具都是程式計算、唯讀、同樣輸入得到同樣輸出；計算本身沿用原本的模組，這裡只負責用 MCP 對外提供。
 * 同一個 Node 程式裡用 SDK 的 InMemoryTransport 連線（不開網路埠），協定訊息與正式部署相同。
 * 工具出錯時回 isError，Client 端會丟出錯誤，交由各 Agent 原本的失敗處理（失效一律不放行）。
 */
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const z = require("zod");

const VERSION = "1.0.0";
const ARGS = z.object({}).passthrough(); // 參數欄位照原本工具的 snake_case，不在這裡重寫一份規格
const READ_ONLY = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };

function ok(out) {
  // structuredContent 必須是物件：統一包成 { result }
  return { content: [{ type: "text", text: JSON.stringify(out === undefined ? null : out) }], structuredContent: { result: out === undefined ? null : out } };
}
function tool(server, name, description, fn) {
  server.registerTool(name, { description: description, inputSchema: ARGS, annotations: READ_ONLY }, async function (args) {
    return ok(await fn(args || {}));
  });
}

/** C 的資金計算。caller 決定能看到哪些工具（權限照 HW3 圖 7：B 只能用 fx_rate，C 可以用全部）。 */
function finCalc(caller) {
  const CTools = require("../../modules/c/tools.js");
  const server = new McpServer({ name: "fin-calc", version: VERSION });
  (CTools.SCOPES[caller] || []).forEach(function (name) {
    tool(server, name, CTools.TOOLS[name].description, function (args) {
      return CTools.callTool(caller, name, args);
    });
  });
  if (caller === "C")
    server.registerResource(
      "moe-loan-terms",
      "fin://moe-loan-terms",
      { description: "教育部留學貸款與示意信貸的條件表", mimeType: "application/json" },
      async function (uri) {
        return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(CTools.readResource("fin://moe-loan-terms")) }] };
      }
    );
  return server;
}

/** B 的課程資料。回傳課程代號，不回整筆資料：B 用代號對回自己手上的資料。 */
function programmeData() {
  const Engine = require("../b/engine.js");
  const server = new McpServer({ name: "programme-data", version: VERSION });
  tool(server, "query_programs", "依學生畫像（領域、入學時間、國家）查詢課程，回傳符合的課程代號。", function (args) {
    return Engine.queryPrograms(args.projection || {}, args.data || Engine.loadData()).map(function (p) {
      return p.program_id;
    });
  });
  tool(server, "check_sources", "檢查候選課程的每個費用與門檻是否附來源與更新日期，回傳有問題的項目。", function (args) {
    return Engine.checkSources(args.candidates || [], args.today);
  });
  return server;
}

/** D 的付款比較：四類工具（匯款、換匯情境、支付工具、保險對照），費率來自 modules/d。 */
function paymentCompare() {
  const Tools = require("../d/tools.js");
  const server = new McpServer({ name: "payment-compare", version: VERSION });
  tool(server, "remittance_calc", "學費怎麼匯：學校收款方式與各管道手續費，沒有報價就不排名。", function (a) {
    return Tools.remittance(a.school_ref, a.tuition_gbp, a.fx_rate);
  });
  tool(server, "fx_plan", "一次換匯與分三批換匯在匯率 ±10% 的情境演練，不預測匯率。", function (a) {
    return Tools.fxPlan(a.need_gbp, a.fx_rate);
  });
  tool(server, "card_compare", "月生活費刷卡的年手續費比較，與全職學生信用卡額度檢查（R-05）。", function (a) {
    return Tools.cards(a.monthly_gbp, a.months, a.fx_rate, a.status);
  });
  tool(server, "insurance_lines", "留學保險項目對照（不排序、不推薦保單）。", function () {
    return Tools.insurance();
  });
  return server;
}

/** E 的合規規則庫：規則比對由程式做（R-01～R-13），模型只輔助判讀灰色地帶，不在這裡。 */
function complianceRules() {
  const server = new McpServer({ name: "compliance-rules", version: VERSION });
  tool(server, "check_rules", "依 R-01～R-13 比對 B、C、D 的結果與說明文字，回傳 issues、required_disclosures、consent_check。", function (input) {
    return require("../e/agent.js").checkRules(input);
  });
  return server;
}

const SERVERS = {
  "fin-calc": finCalc,
  "programme-data": programmeData,
  "payment-compare": paymentCompare,
  "compliance-rules": complianceRules,
};

module.exports = { SERVERS, VERSION };
