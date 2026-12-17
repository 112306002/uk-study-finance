# A3/A4 與 Irene 分支的重疊查核

本輪A的起點為082fa13（含A1/A2）；未修改、合併或推送任何Irene分支。

開工的公開讀取為main=f10ba028、agent-c=7b96329，PR7只涉及B的六個檔案。收尾再次git fetch時，agent-c已更新到b05cc37（Irene，2026-12-10T15:43:32+08:00），style-xiaocai到51cb9fb（15:41:50）。這表示先前查核不能當成此刻沒有其他修改的證據。

已比對實際內容。Irene在下列同檔做C的貸款／匯率／畫面整合，A做A3/A4，並非重寫同一個功能：

| 同檔 | Irene內容 | A內容 | 後續合併接線 |
|---|---|---|---|
| agents/profile-agent.js | CModule依賴、fxSnapshot、G.loanFor | AProfile依賴、雙模式驗證、標準畫像 | 工廠require／參數需同時保留C與P；不要用整檔覆蓋。publish函式保留Irene的匯率／貸款接線；compute保留A驗證。 |
| index.html | C模組、匯率與新版畫面 | A profile/consent兩個script | 保留Irene畫面及C script，只在GuidedFlow載入後、Agent腳本前加入A script。 |
| tests/acceptance.js | C-loan/agentc/tools/fx-live測試及舊斷言更新 | A profile與獨立A consent程序載入 | 兩組載入都保留；不得只取其中一方的尾端，也不覆蓋B PR7區段。 |
| tests/fake-dom.js | CTools/CPipeline/CFxLive/CView全域 | 實際載入AProfile/AConsent | 兩方依賴均保留，順序與實際index一致。 |

A這輪沒有修改C公式、C工具／匯率檔、D校保或E規則，也沒有拿舊版profile-agent覆寫Irene分支。重疊補丁原始對照存於../../outputs/a3-a4-irene-overlap.patch。

重要界線：A的npm test與瀏覽器驗收是在A本機分支執行，不是A與Irene新版本的聯合驗收。依使用者「不要合併」指示，本輪不自行合併、不rebase、不套用Irene業務變更。待使用者授權整合後，先保留上述接線，再核對新C輸入與A欄位白名單並重跑雙方測試；不能沿用本輪證據宣稱整合版通過。

另一個遠端style-neubrutal在初始列舉出現，但fetch後無該追蹤ref；不將讀取失敗推論成分支不存在或正在施工。已確認的實質重疊以上述可回讀提交及差異為依據。未公開本機工作仍不可得知。
