# 多智能代理協作框架與智能代理協定（2026-12-21）

本文回答 final project 的要求：「說明 Multi-Agent System 採用的多智能代理協作框架與智能代理協定（protocols）為何、以及如何應用；協定至少要有 MCP 和 A2A」。

一句話：**LangGraph.js 編排小柴（A）的協作流程；A 透過 A2A 把工作交給 B、C、D、E；各 Agent 透過 MCP 使用自己的工具；每一層出錯都 fail closed，不放行。**

| 層 | 採用 | 套件 | 程式位置 |
|---|---|---|---|
| 協作框架 | LangGraph（StateGraph） | `@langchain/langgraph` | `system/a/pipeline.js` |
| Agent 之間 | A2A（Agent2Agent，v1.0，JSON-RPC＋串流） | `@a2a-js/sdk` | `system/a2a/` |
| Agent 與工具之間 | MCP（Model Context Protocol） | `@modelcontextprotocol/sdk` | `system/mcp/` |

```
學生 ─▶ A 小柴（LangGraph StateGraph）
          │  A2A（Agent Card ＋ message/stream ＋ Task 狀態）
          ├──▶ B 貓頭鷹 ──MCP──▶ programme-data、fin-calc（只能用 fx_rate）
          ├──▶ C 松鼠   ──MCP──▶ fin-calc（8 個計算工具＋資源 fin://moe-loan-terms）
          ├──▶ D 信鴿   ──MCP──▶ payment-compare
          └──▶ E 烏龜   ──MCP──▶ compliance-rules
```

## 1. 協作框架：LangGraph

小柴的派工、彙整與退件重算是一張 LangGraph 的 `StateGraph`（`system/a/pipeline.js` 的 `graph`）。外層流程由圖決定，不交給模型臨場決定（原稿原則 4）；模型只在各 Agent 內部寫說明。

```
START → select_schools（B）→ costing（C、D 同時跑）→ collect（等 B 的 AI 理由）→ aggregate（彙整＋總結）→ review（E）
review 之後的條件邊：
  PASS、CONSENT_REQUIRED        → present
  REVISE                        → revise（中度意見交回 C、D 重寫，最多 2 次）→ aggregate
  BLOCK 而且只是 AI 寫的字有問題 → fix_text（C、D 改用固定寫法）→ aggregate
  其他 BLOCK                    → present（不呈現，轉真人）
present → END
```

- 圖的狀態（state）帶著同一份 `plan`，每個節點更新它；`plan.state`、`trace` 的字樣和改版前相同，畫面與存檔格式不變。
- 迴圈有上限：REVISE 第 3 次 E 就判 BLOCK，固定寫法只換一次；另設 `recursionLimit` 50 當保險。
- 改條件重算（`revision.js`）、接回存檔（`saved.js`）都是用同一張圖跑，只是指定要重跑哪些 Agent。

## 2. A2A：A 和 B、C、D、E 之間

B、C、D、E 各自是一個 A2A Server，有自己的 **Agent Card**（`system/a2a/cards.js`）寫明名稱、技能、介面（JSON-RPC）與能力（streaming）。A 用 A2A Client 讀卡片、送 `message/stream`，每次派工是一個 A2A **Task**：

| Agent | 技能（skill） | 誰叫、什麼時候 |
|---|---|---|
| B | `find_programmes`、`write_reasons` | 選校；結果頁背景補寫推薦理由 |
| C | `fund_gap`、`explain` | 算資金缺口與貸款；背景補寫說明 |
| D | `payment_compare`、`explain` | 比付款方式；背景補寫說明 |
| E | `review` | 每次呈現前審查；小柴回答追問、組資金方案時也審 |

**怎麼用到 A2A 的串流與 Task 狀態**

- Task 狀態：`SUBMITTED → WORKING → COMPLETED`，失敗是 `FAILED`（附錯誤訊息）。
- C、D 數字算完、還在寫說明時，先送一個 `WORKING` 狀態（`stage: numbers_ready`，附數字）。A 收到就開始寫總結，不用等說明，學生少等一半時間（原本的「松鼠和信鴿同時寫」）。
- B 先送一份 `envelope` artifact（分層和金額），A 就先叫 C、D；AI 理由寫完再送一份 `reasons` artifact，A 在審查前補上。
- 結果都是 `application/json` 的 data part，整份序列化，和走網路相同。

**傳輸**

