"""Парсеры на сохранённых копиях страниц (снято 14.12.2026).

Если сайт поменял вёрстку: сохраните свежую копию в tests/fixtures/<id>.<ext>
(для browser-источников — видимый текст страницы), поправьте парсер и ожидания ниже.
"""
from datetime import date, timedelta
from pathlib import Path

import pytest

from bot.parsers import PARSERS
from bot.pipeline import _estimate, _validate, load_config
from bot.telegram import format_post
from bot.util import ParseError, find_date

FIX = Path(__file__).parent / "fixtures"

# id: (файл, buy, sell, дата обновления или None)
CASES = {
    "antaraduit": ("antaraduit.html", 4.07, 4.18, date(2026, 12, 13)),
    "shedah": ("shedah.html", 4.135, 4.19, None),
    "klremit": ("klremit.html", 4.13, 4.18, date(2026, 12, 13)),
    "rozmoney": ("rozmoney.html", 4.09, 4.18, date(2026, 12, 11)),
    "eglobex": ("eglobex.html", 4.14, 4.175, None),
    "jalinanduta": ("jalinanduta.html", 4.13, 4.18, None),  # колонки «We Sell | We Buy»
    "mymoneymaster": ("mymoneymaster.html", 4.155, 4.176, None),
    "wawasanilham": ("wawasanilham.json", 4.10, 4.20, None),
    "tajmuhabath": ("tajmuhabath.txt", 4.155, 4.175, date(2026, 12, 13)),
    "jagsmoney": ("jagsmoney.txt", 4.163, 4.183, None),
    "malikmaju": ("malikmaju.txt", 4.063, 4.0786, date(2026, 11, 12)),
}


@pytest.mark.parametrize("pid", CASES)
def test_parser(pid):
    fname, buy, sell, updated = CASES[pid]
    q = PARSERS[pid]((FIX / fname).read_text(encoding="utf-8", errors="ignore"))
    assert (q.buy, q.sell, q.updated) == (buy, sell, updated)
    assert q.buy < q.sell


def test_every_enabled_source_has_parser_and_fixture():
    for ex in load_config()["exchangers"]:
        if ex.get("enabled", True) and ex["fetch"]["type"] != "manual":
            assert ex["parser"] in PARSERS, ex["id"]
            assert ex["parser"] in CASES, f"нет теста для {ex['id']}"


def test_maxmoney_sell_only():
    q = PARSERS["maxmoney"]("You Get USD ... USD 1 = MYR 4.219 ...")
    assert (q.buy, q.sell) == (None, 4.219)


def test_parser_raises_on_garbage():
    with pytest.raises(ParseError):
        PARSERS["klremit"]("<html><body>maintenance</body></html>")


@pytest.mark.parametrize("text,expected", [
    ("13-12-2026 10:41:21 AM", date(2026, 12, 13)),
    ("2026-12-11 10:27:51", date(2026, 12, 11)),
    ("12 Nov 2026, 15:35 MYT", date(2026, 11, 12)),
    ("at 10:35 AM", None),
])
def test_find_date(text, expected):
    assert find_date(text) == expected


def _row(i, buy, sell, status="ok"):
    return {"id": i, "name": i, "maps_url": f"https://maps.example/{i}", "buy": buy, "sell": sell,
            "status": status, "buy_estimated": False, "sell_estimated": False, "error": None}


def test_validate_and_estimate():
    rows = [_row("a", 4.10, 4.15), _row("b", 4.12, 4.16), _row("swapped", 4.20, 4.10),
            _row("wrong_ccy", 3.15, 3.20), _row("sell_only", None, 4.18)]
    _validate(rows, {"mid": 4.15}, {"max_deviation_from_market": 0.04})
    st = {r["id"]: r["status"] for r in rows}
    assert st == {"a": "ok", "b": "ok", "swapped": "rejected", "wrong_ccy": "rejected", "sell_only": "ok"}
    spread = _estimate(rows, {})
    est = next(r for r in rows if r["id"] == "sell_only")
    assert est["buy_estimated"] and est["buy"] == round(4.18 * (1 - spread), 4)


def test_format_post():
    snap = {"date": "2026-12-14", "exchangers": [_row("A&B", 4.1, 4.15), _row("x", None, None, "error")]}
    snap["exchangers"][0]["buy_estimated"] = True
    post = format_post(snap)
    assert post.startswith("USD/MYR (BUY) — 14.12.2026")
    assert '<a href="https://maps.example/A&amp;B">A&amp;B</a>: ≈4.1000' in post
    assert "x" not in post.split("\n")[3:-2]
    assert format_post({"date": "2026-12-14", "exchangers": []}) is None


def test_manual_source(monkeypatch):
    import bot.pipeline as pl
    from bot.util import now_myt
    today = now_myt().date()
    cfg = {"settings": {}, "exchangers": [
        {"id": "m1", "name": "M1", "fetch": {"type": "manual"}, "parser": "manual"},
        {"id": "m2", "name": "M2", "fetch": {"type": "manual"}, "parser": "manual"},
        {"id": "m3", "name": "M3", "fetch": {"type": "manual"}, "parser": "manual"},
    ]}
    monkeypatch.setattr(pl, "load_manual", lambda: {
        "m1": {"date": today, "buy": 4.12, "sell": 4.17},
        "m2": {"date": today - timedelta(days=1), "buy": 4.12, "sell": 4.17},  # вчерашний — не берём
        "m3": {"date": today, "buy": None, "sell": 4.18},                       # только sell — оценка
    })
    monkeypatch.setattr(pl, "market_mid", lambda: {"mid": 4.15, "source": "test", "date": None})
    snap = pl.collect(cfg)
    by = {r["id"]: r for r in snap["exchangers"]}
    assert (by["m1"]["status"], by["m1"]["buy"]) == ("ok", 4.12)
    assert by["m2"]["status"] == "skipped"
    assert by["m3"]["status"] == "ok" and by["m3"]["buy_estimated"]
