# Agent A 統籌與整合實作計畫

## 2026-12-13 重審結論

目前在「A 本機整合驗證 → 跨組整合」之間。下文保留歷史範圍，最新驗收以本節與根目錄 HANDOFF.md 為準。勾選只代表本機規則流程和合成資料。A5 的退修目標與強制保險補件走可控派工測試，尚待 D、E 真實供應。A6 預算變動會重派 B，預算壓力由 A 讀 C 的輸出判讀，B 專屬篩選仍未交付。A7 的有來源案例用合成證據，真正 E 稽核仍缺。

**產品目標**　讓學生和家庭在選校時答出「費用有沒有算兩次、什麼變動會超預算、下一份該補什麼證明」。保留 A 管流程、B 查學程、C 做算術、D 比付款、E 審查的分工。優先把問題講清楚，暫緩新增預測模型。自由生成容易把兩校金額混用，預測也需要目前沒有的代表性歷史資料。

| 優先順序與階段 | 交付及可驗收結果 | 狀態 |
| --- | --- | --- |
| P0　規格與資料邊界 | A1–A4 驗證來源、同案同版、最低必要資料、到期與撤回。未核校保擋下確定值 | 本機通過 |
| P0　兩校整合 | A5–A7 分校失敗隔離、只重算變更部分、逐筆來源與下一步。用舊回應、錯金額、零預算驗收 | 本機通過，真實稽核待交 |
| P0　跨組驗收 | 先由 B、C、D、E 核對檔案，取得合併授權再建立聯合版本。B 核學費、訂金與減免，C 核匯率來源與貸款，D 核校保，E 提供同版審查與稽核識別。用同一合成個案重跑兩校與失敗情境 | 未合併，G-01 待審 |
| P1　可操作原型 | D／Claude 補設計，網頁按鈕接新版流程，提供同意、撤回、改條件、分校補件與過期提示。驗收學生能自行指出超支情境且不把小計當最終總額 | 待設計及授權 |
| P1　模型驗證 | 在同一組合成案例盲比規則與候選文字模型，逐句核金額角色、狀態、來源、誤拒和成本。保留交叉置換、過度承諾、無回應與重複送出反例。任何未核確定值都阻擋發布 | 已有本機反例，外部模型未測 |
| P2　試用與發布 | 先用合成資料觀察能否正確完成補件和預算比較。真實資料前須補服務端權限、保存刪除、模型傳送邊界、錯誤紀錄與回復演練。正式 Demo 另須 E 放行與使用者部署批准 | 未發布 |

決策順序依交付條件安排，未假定組員日期。最值得先驗證的是目前的兩校比較能否支援決策。後續創新候選為「反推可承受匯率界線」及「哪一筆補證會改變決策」，需先由 C 確認計算口徑、E 確認可揭露範圍。保留既有離散情境作備援，未加入新金融公式。

---

> **給執行者：**使用 superpowers:executing-plans 逐項執行，以核取方塊追蹤；本專案由 Codex 自己做，不交派子代理。2026-12-10 使用者追加授權：只實作 A1、A2；Codex 自己做；不合併、不部署。

**目標：**讓同一位虛構學生的兩校方案，從有效授權、資料檢查、派工、同版計算到獨立審查，可靠地產出結果；改條件後不混用舊資料。

**架構：**沿用現有 JavaScript 模組與主管／工作者模式。A 管流程、版本及呈現資格，C 管算術，E 管審查規則；所有上下游交接經 A。先做記憶體內的 Demo 流程，不新增資料庫或模型服務。

**技術：**現有 JavaScript（瀏覽器與 Node 相容）、Node assert 測試；不新增套件。既有全測為 npm test；目前 package.json 無獨立 build、lint、型別檢查腳本。