- 網站本身：四個 Agent 和小柴在同一個 Node 行程裡，A2A Client 用本機 fetch 直接交給各 Agent 的 JSON-RPC 處理器（訊息格式和網路上完全一樣，只是不經過 TCP）。
- 本機伺服器另外開了 HTTP 端點，外部的 A2A Client 可以直接連：
  - `GET  http://127.0.0.1:8090/api/a2a`：四張 Agent Card
  - `GET  http://127.0.0.1:8090/api/a2a/{b,c,d,e}/.well-known/agent-card.json`
  - `POST http://127.0.0.1:8090/api/a2a/{b,c,d,e}/`：JSON-RPC（`SendMessage`、`SendStreamingMessage`、`GetTask`…）
  - 和其他 API 一樣只收本機請求。外部呼叫沒有 AI 寫手，只做規則與工具計算，不花 AI 額度。
  - Vercel 雲端版沒有開這些端點，網站內部照樣走 A2A。

**不能序列化的東西**：AI 寫手（含用量計算）、含學生上傳錄取信的資料集不放進 A2A 訊息。A 先登記到 `system/a2a/runtime.js`，訊息 metadata 只帶一次性 token，Task 結束就收回；從 HTTP 進來的外部呼叫不認 token。

## 3. MCP：各 Agent 和自己的工具之間

每個 Agent 的工具由自己的 MCP Server 提供（`system/mcp/servers.js`），Agent 用 MCP Client 以自己的身分連線（`system/mcp/client.js`），只看得到、只能呼叫自己有權限的工具：

| MCP Server | 誰用 | 工具／資源 |
|---|---|---|
| `fin-calc` | C（全部）、B（只有 `fx_rate`） | `fx_rate`、`cost_calc`、`gap_calc`、`loan_match`、`amortize`、`dsr`、`scenario_sim`、`fx_settlement`；資源 `fin://moe-loan-terms` |
| `programme-data` | B | `query_programs`、`check_sources` |
| `payment-compare` | D | `remittance_calc`、`fx_plan`、`card_compare`、`insurance_lines` |
| `compliance-rules` | E | `check_rules`（規則 R-01～R-13） |

- 工具全部標成唯讀（`readOnlyHint`），回傳放在 `structuredContent`。
- 數字一律由 MCP 工具計算，模型只寫說明（原稿原則 1）。
- C 的固定 7 步流程（`modules/c/pipeline.js`）改成產生器：每一步要用工具時交出呼叫，網站在瀏覽器裡同步執行，伺服器上則經 MCP 非同步執行，兩邊是同一份流程、同樣的數字。
- MCP Client 和 Server 用 MCP SDK 的 in-memory transport 連在同一個行程裡；協定訊息（`initialize`、`tools/list`、`tools/call`）和走 stdio 或 HTTP 時相同。

## 4. 失效一律不放行（fail closed）

| 出錯的地方 | 結果 |
|---|---|
| E 的 MCP 規則 Server 出錯 | E 回 BLOCK（E-00「合規審查本身失敗」），不呈現 |
| A2A 叫不到 E、Task 失敗或回傳不完整 | A 直接當審查失敗：BLOCK（E-00），需要人工複審 |
| B、C、D 的 MCP 工具出錯或 A2A Task 失敗 | 自動重試 2 次；還是不行，這一塊標「暫時無法提供」，其他部分照常送審，不拿上一版的數字混進來 |
| B 的 AI 理由沒補回來 | 留固定句型（和 AI 寫理由失敗相同） |

## 5. 驗證

- `tests/protocols.js`（列在 `npm test`）：
  - 流程圖有哪些節點。
  - 四張 Agent Card。
  - 一次完整規劃確實由 A2A Task 完成、工具經過四個 MCP Server。
  - A2A 或 MCP 失效時 BLOCK 或標暫時無法提供。
  - AI 寫手只給內部呼叫。
- 改版前後比對：10 個測試畫像（含拒絕授權、缺欄位、改條件重算）在改版前後的報告、各 Agent 結果、審查結果、對話與流程紀錄逐字相同（時間戳記與編號除外）。
- 其他驗證：
  - 全部既有測試照常通過。
  - 瀏覽器實測對話、貸款問題、補百分制平均、行事曆、列印一頁都和改版前相同。
  - 接真的模型跑一次，B、C、D 的說明與小柴的總結都經 A2A 由模型寫成，E 審查 PASS。
