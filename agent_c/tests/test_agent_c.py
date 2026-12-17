"""管線測試：不經 MCP／A2A，直接用 LocalTools 跑完整個 C。"""
import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from agent_c import LocalTools, check_request, run_c  # noqa: E402
from explain import check_text, template_explanation  # noqa: E402


def load(name):
    return json.loads((ROOT / "examples" / name).read_text())


def test_hw2_end_to_end():
    req = load("request_hw2.json")
    assert check_request(req) == {"auth_required": False, "missing": []}
    env = asyncio.run(run_c(req, LocalTools()))
    assert env["agent"] == "C" and env["status"] == "ok" and env["ai_generated"] is True
    assert set(env) == {"plan_id", "revision", "agent", "status", "payload", "assumptions",
                        "sources", "generated_at", "ai_generated"}  # 共用信封 9 欄位
    s = env["payload"]["schools"][0]
    assert (s["total_cost_twd"], s["gap_twd"], s["loan_amount"]) == (2_271_465, 766_465, 770_000)
    assert s["loans"][0]["monthly"] == 8_086
    assert s["fx_settlement"]["needs_declaration"]
    assert len(s["scenarios"]) == 5


def test_missing_own_funds_asks_A():
    assert check_request(load("request_glasgow.json"))["missing"] == ["own_funds_twd"]


def test_level1_needs_auth():
    req = load("request_hw2.json")
    req["consent_level"] = 1
    assert check_request(req)["auth_required"]


def test_tuition_pending_is_not_zero():
    req = load("request_hw2.json")
    req["programs"][0]["costs"]["tuition"]["status"] = "pending"
    env = asyncio.run(run_c(req, LocalTools()))
    assert env["status"] == "insufficient"


def test_handoff_insurance_added():
    req = load("request_hw2.json")
    req["handoff_to_C"] = {"mandatory_insurance_twd": 20000}
    s = asyncio.run(run_c(req, LocalTools()))["payload"]["schools"][0]
    assert s["total_cost_twd"] == 2_271_465 + 21_000  # 2 萬 × 1.05 預備金


def test_template_passes_number_check():
    env = asyncio.run(run_c(load("request_hw2.json"), LocalTools()))
    text = template_explanation(env["payload"])
    assert check_text(text, env["payload"]) == []


def test_number_check_catches_invented_numbers_and_guarantees():
    env = asyncio.run(run_c(load("request_hw2.json"), LocalTools()))
    bad = "你一定貸得到 NT$999,999。"
    problems = check_text(bad, env["payload"])
    assert any("一定" in p for p in problems) and any("999,999" in p for p in problems)


def test_other_pending_costs_are_not_zero():
    """學費以外的費用待確認或金額空白，也不能當 0（B 與 C 的約定 3）。"""
    cases = [
        ("health_surcharge", {"amount": None, "currency": "GBP", "status": "pending"}),
        ("visa_fee", {"amount": None, "currency": "GBP"}),
        ("visa_fee", {"amount": 524, "currency": "GBP", "status": "待確認"}),
    ]
    for key, cost in cases:
        req = load("request_hw2.json")
        req["programs"][0]["costs"][key] = cost
        env = asyncio.run(run_c(req, LocalTools()))
        s = env["payload"]["schools"][0]
        assert env["status"] == "insufficient" and s["status"] == "insufficient", key
        assert f"costs.{key}" in s["missing_fields"]
        assert "total_cost_twd" not in s


def test_blank_one_off_item_is_pending_not_crash():
    req = load("request_hw2.json")
    req["programs"][0]["costs"]["other_one_off"].append({"item": "宿舍押金", "amount": None})
    env = asyncio.run(run_c(req, LocalTools()))
    s = env["payload"]["schools"][0]
    assert s["status"] == "insufficient"
    assert s["missing_fields"] == ["costs.other_one_off:宿舍押金"]


