# A3 / A4：畫像與 Demo 授權介面

本輪是記憶體內的 Demo 保護，不是正式身分驗證、法律同意紀錄或服務端權限。

## 畫像

`AProfile.validateProfile(profile, {mode})` 回傳 `{ok, missing, errors, values}`。

- `full-profile`：沿原稿 A 第七節的 academic / goal / finance / status / consent 命名。必要欄位是學校、科系、成績制度、GPA或百分制成績、國家、領域、入學年月及預算。必需欄位缺漏進 missing；格式錯誤進 errors；失敗時 values=null，不回傳原始文件或錯型別原值。
- `existing-demo`：沿用 GuidedFlow.validateProfile，保留既有字串表單與數值驗證。`fromDemoState(state)` 轉為標準畫像；既有英國碩士示例固定 September 入學，沒有的學術資料與收入不捏造。這不是新的通用招生或財務估計流程。
- 0 與 null 分開；未知財務不偷填0。不換算成績。語言成績的 is_expected 原樣保留。
- `projectProfile(profile, agent)` 是資料分配，不是授權檢查：B取學術、目標、預算；C取學位及必要財務；D取城市與學生／持卡狀態；E取授權及審查狀態。身分與版本附於各角色。未知欄位、物件夾帶的文件不進投影。
- `special_status` 在 Demo 只接受簡單字串標記，且僅在 special_status_consent===true 時給B；不傳原始證明，也不進共用報告、C/D/E。這不是資格核驗。投影不取代 canDispatch 的等級與效期檢查。

## 授權與執行

`AConsent.canDispatch(profile, agent, now)` 回傳 `{ok, reason}`。agent為B/C/D/E，now明確傳入時間字串、epoch毫秒或Date。ISO日期必須有效；日期-only解讀為UTC該日00:00。推薦帶時區的完整ISO時間。

- Level1可派B；Level2/3可派C/D/E；無授權、格式錯誤或 `now >= consent_expires_at` 拒絕。
- 這些等級不授予行銷或正式申請權限。本輪不新增付費服務、資料庫或個資保存。
- `AgentCoordinator.run / runSync(state, {profileMode, now, session, model})` 是受保護的代理入口。未授權不啟動模型或派工；Level1只跑公開B，不先呼叫A的財務快照計算。
- 各角色收到白名單畫像與必要的上游結果，不再收到整個state。D只取必要的付款餘額／匯率／缺口摘要，不取C的自備款與家庭資金拆分。
- `profileMode:'full-profile'` 缺必需欄位時連B也不啟動；完整畫像的通用財務派工轉接仍留A5。現有Demo財務路徑繼續運作。
- `Coordinator.demoCase()` 明確產生虛構資料及虛構授權；`demo=true` 本身不授權。2099效期只是固定測試樣本，非真實同意、非正式效期政策。
- 純本機引導試算器沒有改造成授權表單；本輪保護協調者派工入口，不宣稱整個網站已具備正式授權流程。

```js
// 只能使用虛構個案；真實資料需先完成正式授權介面。
const state = AgentCoordinator.demoCase();
const session = AgentCoordinator.createSession(state);
const result = await AgentCoordinator.run(session.state, {
  session,
  now: '2026-12-10T12:00:00+08:00',
  provider: 'rule'
});
AgentCoordinator.revokeSession(session);
```

撤回會清除該工作階段的state、profile、results、preps、history、snapshots及已保存結果，並提升執行代次。每次派送、模型回應與交付前重查授權／效期／代次。撤回或過期後的晚到回應不保存、不交付，也不繼續下一個模型。已送出的外部請求無法保證取消，外部副本、呼叫者另行複製的資料、瀏覽器表單也不宣稱能刪除。撤回後需建立新工作階段。

runSync只供規則模板與同步模型，不假裝支援同步執行中的互動中斷。完整非同步流程排程／逾時重試與輸入版本重算屬A5/A6。

## 驗收

`node tests/a-profile.js`、`node tests/a-consent.js`；整套 `npm test` 已串接兩者，A4延遲回覆測試在獨立Node程序執行，避免和既有全域agent測試互相干擾。

本輪未合併、不推送、不部署；來源與執行證據見根目錄HANDOFF.md。