**依據：**原稿 A 第六、七節、協作表 G-01、A-20261126-q07b-evidence、D-20261130-d47v。
- 原稿：（團隊內部連結，請向組員索取）
- 協作表：（團隊內部連結，請向組員索取）
- 程式基準：Frankfangcode/uk-study-finance，f10ba028cce567df8050bd55e30c75c9724f820c。執行前重新確認 main 與 PR #7；不把舊版查核當成新版測試。

## 範圍、限制與待確認事項

- 本計畫存於目前工作資料夾；這裡不是 Git 倉庫，沒有 HANDOFF.md。沒有建立專案骨架或複製遠端程式。
- 下列「既有／新增檔案」路徑均相對於遠端 uk-study-finance 倉庫；新增名稱是規劃，不表示檔案已存在。
- 負責人為 Codex／Andy A；A 的原始碼修改承接須在開工時記入共享交接。D 已提出校保修正，不能與 D 同時改同一檔。
- shared/contract.js、agents/coordinator.js 為共同介面；先和 Frank 確認修改時段及欄位。E 的審查格式、核驗證據及稽核識別碼須與 Wenz 對齊，不由 A 偽造 PASS 或 audit_log_id。
- 原稿為產品設計，不表示每項功能均已實作。未核驗自報來源不得變成「已核」；條件試算與正式 Demo 放行分開。
- A 不新增金額公式、不修改 B 的選校規則、C 的貸款公式或 D 的費率比較；需要修改時交給對應負責人。
- 記憶體授權檢查只適用無真實個資的 Demo，不宣稱具備正式身分驗證、資料保存或服務端權限控制。
- 新畫面／授權互動須有 PRODUCT.md、DESIGN.md 與已核可視覺方向。缺少時可做已核可的純邏輯，畫面整合另列待決，不自行猜設計。
- 不 fork、push、開 PR、合併或部署；執行階段依使用者批准的收尾方式辦理。

## 建議資料流

學生輸入 → A 授權與畫像 → B → A 建立版本快照 → C → D →（必要保險有變動時）C 補算 → A 草稿 → E → A 呈現。

校保由 B 帶原始資料或 D 補證；A 不重做查證。E 退修回到對應工作者；E 無回應一律不呈現已放行結果。

## 共用驗證紀律

- 一次只做一個行為：寫一個會失敗的測試 → 跑當前測試檔看到預期失敗 → 最小實作 → 同檔通過 → 重構；再做下一個案例。不可先批次寫完全部測試。
- 新 tests/a-*.js 各自可用 node tests/<檔名>.js 執行；每新增一檔，於 tests/acceptance.js 串接，沿用既有機制並確認非同步失敗會使整個測試程序非零結束。
- 每項任務收尾 npm test；保存真實退出碼、環境版本、來源版本及差異。沒有執行證據不得標通過。
- 各項結束先做產品理解檢查點與受影響流程 QA，再全測與提交；不自動合併 main。

## 審查重點

1. E 的 PASS 屬於舊版本或別校，應拒絕放行：由 A2、A7 測試。
2. 學生在非同步執行中修改條件，舊回應晚到：由 A6 測試。
3. 輸入 null、空字串與明確的 0 不可互換：由 A3 測試。
4. E 逾時、缺欄位或審查失敗不能沿用舊 PASS：由 A5、A7 測試。
5. 未核自報、重複訂金與學費減免須維持一致意義：由 A1、A7 測試。

## A1｜P0：守住 A 的結果放行關卡

**使用者結果：**輸入未核的「校保免費」說明，不能得到確定總成本、缺口、貸款與月付。

**檔案：**修改 modules/a/aggregate.js；新增 tests/a-release.js；修改 tests/acceptance.js 串接。modules/guided/flow.js、modules/e/review.js 由 D／E 協作修改，A 不自行跨範圍改。

**介面：**保留 summarize(published, review)；complete=false 時四項確定值皆 null。保守門檻採必要校保的 source_ref.self_reported=true 即不放行；若要解除，必須先取得 E 核驗介面，不能接受學生傳入一個 verified=true 當核准。

