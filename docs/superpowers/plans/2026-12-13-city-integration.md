# A12–A14　雙城本機整合
使用者決定沿用畫面，等 Claude 補設計。Codex 自行處理資料接線與驗收，分支 codex/andy-integration-decisions，基準 c317c4e。不推送、合併、部署或代 E 放行。

- [x] A12　tests/a-city.js 用單校錯誤驗證 C 金額與版本、D 付款學校與用途、E 審查所屬快照。一次測一種錯誤，先失敗，再調整 modules/a/local.js。失敗學校不能進彙整，另一校仍可用。
- [x] A13 資料接線　同檔檢查 AI 助理既有原始輸出有無洩露未核總額，逐步將 agents/coordinator.js 與 agents/ui.js 的資料呼叫接上學生可讀資料。僅改呼叫，不改模板、樣式、控制項。提供授權後使用引導資料、預算、試算條件的程式入口，驗證授權降級、換校與清除。新畫面依 docs/open-questions.md 暫停。
- [x] A14　將測試接入 tests/acceptance.js。用實際引導資料驗收兩校切換、補件、重算、防止舊資料混入。各次紅綠只跑 node tests/a-city.js。獨立副本與 A 版本各跑 npm test、Chrome 離線驗收，分別記錄頁面和程式介面，更新 HANDOFF.md。

- [ ] A13 新控制項與 A14 全程純點選驗收　依使用者決定等待 Claude 提供設計。
