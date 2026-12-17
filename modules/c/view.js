/**
 * C 頁（成本與貸款）的畫面：下一步、費用明細、貸款比較、情境模擬、計算出處、共用信封。
 * 從 app.js 拆出來，跟 tools.js、pipeline.js 放在一起。數字都來自 CModule／CTools／CPipeline，
 * 這裡只負責組 HTML；共用的小工具（$、esc、money…）由 app.js 透過 CView.create(h) 傳進來。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CView = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function create(h) {
    var $ = h.$, esc = h.esc, link = h.link, money = h.money, numOrNull = h.numOrNull;
    var verdictClass = h.verdictClass, findLine = h.findLine, feeTable = h.feeTable;
    var C = h.C, E = h.E, CTools = h.CTools, CPipeline = h.CPipeline, B = h.B;

    function pctText(rate) {
      if (rate === null || rate === undefined) return "—";
      return parseFloat((rate * 100).toFixed(3)) + "%";
    }

    // C 頁給人看的情境 JSON。E 沒放行時，確定值一律遮成 null。
    function scenarioForDisplay(scenario, summary, review) {
      if (summary.complete || !scenario.complete) return scenario;
      var copy = JSON.parse(JSON.stringify(scenario));
      copy.complete = false;
      ["final_total_twd", "confirmed_gap_twd", "loan_amount_twd", "loan_needed_twd", "loan_shortfall_twd", "monthly_payment_twd", "grace_interest_monthly_twd", "grace_interest_student_monthly_twd", "burden_percent"].forEach(function (key) {
        copy[key] = null;
      });
      copy.review_verdict = review.verdict;
      return copy;
    }

    function signed(n, formatter) {
      if (n === null || n === undefined) return "";
      if (n === 0) return "不變";
      return (n > 0 ? "＋" : "−") + formatter(Math.abs(n));
    }

    // 收合的說明：平常只看一行重點，要細節再展開。
    function say(label, body) {
      return '<details class="say"><summary>' + esc(label) + '</summary><div class="say-body fine">' + body + "</div></details>";
    }

    // 情境模擬表。確定值只在 A.summarize（已套 E 審查）放行時才有；否則只列已知小計與可用資金的變化。
    function scenarioSection(model) {
      var shock = numOrNull($("fx-shock").value);
      var head = '<article class="card"><h3>情境分析</h3>' +
        '<p class="fine">敏感度分析：試算特定條件變動時各項數字的差異，非預測。</p>';
      if (shock === null) {
        return head + '<div class="banner bad">匯率變動幅度未填，暫不進行情境分析；不以預設 10% 代入。</div></article>';
      }
      var programme = model.programme;
      var funding = model.published.funding || {};
      var awarded = [];
      if ($("awarded").checked && programme.scholarships && programme.scholarships.length && funding.waiverTwd > 0) {
        awarded.push({
          id: programme.scholarships[0].id,
          name: programme.scholarships[0].name,
          amount: programme.scholarships[0].amount_gbp,
          currency: "GBP",
          countedTwd: funding.waiverTwd,
        });
      }
      var sim = C.simulateScenarios(model.plan, {
        fxShockPct: shock,
        awardedScholarships: awarded,
        reviewVerdict: model.summary.complete ? model.review.verdict : "未放行",
      });
      if (!sim.ok) return head + '<div class="banner bad">' + esc(sim.error) + "</div></article>";

      function cell(value, delta, isBase) {
        if (value === null) return '<td class="num">尚未確定</td>';
        var change = isBase ? "" : '<div class="src">' + esc(signed(delta, money)) + "</div>";
        return '<td class="num">' + money(value) + change + "</td>";
      }
      var rows = sim.scenarios.map(function (item) {
        var isBase = item.id === "baseline";
        var burden = item.burdenPercent === null ? "" : '<div class="src">負擔比 ' + esc(item.burdenPercent) + "%</div>";
        var pay = item.monthlyPayment === null
          ? '<td class="num">尚未確定</td>'
          : '<td class="num">' + money(item.monthlyPayment) + (isBase ? "" : '<div class="src">' + esc(signed(item.delta.monthlyPayment, money)) + "</div>") + burden + "</td>";
        return "<tr><td>" + esc(item.label) + '<div class="src">匯率 ' + esc(item.fxRate) + (item.scholarshipLost ? " · 獎學金不計入" : "") + "</div></td>" +
          (sim.confirmed ? cell(item.finalTotal, item.delta.finalTotal, isBase) : cell(item.knownSubtotal, item.delta.knownSubtotal, isBase)) +
          cell(item.available, item.delta.available, isBase) +
          cell(item.confirmedGap, item.delta.confirmedGap, isBase) +
          cell(item.loanAmount, item.delta.loanAmount, isBase) +
          pay + "</tr>";
      }).join("");
      var status = sim.confirmed
        ? '<p class="fine"><span class="tag ok">已確定</span> 各欄第二行為與基準情境之差額。</p>'
        : '<p class="fine"><span class="tag pending">尚未確定</span> 僅列示已知小計之變動；資金缺口、貸款與月付待確定後揭露。</p>';
      return head + status +
        '<div class="g-scroll scenario-table"><table><thead><tr><th>情境</th><th class="num">' + (sim.confirmed ? "總成本（新臺幣）" : "已知小計（非總成本）") +
        '</th><th class="num">可用資金</th><th class="num">資金缺口</th><th class="num">建議貸款</th><th class="num">每月還款</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
        say("附註", "其他條件沿用左側假設；本試算不代表核貸結果。" + (sim.confirmed ? "必要費用均已確認且 E 審查通過，下表為本組假設下的試算結果。" : esc(sim.unconfirmedReason) + "下表之已知小計並非總成本。") +
          esc(sim.scholarshipNote) + (sim.hasAwardedScholarship ? "「落空」情境僅針對已勾選核定之減免；其他已入帳獎學金不受影響。" : "") +
          " 匯率變動幅度 " + esc(sim.fxShockPct) + "%，可於左側調整。") + "</article>";
    }

    // ---- C 頁：下一步、貸款比較、燈號、匯率快照、結匯提醒 ----
    function dsrTag(d) {
      if (!d) return "";
      var cls = d.light === "green" ? "ok" : d.light === "yellow" ? "pending" : d.light === "red" ? "bad" : "";
      return '<span class="tag ' + cls + '" title="' + esc(d.advice || d.note || "") + '">' + esc(d.label) + "</span>";
    }

    // 費用代號 → 左邊要改的欄位。
    var FEE_FIELD = {
      "school-insurance": "ins-flag",
      tuition: "tuition",
      ihs: "course-months",
      living: "living-m",
      "twd-expenses": "twd",
      other: "other-gbp",
    };

    function stepItem(text, focusId, page) {
      var btn = "";
      if (focusId) btn = ' <button type="button" class="step-go" data-focus="' + esc(focusId) + '">前往填寫</button>';
      else if (page) btn = ' <button type="button" class="step-go" data-page="' + esc(page) + '">前往檢視</button>';
      return "<li>" + text + btn + "</li>";
    }

    function nextStepsCard(model) {
      var plan = model.plan;
      var summary = model.summary;
      var review = model.review;
      var items = [];
      var seen = {};
      plan.lines.forEach(function (line) {
        var view = E.presentLine(line);
        var missing = line.inclusion === "pending" || (line.amount === null && line.inclusion !== "included");
        if (!missing && !view.blocked) return;
        if (seen[line.id]) return;
        seen[line.id] = true;
        var field = FEE_FIELD[line.id] || null;
        if (line.id === "school-insurance") {
          items.push(stepItem(view.blocked
            ? "<b>校方強制保險</b>：" + esc(view.reason) + "。請於「來源」填寫校方網址或回函日期。"
            : "<b>校方強制保險</b>待確認：請向校方確認是否須投保強制保險。如須投保，選擇「另計」並填列金額；如無，選擇「無此費用」並勾選零費證明。兩者皆須於「來源」填寫網址或回函日期。",
            view.blocked ? "ins-src" : field));
        } else {
          items.push(stepItem("<b>" + esc(line.name) + "</b>" + (view.blocked ? "：" + esc(view.reason) : "待確認：請向來源確認金額後填列。"), field));
        }
      });
      if (model.scenario.complete && !summary.complete) {
        items.push(stepItem("各項金額均已填列，惟 E 審查結果為「" + esc(review.verdict) + "」。請至 E 頁確認須補充之證明文件。", null, "e"));
      }
      if (plan.loanEligible === false) {
        items.push(stepItem("家庭年收入超過 200 萬元，不符教育部留學貸款申請資格。如本人與兄弟姊妹 2 人以上同時出國，請勾選例外條件；否則請參考一般信用貸款方案。", "siblings"));
      } else if ($("family-income").value === "") {
        items.push(stepItem("請選擇家庭年收入級距，以判定寬限期利息是否適用教育部補貼（目前以無補貼計）。", "family-income"));
      }
      var shortfall = summary.complete ? summary.loan_shortfall_twd : (plan.reference ? plan.reference.loanNeeded - plan.reference.loan : null);
      if (shortfall > 0) {
        items.push(stepItem("資金缺口超出貸款上限 " + money(shortfall) + "：請提高自備款或家庭支援，或參考貸款方案比較。", "savings"));
      }
      if (plan.incomeMonthly === null || plan.incomeMonthly <= 0) {
        items.push(stepItem("未填出國後月收入，無法計算還款負擔比；還款能力須另以保證人或家庭收入評估。", "income"));
      } else if (summary.complete && plan.burdenPercent !== null) {
        var d = C.dsrLight(plan.burdenPercent);
        if (d.light === "yellow" || d.light === "red") items.push(stepItem("負擔比 " + plan.burdenPercent + "% " + dsrTag(d) + "：" + esc(d.advice), "savings"));
      }
      if (!items.length) {
        items.push(stepItem("C 模組試算項目均已完成。各校彙整請見 A 頁，學費支付方式請見 D 頁。", null, "a"));
      }
      return '<article class="card next-steps"><h3>下一步</h3><ol class="step-list">' + items.join("") + "</ol></article>";
    }

    function fxLine(plan) {
      var snap = plan.fxSnapshot;
      if (!snap) return '<p class="fine">匯率 ' + esc(plan.fxRate) + ' <span class="tag assumption">假設</span>，沒有鎖快照。</p>';
      if (snap.live) {
        return '<p class="fine">匯率 ' + esc(snap.rate) + '（當日市場參考匯率）<span class="tag assumption">市場中間價</span></p>' +
          say("匯率說明", "來源 " + link(snap.sourceUrl, snap.provider || "來源") + "，" + esc(snap.asOf.slice(0, 16).replace("T", " ")) +
            " UTC 更新。此為市場中間價，非銀行賣出匯率；實際結匯成本通常較高。");
      }
      return '<p class="fine">匯率 ' + esc(snap.rate) + "，快照 " + esc(snap.id) + "（" + esc(snap.asOf.slice(0, 10)) + '）<span class="tag assumption">示意</span>，不是當天牌價。</p>';
    }

    function settlementLine(plan, programme) {
      var gbp = plan.deposit && plan.deposit.balanceDue !== null && plan.deposit.balanceDue !== undefined
        ? plan.deposit.balanceDue
        : programme && programme.tuition ? programme.tuition.amount : null;
      if (gbp === null || gbp === undefined || !plan.fxRate) return "";
      var st = CTools.callTool("C", "fx_settlement", { tuition_foreign: gbp, fx: plan.fxRate });
      if (!st.needs_declaration) return "";
      return '<p class="fine"><span class="tag pending">結匯申報</span> 學費單筆結匯約 ' + money(st.suggested_amount_twd) + "，已達申報門檻。" + esc(st.note) + "</p>";
    }

    // 照 fin-calc 工具層的介面呼叫（同 agent_c 的 MCP 工具）：頁面只是呼叫者「C」，不自己算。
    function cTool(name, args) {
      return CTools.callTool("C", name, args);
    }

    function pageRateOverrides() {
      return {
        annual_rate: numOrNull($("rate").value),
        grace_rate: numOrNull($("grace-rate").value),
        amortize_months: numOrNull($("term").value),
        grace_months: numOrNull($("grace").value),
      };
    }

    function loanCompareCard(model) {
      var plan = model.plan;
      var summary = model.summary;
      var head = '<article class="card"><h3>貸款方案比較</h3>';
      var amount = null;
      var label = "";
      var conditionalCmp = !summary.complete && !!summary.blocked_by_self_report && model.scenario.complete &&
        !!model.review && model.review.verdict === "PASS" && plan.loanNeeded !== null;
      if (summary.complete && summary.confirmed_gap_twd !== null) {
        amount = plan.loanNeeded;
        label = "以建議貸款 " + money(amount) + "（未套用額度上限）作為比較基準。";
      } else if (conditionalCmp) {
        amount = plan.loanNeeded;
        label = "依學生自報條件試算，以需要貸款 " + money(amount) + "（未套用額度上限）作為比較基準（<b>非確定值</b>）。";
      } else if (!model.scenario.complete && plan.reference) {
        amount = plan.reference.loanNeeded;
        label = "尚有待確認項目，暫以預估缺口換算之 " + money(amount) + " 作為比較基準（<b>非確定值</b>）。";
      }
      if (amount === null) {
        return head + '<p class="muted">E 審查放行後方進行貸款方案比較。</p></article>';
      }
      if (!(amount > 0)) return head + '<p class="muted">無資金缺口，無須貸款。</p></article>';
      var cmp = cTool("loan_match", {
        loan_amount: amount,
        degree: "master",
        family_income_twd: numOrNull($("family-income").value),
        duration_months: numOrNull($("course-months").value),
        monthly_income: plan.incomeMonthly,
        siblings_abroad: $("siblings").checked ? 2 : 0,
        rate_overrides: pageRateOverrides(),
      });
      var rows = cmp.options.map(function (o) {
        var rate = o.rate_is_floor ? pctText(o.rate) + ' 起<div class="src">保守 ' + pctText(o.stress.rate) + "</div>" : pctText(o.grace_rate) + "／" + pctText(o.rate);
        var graceShare = o.grace_months > 0 && plan.incomeMonthly > 0 ? Math.round(o.student_grace_monthly / plan.incomeMonthly * 1000) / 10 : null;
        var grace = o.grace_months > 0
          ? money(o.student_grace_monthly) + '<div class="src">' + esc(o.grace_months) + " 個月僅付息" +
            (graceShare === null ? "" : "，占月收入 " + esc(graceShare) + "%") + "</div>"
          : "無寬限期";
        var monthly = money(o.monthly) + (o.stress ? '<div class="src">保守 ' + money(o.stress.monthly) + "</div>" : "");
        var interest = money(o.total_interest_student) + (o.stress ? '<div class="src">保守 ' + money(o.stress.total_interest_student) + "</div>" : "");
        var d = o.stress ? o.stress.dsr : o.dsr;
        var notes = o.notes.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") +
          "<li>公式：" + esc(o.formula) + "</li>" +
          "<li>來源：" + link(o.source_url, o.source_label) + "，" + esc(o.updated_at) + " 查核。</li>";
        // 手機上表格改成一張卡片，data-label 是每格的欄名。
        return '<tr><td class="lt-rank" data-label="排名">' + esc(o.rank) + '</td><td class="lt-name" data-label="方案"><span class="lt-rank-badge">' + esc(o.rank) + '</span><span class="line-name">' + esc(o.name) + '</span> <span class="tag">' + esc(o.provider_type) + "</span>" +
          '<details class="row-more"><summary title="說明與來源" aria-label="說明與來源">i</summary><ul class="more-list src">' + notes + "</ul></details></td>" +
          '<td class="num" data-label="比較金額">' + money(o.loan_amount) + (o.max_loan_twd > o.loan_amount ? '<div class="src">可貸上限 ' + money(o.max_loan_twd) + "</div>" : "") +
          (o.shortfall_twd > 0 ? '<div class="src">單一方案尚不足 ' + money(o.shortfall_twd) + "</div>" : "") + "</td>" +
          '<td class="num" data-label="年利率">' + rate + "</td>" +
          '<td class="num" data-label="寬限期月付">' + grace + "</td>" +
          '<td class="num" data-label="攤還月付">' + monthly + "</td>" +
          '<td class="num" data-label="學生負擔總利息">' + interest + "</td>" +
          '<td data-label="負擔比">' + dsrTag(d) + (d.dsr === null ? "" : '<div class="src">' + (o.stress ? "保守 " : "") + esc(Math.round(d.dsr * 1000) / 10) + "%</div>") + "</td></tr>";
      }).join("");
      var excluded = cmp.excluded.map(function (x) {
        return '<p class="fine"><span class="tag bad">不符資格</span> ' + esc(x.name) + "：" + esc(x.reasons.join("")) + "</p>";
      }).join("");
      return head + '<p class="fine">' + label + " 排序依據：先比較月付負擔，再比較總利息。</p>" + excluded +
        '<div class="g-scroll scenario-table loan-wrap"><table class="loan-table"><thead><tr><th>#</th><th>方案</th><th class="num">比較金額</th><th class="num">年利率</th>' +
        '<th class="num">寬限期月付</th><th class="num">攤還月付</th><th class="num">學生負擔總利息</th><th>負擔比</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
        say("比較方法", esc(cmp.ranking_basis) + " " + esc(cmp.note) + " 燈號標準：負擔比 ≤20% 為綠燈、≤30% 為黃燈，其餘為紅燈，以攤還期月付計算。寬限期僅付息，月付低於攤還期，" +
          "故另列其占月收入比例。在學期間通常無收入，寬限期利息多由家庭先行負擔。") + "</article>";
    }

    // 固定 7 步流程（照 agent_c）跑一次這個方案，得到共用信封；E 沒放行時只回 insufficient。
    function cEnvelope(model) {
      var key = (model.programme && model.programme.program_id) || $("preset").value;
      return CPipeline.runC(CPipeline.requestFromPublished([{
        key: key,
        published: model.published,
        released: !!model.summary.complete,
        hold: !model.scenario.complete ? null
          : model.summary.blocked_by_self_report ? "必要費用仍是學生自報，尚未核驗，確定值先不輸出"
          : "E 審查不是 PASS，確定值先不輸出",
        courseMonths: numOrNull($("course-months").value),
      }], {
        plan_id: "plan-" + key,
        livingMonths: numOrNull($("living-months").value),
        familyIncomeTwd: numOrNull($("family-income").value),
        siblingsAbroad: $("siblings").checked ? 2 : 0,
        loanRateOverrides: pageRateOverrides(),
      }), { now: model.published.snapshot && model.published.snapshot.published_at });
    }

    // 每個數字的公式與出處：列出這次用到的 fin-calc 工具。
    function provenanceCard(model, run) {
      var school = run.envelope && run.envelope.payload.schools[0];
      var rows = [];
      function row(tool, what, formula, src, updated) {
        rows.push("<tr><td><code>" + esc(tool) + "</code></td><td>" + esc(what) + "</td><td>" + esc(formula) + "</td><td>" +
          (src ? link(src, "來源") : '<span class="tag assumption">純計算</span>') + (updated ? '<div class="src">' + esc(String(updated).slice(0, 10)) + "</div>" : "") + "</td></tr>");
      }
      if (school && school.status === "ok") {
        var cost = school.cost_breakdown;
        row("fx_rate", "匯率 " + school.fx.rate, school.fx.fx_snapshot_id ? "快照 " + school.fx.fx_snapshot_id : "學生自填的假設", null, school.fx.as_of);
        row("cost_calc", "總成本 " + money(cost.total_cost_twd), cost.formula, cost.source_url, cost.updated_at);
        row("gap_calc", "缺口 " + money(school.gap_twd) + "、建議貸款 " + money(school.loan_amount), school.gap_calc.formula, null, school.gap_calc.updated_at);
        school.loans.forEach(function (o) {
          row("loan_match", o.name + " 月付 " + money(o.monthly), o.formula, o.source_url, o.updated_at);
        });
        row("scenario_sim", school.scenarios.length + " 個壓力情境", "每個情境以 cost_calc → gap_calc → amortize → dsr 重算", null, null);
      } else if (school) {
        rows.push('<tr><td colspan="4">' + esc(school.note) + "</td></tr>");
      }
      if (school && school.fx_settlement) {
        row("fx_settlement", "結匯 " + money(school.fx_settlement.suggested_amount_twd), school.fx_settlement.formula + "。" + school.fx_settlement.basis, null, school.fx_settlement.updated_at);
      }
      var check = "";
      if (school && school.status === "ok" && model.summary.final_total_twd !== null) {
        var same = Math.abs(school.total_cost_twd - model.summary.final_total_twd) <= 1;
        check = '<p class="fine">' + (same ? '<span class="tag ok">核對一致</span>' : '<span class="tag bad">核對不一致</span>') +
          " 工具層 cost_calc 與頁面計算器的總成本" + (same ? "相同（差 1 元以內是捨入）。" : "不同，請回報。") + "</p>";
      }
      return '<details class="card more-card"><summary>計算出處（fin-calc 工具）</summary>' +
        '<p class="fine">照 agent_c 的 MCP 工具介面：每個數字都由唯讀工具算出，附公式與來源。網站沒有真的伺服器，工具在瀏覽器裡執行。</p>' + check +
        '<div class="g-scroll"><table class="fee-table"><thead><tr><th>工具</th><th>結果</th><th>公式</th><th>出處</th></tr></thead><tbody>' + rows.join("") + "</tbody></table></div></details>";
    }

    function renderC(model) {
      var programme = model.programme || B.buildOutput($("preset").value);
      var ihs = C.ihsAmountGbp($("course-months").value);
      $("ihs").value = ihs.amount === null ? "待確認" : String(ihs.amount);
      $("visa-fee").value = String(C.VISA_FEE_OUTSIDE_GBP);
      if (!model.ok) {
        $("c-results").innerHTML = '<div class="banner bad">' + esc(model.error) + "</div>";
        return;
      }
      var plan = model.plan;
      var scenario = model.scenario;
      var review = model.review;
      // 跟 A 頁一樣：確定值只從 A.summarize（已套 E 審查）拿，不直接讀 scenario。
      var summary = model.summary;
      // 條件試算：E 審查通過，但必要費用有學生自報（例如校方強制保險），A 不放行確定值（A.summarize 的
      // blocked_by_self_report）。數字照樣算給學生看，但一律標「依學生自報試算」，不寫成確定值。
      var conditional = !summary.complete && !!summary.blocked_by_self_report && scenario.complete &&
        !!review && review.verdict === "PASS" && plan.finalTotal !== null;
      var banner;
      if (conditional) {
        banner = '<div class="banner">必要費用中有學生自報、本站沒有查證的項目，以下金額是「依學生自報的條件試算」，不是確定值。取得校方書面確認後，才會顯示確定值。</div>';
      } else if (summary.complete) {
        banner = '<div class="banner ok">必要費用均已確認。確定總額為本組假設下的試算結果，非校方或銀行報價。</div>';
      } else if (scenario.complete) {
        var why = review.blockers.map(function (item) {
          return esc(item.name) + "：" + esc(E.presentLine(findLine(plan, item.id) || {}).reason || item.code);
        }).join("；");
        banner = '<div class="' + verdictClass(review.verdict) + '">各項金額均已填列，惟 E 審查結果為「' + esc(review.verdict) + "」，確定總額、確定缺口與建議貸款暫不揭露。" +
          esc(review.note) + (why ? "原因：" + why : "") + "</div>";
      } else {
        banner = '<div class="banner">尚有待確認項目，確定值暫不揭露；請依「下一步」補齊。</div>';
      }
      var rejectedNote = (model.published.rejected || []).map(function (item) {
        return '<div class="banner bad">「' + esc(item.name) + "」未通過契約檢查：" + esc(item.reason) + "。本項暫列待確認，不計入總額；修正欄位後將重新試算。</div>";
      }).join("");
      var depositLine = "待付學費餘額：";
      if (!plan.deposit || plan.deposit.balanceDue === null) depositLine += "尚未確認";
      else depositLine += money(plan.deposit.balanceDue, "GBP") + "（訂金" + (plan.deposit.paid ? "已付" : "未付") + "）。總學費不因訂金付款而變動。";
      var loanLine = "";
      var monthlyShown = summary.complete ? summary.monthly_payment_twd : conditional ? plan.monthlyPayment : null;
      var graceShown = summary.complete ? summary.grace_interest_student_monthly_twd : conditional ? plan.graceInterestStudentMonthly : null;
      if (monthlyShown !== null && monthlyShown !== undefined) {
        var graceText = "";
        if (plan.graceMonths > 0 && graceShown !== null) {
          graceText = "寬限期 " + esc(plan.graceMonths) + " 個月每月只繳息 " + money(graceShown) +
            (plan.subsidyShare > 0 ? "（已扣教育部補貼 " + (plan.subsidyShare === 1 ? "全額" : "一半") + "）" : "") + "，之後";
        }
        loanLine = '<p class="muted">' + (conditional ? "依學生自報條件試算，" : "") + esc(plan.loanProduct || "貸款") + "：" + graceText +
          esc(plan.termMonths) + " 期每月 " + money(monthlyShown) +
          "（年利率 " + pctText(plan.graceRate) + "／" + pctText(plan.annualRate) + "）" +
          (plan.burdenPercent === null ? "" : "，負擔比 " + plan.burdenPercent + "% " + dsrTag(C.dsrLight(plan.burdenPercent))) + "。不保證核貸。</p>";
      }
      var loanNotes = (plan.loanNotes || []).map(function (note) {
        return '<div class="banner bad">' + esc(note) + "</div>";
      }).join("");
      // 第四張卡：確定時是建議貸款；還有待確認時改放暫估缺口（已知小計已經在第一張，不重複放暫估總額）。
      var lastLabel = "建議貸款（假設）";
      var lastValue = summary.loan_amount_twd === null ? "尚未確定" : money(summary.loan_amount_twd);
      if (conditional) {
        lastLabel = "建議貸款（條件試算）";
        lastValue = money(plan.loanAmount);
      } else if (!summary.complete && summary.reference_only) {
        lastLabel = "預估缺口（非確定值）";
        lastValue = money(summary.reference_only.gap);
      }
      var shown = scenarioForDisplay(scenario, summary, review);
      var cRun = cEnvelope(model);
      var jsonTitle = shown === scenario ? "交給 A 的情境 JSON" : "情境 JSON（E 還沒放行，確定值先遮成 null）";
      // 主題分頁：每段結果標上 data-c-pane，切分頁只靠 CSS 顯示／隱藏，不重算。
      function pane(ids, html) { return '<div data-c-pane="' + ids + '">' + html + "</div>"; }
      function goTab(tab, text) { return '<button type="button" class="btn secondary" data-c-tab="' + tab + '">' + esc(text) + "</button>"; }
      var answer;
      if (summary.complete) {
        answer = summary.confirmed_gap_twd > 0
          ? "確定總額 " + money(summary.final_total_twd) + "，扣除可用資金後，確定缺口 " + money(summary.confirmed_gap_twd) + "。" +
            (summary.monthly_payment_twd !== null ? "建議貸款 " + money(summary.loan_amount_twd) + "，攤還期每月應繳約 " + money(summary.monthly_payment_twd) + "。" : "") +
            (summary.loan_shortfall_twd > 0 ? "缺口超過貸款額度上限，不足的 " + money(summary.loan_shortfall_twd) + " 需另行籌措。" : "")
          : "確定總額 " + money(summary.final_total_twd) + "，可用資金足以支應，無須貸款。";
      } else if (conditional) {
        answer = "依學生自報試算（非確定值）：總成本 " + money(plan.finalTotal) +
          (plan.confirmedGap > 0
            ? "，扣除可用資金後缺口 " + money(plan.confirmedGap) + "。" +
              (plan.monthlyPayment !== null ? "建議貸款 " + money(plan.loanAmount) + "，攤還期每月約 " + money(plan.monthlyPayment) + "。" : "") +
              (plan.loanShortfall > 0 ? "缺口超過貸款額度上限，不足的 " + money(plan.loanShortfall) + " 需另行籌措。" : "")
            : "，可用資金足以支應，無須貸款。") +
          "取得校方確認後才會成為確定值。";
      } else if (scenario.complete) {
        answer = "各項金額均已填列，惟 E 審查尚未通過，確定值暫不揭露。";
      } else if (summary.reference_only) {
        answer = "預估資金缺口 " + money(summary.reference_only.gap) + "（非確定值）；待確認費用補齊後，方可產出確定值。";
      } else {
        answer = "尚有待確認費用，確定值暫不揭露。";
      }
      var overview =
        '<article class="card"><p class="c-answer">' + answer + "</p>" +
        '<div class="c-more">' + goTab("cost", "檢視費用明細") + goTab("loan", "檢視貸款方案") + goTab("scenario", "檢視情境分析") + "</div></article>" +
        '<div class="kpis"><div class="kpi"><span>已知小計</span><strong>' + money(summary.known_subtotal_twd) + "</strong></div>" +
        (conditional
          ? '<div class="kpi alt"><span>總額（條件試算）</span><strong>' + money(plan.finalTotal) + "</strong></div>" +
            '<div class="kpi alt"><span>缺口（條件試算）</span><strong>' + money(plan.confirmedGap) + "</strong></div>"
          : '<div class="kpi alt"><span>確定總額</span><strong>' + (summary.final_total_twd === null ? "尚未確定" : money(summary.final_total_twd)) + "</strong></div>" +
            '<div class="kpi alt"><span>確定缺口</span><strong>' + (summary.confirmed_gap_twd === null ? "尚未確定" : money(summary.confirmed_gap_twd)) + "</strong></div>") +
        '<div class="kpi warn"><span>' + lastLabel + "</span><strong>" + lastValue + "</strong></div></div>" +
        nextStepsCard(model);
      $("c-results").innerHTML =
        // 總覽已經有一句結論，頂端提醒只在 E 擋下（有原因要讀）時才放；其他主題照常放。
        pane((scenario.complete && !summary.complete && !conditional ? "overview " : "") + "cost loan scenario", banner) +
        pane("overview cost", rejectedNote) +
        pane("overview loan", loanNotes) +
        pane("overview", overview) +
        pane("cost", '<article class="card"><h3>費用明細</h3><p class="fine">' + esc(depositLine) + "</p>" + fxLine(plan) + settlementLine(plan, programme) + feeTable(plan) + "</article>") +
        pane("loan", (loanLine ? '<article class="card"><h3>目前貸款試算</h3>' + loanLine + "</article>" : "") + loanCompareCard(model)) +
        pane("scenario", scenarioSection(model)) +
        pane("tech",
          '<p class="fine">供組員與評分查核：各項數字的計算出處、交付 A 模組的 JSON、共用信封，以及 IHS 計算方式。</p>' +
          provenanceCard(model, cRun) +
          '<details class="card more-card"><summary>' + jsonTitle + '</summary><pre class="json">' + esc(JSON.stringify(shown, null, 2)) + "</pre></details>" +
          '<details class="card more-card"><summary>共用信封 c_result（' + esc(cRun.state) + (cRun.envelope ? "・" + esc(cRun.envelope.status) : "") + '）</summary><pre class="json">' +
          esc(JSON.stringify(cRun.envelope || cRun, null, 2)) + "</pre></details>" +
          '<details class="card more-card"><summary>IHS 怎麼算</summary><p class="fine">' + esc(ihs.reason || "") + "</p></details>");
      $("tuition-src").innerHTML = programme && programme._tuitionEdited
        ? "學費已手動修改，本欄改列為假設，不再引用校方公告價。"
        : "來源：" + link(programme.tuition.source.url, programme.tuition.source.label) + "。";
      $("deposit-src").innerHTML = programme && programme._depositEdited
        ? "訂金已手動修改，本欄改列為假設；訂金仍不另計入總成本。"
        : "來源：" + link(programme.deposit.source.url, programme.deposit.source.label) + "。已含在學費裡。";
    }

    return {
      renderC: renderC,
      scenarioForDisplay: scenarioForDisplay,
      nextStepsCard: nextStepsCard,
      loanCompareCard: loanCompareCard,
      fxLine: fxLine,
    };
  }

  return { create: create };
});
