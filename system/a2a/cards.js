"use strict";
/**
 * A2A Agent Card：B、C、D、E 各自公開自己是誰、會做哪些事（skills）、從哪裡呼叫。
 * A（小柴）讀這些卡片建立 A2A Client；本機伺服器也在 /a2a/{b,c,d,e}/.well-known/agent-card.json 公開同一份卡片。
 */
const VERSION = "1.0.0";
const LOCAL_BASE = "http://agents.local"; // 同一個行程裡的位址；經 HTTP 提供卡片時換成實際網址

function skill(id, name, description, tags) {
  return {
    id: id,
    name: name,
    description: description,
    tags: tags || [],
    examples: [],
    inputModes: ["application/json"],
    outputModes: ["application/json"],
    securityRequirements: [],
  };
}

const AGENTS = {
  b: {
    name: "B 選校獎學金 Agent（貓頭鷹）",
    description: "依學生畫像篩選英國碩士學程、分保底／適中／夢幻三層、比對獎學金與預算，輸出 cost_json 給 C、D。",
    skills: [
      skill("find_programmes", "選校與分層", "輸入 B 的畫像子集，回傳候選學程信封（先回數字，AI 理由寫完再補一份 reasons）。", ["programmes", "scholarships"]),
      skill("write_reasons", "寫推薦理由", "替指定的候選學程寫一句分層理由，回傳更新後的學程。", ["text"]),
    ],
  },
  c: {
    name: "C 資金缺口與貸款 Agent（松鼠）",
    description: "用 B 的 cost_json 算每所學校的總成本、資金缺口、留學貸款與還款情境；數字只由工具計算。",
    skills: [
      skill("fund_gap", "資金缺口與貸款", "輸入 C 的畫像子集與 cost_json，回傳資金缺口信封；數字算好時先送一個 numbers_ready 狀態。", ["finance", "loan"]),
      skill("explain", "寫資金說明", "依 C 的信封內容寫說明文字。", ["text"]),
    ],
  },
  d: {
    name: "D 付款與金融工具 Agent（信鴿）",
    description: "比較學費匯款、分批換匯、學生卡與保險，數字只由工具計算。",
    skills: [
      skill("payment_compare", "付款方式比較", "輸入 D 的畫像子集與 cost_json，回傳付款比較信封；數字算好時先送一個 numbers_ready 狀態。", ["payment", "fx"]),
      skill("explain", "寫付款說明", "依 D 的信封內容寫說明文字。", ["text"]),
    ],
  },
  e: {
    name: "E 合規審查 Agent（烏龜）",
    description: "審查各 Agent 的輸出與說明文字：授權、數字來源、禁用說法。審查本身失敗一律 BLOCK（fail closed）。",
    skills: [skill("review", "合規審查", "輸入各 Agent 的信封與文字，回傳 PASS／REVISE／BLOCK／CONSENT_REQUIRED 審查紀錄。", ["compliance"])],
  },
};

function cardFor(id, base) {
  const a = AGENTS[id];
  if (!a) return null;
  return {
    name: a.name,
    description: a.description,
    version: VERSION,
    supportedInterfaces: [
      { url: (base || LOCAL_BASE) + "/a2a/" + id + "/", protocolBinding: "JSONRPC", tenant: "", protocolVersion: "1.0" },
    ],
    provider: undefined,
    capabilities: { streaming: true, pushNotifications: false, extensions: [] },
    securitySchemes: {},
    securityRequirements: [],
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: a.skills,
    signatures: [],
  };
}

module.exports = { AGENTS: AGENTS, LOCAL_BASE: LOCAL_BASE, VERSION: VERSION, cardFor: cardFor };
