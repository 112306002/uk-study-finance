# 留學財務長 A 跨組副本與決策驗收

> Codex 自行以 executing-plans 執行，不交派、不併入其他分支、不部署。依使用者選項 3 及 [A1–A7 原計畫](2026-12-10-agent-a-integration.md)。

**目標**　學生看得出已知費用的預算界線、生活費與資金的不同效果、優先補證項目。
**架構**　A 只讀 E 審查後的同版資料，經 C.calculatePlan 試算，整理為決策資訊。現有 JavaScript、Node 測試，不引入外部資料或模型。正式放行條件不變。

- [x] A8 以隔離副本及 tests/a-integration.js 重現跨校漏接、錯版、重試授權；修訂 A 及試驗接線後分別重測，詳見 HANDOFF。
- [x] A9 tests/a-decision.js 驗證格拉斯哥 42.64 在 250 萬內、42.65 超過。先紅後在 modules/a/decision.js 以整數百分位搜尋 C 引擎，重跑同檔。再逐一測無預算、零預算、未核與僅台幣。
- [x] A10 同檔先測增加資金不減少費用，再分別實作新增自備款、額外現金獎學金、每月生活費替換及組合。每項先紅再綠。缺值、負數、不更動原方案與未核不出確定值必測。
- [x] A11 先測可能翻轉預算結論的補證要排前面，再測未知金額、同優先次序及兩校清單。接 modules/a/local.js、index.html、tests/fake-dom.js、tests/acceptance.js。先跑 node tests/a-decision.js 再分開跑兩套 npm test 和本機瀏覽器。
- [x] 核對輸出只有已知小計與假設、不能把未核資料當零，且未授權不執行。保存本機證據。