- [x] 先加「校保自報即使 E verdict=PASS 也不出確定值」測試；跑 node tests/a-release.js 看預期失敗，再實作並重跑。
- [x] 再逐一驗證：沒有 review、退修、轉真人、blockers 非空都不放行；已核、同版且必要費用完整時正常放行。
- [x] 維持既有 known_subtotal_twd 語意；條件試算若由 D 增加，A 不把它映射成 final_total_twd。

**驗收：**兩校、自報無費與自報金額案例均不能越過門檻；正常已核案例仍可計算；正式 Demo 狀態不因程式 PASS 自動放行。D 若已交同等修正，先審差異與測試，避免重做。

## A2｜P1：固定方案、學程與審查的版本身分

**使用者結果：**看到的總額、貸款與審查永遠屬於同一次方案，不會拼接新舊結果。

**檔案：**修改 modules/a/aggregate.js、shared/contract.js；新增 modules/a/handoff.js、tests/a-handoff.js；串接 tests/acceptance.js。

**規劃介面：**handoff.validateEnvelope(envelope, expected) → {ok, errors}。expected={plan_id, revision, agent}；原稿共用信封欄位原名保留。快照沿用 snapshot_id、fee_id、item_version，不另造第二套費用格式。

- [x] 先測收到 revision 不符的回應會拒收；node tests/a-handoff.js 先紅再綠。
- [x] 逐一補測：跨 plan_id、錯 agent、缺 payload、學程／入學年不符、缺必要費用識別，皆不得進當前方案。
- [x] 重送同一費用版本不重複計入；同 ID 同版不同內容拒收；發布失敗時舊快照保持不變。
- [x] 將同一 snapshot_id 綁到 E 審查；舊 PASS 不得放行新快照。E 回傳欄位由 E 負責人配合接線。

**驗收：**draft 不參與計價；新費用版本未發布前不影響現行方案；改動輸入前後的快照可分別追溯且不可原地改寫。

## A3｜P1：學生畫像驗證與各角色資料分配

**使用者結果：**缺必要資料先提示補齊，各角色只收到需要的欄位。

**檔案：**新增 modules/a/profile.js、tests/a-profile.js；修改 agents/profile-agent.js、tests/acceptance.js。既有 guided.validateProfile 透過相容轉接沿用，不突然要求舊 Demo 填所有學術欄位。

**規劃介面：**validateProfile(profile,{mode}) → {ok, missing, errors}；mode 為 existing-demo 或 full-profile。projectProfile(profile,agent) → 原稿第七節允許的欄位子集。既有 state 由轉接層轉為標準畫像，避免每個 agent 自己猜欄位。

- [x] 先測 full-profile 缺成績制度時不派 B；node tests/a-profile.js 先紅再綠。
- [x] 再逐一測缺國家／領域／入學年／預算；0 與缺值分開；預計語言分數保留假設標記。
- [x] 測 projectProfile：B 收學術與目標；C 收必要財務；D 收學生／持卡狀態；E 收授權與審查所需欄位。特殊身分不進 C／D 或共用報告。
- [x] full-profile 入口回傳結構化 missing 清單；對話追問與文件辨識不在本項實作。

**驗收：**缺欄位沒有偷填 0；錯型別明確回錯；existing-demo 仍可運作。學術資料新增到畫面前須另做設計核可。

## A4｜P1：Demo 授權檢查與撤回

**使用者結果：**沒有財務授權時不送財務資料；撤回後不能繼續產生舊方案結果。

**檔案：**新增 modules/a/consent.js、tests/a-consent.js；修改 agents/coordinator.js 的入口檢查、tests/acceptance.js。

**規劃介面：**canDispatch(profile,agent,now) → {ok, reason}；now 由呼叫端提供以便測過期邊界。revokeSession(session) 清除記憶體畫像與結果並使進行中工作失效；不宣稱能刪除已送到外部模型的資料。

