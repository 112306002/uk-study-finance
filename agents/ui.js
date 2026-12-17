/**
 * 「AI 助理（試作）」分頁。只用 rule provider，在瀏覽器裡同步跑協調者，不呼叫任何外部 API。
 * 每次打開這一頁就自動重跑；資料來源可以選引導流程、C 頁表單或示範用虛構個案。
 * 這個檔只管畫面：數字來自各模組，說明文字來自規則模板。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./coordinator.js"), require("../modules/guided/flow.js"), null);
  } else {
    root.AgentUI = factory(root.AgentCoordinator, root.GuidedFlow, root);
    if (root.document && root.document.getElementById) root.AgentUI.controller = root.AgentUI.mount(root.document);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Coordinator, G, root) {
  "use strict";

  var PROVIDER = "rule";
  var NOTICE = "目前為規則模板，不是即時 AI；數字全部來自模組計算。";

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function paragraphs(text) {
    return String(text || "").split("\n").map(function (line) { return "<p>" + esc(line) + "</p>"; }).join("");
  }

  // 卡片平常只看第一段重點；其餘說明收進「完整說明」。
  function summaryHtml(text) {
    var lines = String(text || "").split("\n").filter(function (line) { return line.trim(); });
    if (lines.length <= 1) return paragraphs(lines.join("\n"));
    return paragraphs(lines[0]) +
      '<details class="say"><summary>完整說明（' + lines.length + ' 段）</summary><div class="say-body">' + paragraphs(lines.slice(1).join("\n")) + "</div></details>";
  }

  function sourceItem(source) {
    var label = esc(source.label);
    var body = source.url
      ? '<a href="' + esc(source.url) + '" target="_blank" rel="noopener">' + label + "</a>"
      : label;
    return "<li>" + body + ' <span class="tag">' + esc(source.kind || "") + "</span>" +
      (source.checkedAt ? ' <span class="fine">查閱 ' + esc(source.checkedAt) + "</span>" : "") + "</li>";
  }

  function agentCard(result) {
    var pending = result.pending.length
      ? "<ul>" + result.pending.map(function (item) {
          return "<li>" + esc(item.label) + ' <span class="tag pending">待確認</span></li>';
        }).join("") + "</ul>"
      : '<p class="fine">這個 agent 沒有待確認項目。</p>';
    var sources = result.sources.length
      ? '<details><summary>來源與標記（' + result.sources.length + " 筆）</summary><ul>" + result.sources.map(sourceItem).join("") + "</ul></details>"
      : "";
    var rejected = result.summary_rejected
      ? '<div class="banner bad">模型說明沒有通過數字檢查，已丟棄並改用規則模板。</div>'
      : "";
    return '<article class="card ai-card" data-ai-agent="' + esc(result.agent) + '">' +
      "<h3>" + esc(result.title) + ' <span class="tag">' + esc(result.module) + " 模組</span>" +
      ' <span class="tag assumption">說明：規則模板</span></h3>' + rejected +
      '<div class="ai-summary">' + summaryHtml(result.summary) + "</div>" +
      "<h4>待確認</h4>" + pending + sources +
      '<details><summary>模組原始輸出（data）</summary><pre class="ai-data">' + esc(JSON.stringify(result.data, null, 2)) + "</pre></details>" +
      "</article>";
  }

  function resultHtml(result) {
    var demo = result.demo
      ? '<div class="g-demo" role="note"><b>示範用虛構個案</b>　個人資料、資金與校方強制保險的來源都是虛構的，不是真實個案。</div>'
      : "";
    var review = result.review.length
      ? "<ul>" + result.review.map(function (item) {
          return "<li>" + esc(item.school) + '：<span class="tag ' + (item.released ? "ok" : "pending") + '">' + esc(item.verdict) + "</span> " +
            (item.released ? "確定值見成本卡片。" : "總成本、缺口、貸款額與月付尚未確定。") + "</li>";
        }).join("") + "</ul>"
      : "<p>沒有可以審查的方案，總成本、缺口、貸款額與月付尚未確定。</p>";
    var order = result.trace.map(function (t) { return esc(t.module) + "（" + esc(t.phase) + "）"; }).join(" → ");
    return demo +
      '<article class="card"><h3>協調者</h3>' +
      "<h4>E 審核結論</h4>" + review +
      '<details class="say"><summary>呼叫順序</summary><p class="fine say-body">' + order + "</p></details>" +
      '<p class="fine">' + esc(result.audit.ok ? "每段說明裡的數字都能在對應模組的輸出找到。" : "有說明沒通過最後檢查，請不要引用。") +
      " " + esc(Coordinator.DISCLAIMER) + "</p></article>" +
      result.agents.map(agentCard).join("");
  }

  var CONSENT_HINT = "請先到「引導流程」第 1 步勾選「財務資料授權」（C 頁的資料也沿用這個授權），或先選「示範用虛構個案」。";
  var SOURCES = [
    { id: "guided", label: "引導流程填的資料" },
    { id: "c", label: "C 頁表單" },
    { id: "demo", label: "示範用虛構個案" },
  ];

  function sourceLabel(id) {
    for (var i = 0; i < SOURCES.length; i++) if (SOURCES[i].id === id) return SOURCES[i].label;
    return id;
  }

  function renderHtml(view) {
    var current = view.current;
    var picker = SOURCES.filter(function (src) { return src.id !== "c" || view.hasCPage; }).map(function (src) {
      var on = src.id === current;
      return '<button class="btn' + (on ? "" : " secondary") + '" type="button" data-ai-source="' + src.id + '" aria-pressed="' + (on ? "true" : "false") + '">' +
        esc(src.label) + "</button>";
    }).join("");
    var html =
      '<div class="banner ai-notice" role="note">' + esc(NOTICE) + "</div>" +
      '<p class="fine"><b>自動執行</b>：每次打開這一頁，都用下面選的資料重跑一次。</p>' +
      '<details class="say"><summary>這一頁怎麼運作</summary><p class="fine say-body">五個 agent 各負責一個模組（A 個人資料與快照、B 選校、C 成本、D 付款與金融工具、E 合規），由協調者依序呼叫，再交給 E 審核。這一頁不會連到任何外部服務。沒有特別選資料來源時，用你最近改過的那一份；都沒改過就用示範個案。引導流程與 C 頁的資料，要先在引導流程第 1 步勾選「財務資料授權」才能試算。</p></details>' +
      '<div class="row-actions" role="group" aria-label="資料來源">' + picker + "</div>";
    if (current) html += '<p class="fine" data-ai-current="' + esc(current) + '">這次用的資料：' + esc(sourceLabel(current)) + "。</p>";
    if (view.notes && view.notes.length) {
      html += '<ul class="fine ai-notes">' + view.notes.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") + "</ul>";
    }
    if (view.error) html += '<div class="banner bad">' + esc(view.error) + "</div>";
    if (view.result) html += resultHtml(view.result);
    return html;
  }

  function mount(document) {
    var rootEl = document.getElementById("ai-root");
    // picked：使用者自己選的來源；lastEdited：最近改過資料的地方；cPage：頁面提供的「C 頁表單 → 協調者輸入」轉換。
    var view = { result: null, error: "", notes: [], picked: null, lastEdited: null, current: null, hasCPage: false };
    var cPage = null;

    function guidedState() {
      var flow = (root && root.GuidedFlow) || G;
      return flow && flow.controller ? flow.controller.state : null;
    }

    function pickSource() {
      if (view.picked) return view.picked;
      if (view.lastEdited === "c" && cPage) return "c";
      if (view.lastEdited === "guided") return "guided";
      // 沒選也沒改過資料：用示範個案。引導流程與 C 頁要等學生在 A 給了財務授權才能試算。
      return "demo";
    }

    function render() {
      view.hasCPage = !!cPage;
      rootEl.innerHTML = renderHtml(view);
    }

    function run() {
      var source = pickSource();
      view.current = source;
      view.error = "";
      view.notes = [];
      try {
        var state;
        if (source === "demo") state = Coordinator.demoCase();
        else if (source === "c") {
          var built = cPage();
          state = built.state;
          view.notes = built.notes || [];
        } else state = guidedState() || G.createState();
        // 照 A 的授權規則跑（previewStudent）：沒有財務授權時只回公開選校資訊。
        view.result = Coordinator.previewStudent(state);
        if (view.result.blocked) {
          view.error = view.result.reply + (source === "demo" ? "" : CONSENT_HINT);
          view.result = null;
        }
      } catch (err) {
        view.result = null;
        view.error = "協調者執行失敗：" + (err && err.message ? err.message : err);
      }
    }

    /** 打開這一頁（或這一頁開著時資料變了）就用最新資料重跑。 */
    function show() {
      run();
      render();
    }

    document.addEventListener("click", function (event) {
      var target = event.target && event.target.closest ? event.target : null;
      var btn = target ? target.closest("[data-ai-source]") : null;
      if (btn) {
        view.picked = btn.getAttribute("data-ai-source");
        show();
        return;
      }
      // 舊版按鈕（data-ai-action）照樣能用。
      var legacy = target ? target.closest("[data-ai-action]") : null;
      if (!legacy) return;
      var action = legacy.getAttribute("data-ai-action");
      if (action === "run-demo" || action === "run-guided") {
        view.picked = action === "run-demo" ? "demo" : "guided";
        show();
      } else if (action === "clear") {
        view.result = null;
        view.error = "";
        render();
      }
    });

    render();
    return {
      view: view,
      render: render,
      show: show,
      /** 頁面提供 C 頁表單的轉換：回傳 { state, notes }。 */
      useCPage: function (fn) { cPage = fn; render(); },
      /** 記下使用者最近改的是哪一份資料（"guided" 或 "c"）。 */
      markEdited: function (source) { view.lastEdited = source; },
    };
  }

  return { PROVIDER: PROVIDER, NOTICE: NOTICE, SOURCES: SOURCES, renderHtml: renderHtml, mount: mount };
});