def test_missing_living_still_uses_city_baseline():
    """生活費沒給照 HW2 設計用城市基準補值（和網站版刻意不同），不算待確認。"""
    req = load("request_hw2.json")
    req["programs"][0]["costs"]["living"] = {"monthly": None}
    s = asyncio.run(run_c(req, LocalTools()))["payload"]["schools"][0]
    assert s["status"] == "ok"
    assert any("城市基準" in a for a in s["assumptions"])


def test_twd_scholarship_does_not_move_with_fx():
    req = load("request_hw2.json")
    req["programs"][0]["scholarships"] = [
        {"id": "twd", "eligibility": "eligible", "amount_total_est": 100000, "currency": "TWD"}]
    s = asyncio.run(run_c(req, LocalTools()))["payload"]["schools"][0]
    assert s["confirmed_scholarship_twd"] == 100000
    sc = {x["id"]: x for x in s["scenarios"]}
    base, up = sc["base"], sc["fx_up_10"]
    # 匯率 +10% 時缺口只多出總成本增加的部分，台幣獎學金不變
    assert up["gap_twd"] - base["gap_twd"] == up["total_cost_twd"] - base["total_cost_twd"]
    lost = sc["scholarship_lost"]
    assert lost["gap_twd"] - base["gap_twd"] == 100000


def test_explanation_states_compare_amount_and_shortfall():
    """缺口超過方案上限時，說明要寫清楚月付是借多少的，以及還差多少。"""
    req = load("request_hw2.json")
    req["profile"]["own_funds_twd"] = 0
    req["profile"]["family_support_twd"] = 500000
    env = asyncio.run(run_c(req, LocalTools()))
    s = env["payload"]["schools"][0]
    o = s["loans"][0]
    assert s["loan_amount"] == 1_570_000 and o["loan_amount"] == 1_000_000
    text = template_explanation(env["payload"])
    assert f"借 NT${o['loan_amount']:,} 的攤還月付約 NT${o['monthly']:,}" in text
    assert "比較金額低於建議貸款" in text
    assert f"最多可借 NT${o['max_loan_amount']:,}" in text
    assert f"還差 NT${o['shortfall_twd']:,}" in text
    assert check_text(text, env["payload"]) == []


def test_family_income_bands_are_the_four_fixed_values():
    """A 只送 4 個固定級距；代表值和網站 C 頁的下拉選單相同。範圍不會只抓第一個數字。"""
    from agent_c import parse_income_band
    from fin_calc import _subsidy_share
    cases = {
        "<=114萬": (1_140_000, 1.0),
        "≦114萬": (1_140_000, 1.0),
        "114-120萬": (1_200_000, 0.5),
        "114~120萬": (1_200_000, 0.5),
        "114 – 120 萬": (1_200_000, 0.5),
        "120-200萬": (2_000_000, 0.0),
        ">200萬": (2_000_001, 0.0),
        "＞200萬": (2_000_001, 0.0),
    }
    for band, (income, share) in cases.items():
        got = parse_income_band({"family_income_band": band})
        assert got == income, band
        assert _subsidy_share(got) == share, band


def test_unknown_band_is_treated_as_missing_not_guessed():
    from agent_c import parse_income_band
    for band in ("120萬以上", "約 150 萬", "synthetic", "1140000"):
        assert parse_income_band({"family_income_band": band}) is None, band
    req = load("request_hw2.json")
    req["profile"]["family_income_band"] = "120萬以上"
    s = asyncio.run(run_c(req, LocalTools()))["payload"]["schools"][0]
    assert any("看不懂家庭年收入級距「120萬以上」" in a for a in s["assumptions"])
    moe = next(o for o in s["loans"] if o["loan_id"] == "MOE-STUDY-ABROAD")
    assert moe["grace_subsidy_share"] == 0.0


def test_over_200_band_excludes_moe_loan():
    req = load("request_hw2.json")
    req["profile"]["family_income_band"] = ">200萬"
    s = asyncio.run(run_c(req, LocalTools()))["payload"]["schools"][0]
    assert all(o["loan_id"] != "MOE-STUDY-ABROAD" for o in s["loans"])
    assert any(x["loan_id"] == "MOE-STUDY-ABROAD" for x in s["loans_excluded"])