- [x] 先測財務授權缺失時 C／D 呼叫次數為 0；node tests/a-consent.js 先紅再綠。
- [x] 再逐一測授權過期、Level 1 僅公開選校、特殊身分未單獨同意、撤回後晚到回應被丟棄。
- [x] 模型端資料輸出沿 projectProfile 白名單，不傳完整對話、文件或不必要財務資訊。

**驗收：**本機合成資料驗證資料流及紀錄不洩漏；純靜態 Demo 以清楚標示的合成授權案例驗收。正式個資服務端授權與保存設計留後續，不以瀏覽器布林值冒充安全控制。

## A5｜P1：派工、失敗及退修流程

**使用者結果：**工作按資料依賴執行；某校失敗可說明原因；E 失敗一律不放行。

**檔案：**新增 modules/a/workflow.js、tests/a-workflow.js；修改 agents/coordinator.js、agents/profile-agent.js、tests/agents.js、tests/acceptance.js。B／C／D／E 介面轉接修改由各負責人確認。

**規劃介面：**workflow.run({profile,revision,dispatch,signal}) → Promise<RunResult>；dispatch(agent,envelope) → Promise<Envelope>。保留 coordinator.run(state,opts) 相容入口。runSync 僅保留規則模板的既有同步預覽，不假裝支援非同步逾時／重試。

- [x] 先測 B 未完成時 C 不啟動；node tests/a-workflow.js 先紅再綠。
- [x] 依序接：A 驗證 → B → 發快照／C → D → 必要保險改動時 C 補算 → A 草稿 → E。先消除 profile-agent 在 B 階段前偷做完整試算的責任混用，金額仍呼叫 C。
- [x] 每一失敗行為各自紅綠：工作者暫時錯誤最多額外重試 2 次；重試用同一 request_id 不重複發布；格式錯誤不以重試偽裝成功。
- [x] E 退修只重跑指定工作者及相依下游，最多 2 輪；再失敗轉真人。E 逾時／error／缺結果均不放行。逾時時間在開工時沿既有 provider 設定對齊，不在此虛定 SLA。
- [x] 兩校其中一校失敗時，成功校仍各自送 E；失敗校回暫時無法提供，不拼接舊數字。

**驗收：**先用可控 dispatch 測狀態，再用真實 A～E 模組與 rule provider 跑整條流程；外部模型的真實呼叫另有明確授權與成本才執行，不把替身測試當成模型服務通過。

## A6｜P2：學生改條件時局部重算

**使用者結果：**改自備款不必重新選校，也不會顯示舊計算結果。

**檔案：**新增 modules/a/revision.js、tests/a-revision.js；修改 modules/a/workflow.js、agents/coordinator.js、tests/acceptance.js。

**規劃介面：**diffProfile(before,after) → {changedFields,rerunAgents}；更新後 revision 嚴格增加。重用結果必須記來源版本與適用依據，不能只換 revision 標籤。

- [x] 先測只改自備款：重跑 C→D→E，B 不重跑；node tests/a-revision.js 先紅再綠。
- [ ] 逐一驗證：目標／入學年／語言改變跑 B→C→D→E；預算跑 B 的預算比對再跑下游；持卡條件跑 D→E；只問說明不重算。
  已通過變更分流、兩校與重複提交。B 目前只讀學程目錄，未實作專屬預算篩選。
- [x] 執行到一半改條件，舊 revision 晚到不得覆蓋新結果；連續相同提交不建立重複工作。
- [x] 未知變動欄位保守跑完整下游並留原因，不默認可重用。

**驗收：**以實際模組核對局部重算與全量重算結果一致；再驗證原方案未被修改、兩校快照與 E 結果版本一致。

## A7｜P2：可追溯交付與兩校端到端驗收

**使用者結果：**知道哪些是已核、哪些是假設／自報／未知；每項結果可回查來源與版本。

**檔案：**新增 modules/a/report.js、tests/a-report.js、tests/a-end-to-end.js；修改 agents/coordinator.js、tests/acceptance.js。若需改現有學生頁，再協調 app.js、agents/ui.js、modules/guided/flow.js 的實際負責人及 UI 設計。

**規劃介面：**composeReport({profileRef,snapshot,agentResults,review}) → ReportModel；先輸出資料模型，不在本項指定新視覺版型。review 必須對應同一 plan／revision／snapshot；正式交付的 audit_log_id 由 E 產出，缺少則不可宣稱符合原稿完整審查交付。

- [x] 先測錯版 PASS 不能產生 released=true；node tests/a-report.js 先紅再綠。
- [x] 逐一測缺 review／audit 識別／必要來源不會冒稱正式放行；揭露與待確認清單保留；摘要不得新增 data 沒有的數字。
- [ ] 以真實模組跑一位合成學生、兩校：校保未知 → 未核自報 → 已核來源（E 提供測試證據）→ 改自備款重算。node tests/a-end-to-end.js 比對輸出身分、狀態與 C 的原始計算，預期金額由既有核定測試資料或獨立人工答案提供，不從被測輸出抄答案。
  已通過合成有來源費用、真實本機 E、改自備款。仍缺 E 提供的可核對證據與稽核紀錄，故保留未勾選。
- [x] 保留訂金抵學費、獎助減免不重扣、費用已含不再加的跨模組回歸；若既有案例已涵蓋，沿用有效案例不重寫同構測試。

**驗收：**E 未通過時四項確定值皆 null；通過同版審查才呈現對應結果；學生條件修改後能看到新版且保留舊版追溯。網站接線後才做真實瀏覽器流程與畫面 QA，純 Node 結果不代表前端通過。

## QA、安全與交付門檻

- 本輪僅情境審查：學生看得懂待確認；財務角度檢查訂金／減免不重算；治理角度檢查 E 失效及錯版 PASS。尚未執行產品 QA。
- 授權／個資／外部輸入任務實作後，在隔離本機以合成資料做完整受影響流程 QA，再安全模擬：撤回後晚到回應、自報假造核驗、不同方案混用、外部內容誘導傳送完整畫像。
- 不主動測正式站、不送真實個資、不產生真實交易。沒有模型服務的授權與環境，不執行外部呼叫。
- 主要畫面若有改動，必讀 frontend-codex 政策，完成規定兩輪桌機／手機檢查；本計畫未建立 UI 設計。
- 開工與每項收尾將分工、差異、測試證據、限制寫入實際 repo 的既有 HANDOFF；本機無 repo 時不偽造分支或提交。

## 第一批與後續範圍

建議先交 A1＋A2：修正放行與版本混用風險。其後 A3／A4 → A5 → A6 → A7。A1 需與 D 已認領修正去重，A2 需 E 接口配合。

後續另案：成績單 OCR、最多三輪自然語言追問、持久化資料庫／到期刪除、真實客服轉介、公開付費模型服務。未實作不能稱原稿全範圍完成；不為此 Demo 預先引入新服務。

本計畫已自檢資料流、任務依賴、檔案責任及測試對應；未執行測試、未改應用程式、未寫協作表、未推送或部署。

## A1／A2 執行補充

實作與證據見根目錄 HANDOFF.md。為避免入口繞過 A 的放行檢查，額外只接線 app.js、modules/guided/flow.js、agents/cost-agent.js、agents/compliance-agent.js；未改 D 校保輸入、E 審查規則、C 公式或畫面模板。共用信封驗證器已交付，派工整合仍屬 A5。引導文案整合未做，見 docs/open-questions.md。

## A3／A4 執行補充（2026-12-10）

使用者已授權Codex自己實作A3/A4，不合併、不部署。範圍與裁決見HANDOFF.md，介面見docs/a-profile-consent.md。新增兩個模組、ProfileAgent/Coordinator轉接；index只加script依賴、AgentUI只沿既有錯誤狀態處理blocked結果，未新增畫面或猜視覺方向。tests/acceptance只追加載入，未改PR7區段；tests/fake-dom補實際依賴。A5–A7尚未開始。
