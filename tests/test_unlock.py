"""Резервная загрузка через сервисы парсинга (bot/unlock.py) — без сети, сервисы подменены."""
from datetime import date
from pathlib import Path

import pytest

from bot import fetch, pipeline, unlock
from bot.parsers import PARSERS

FIX = Path(__file__).parent / "fixtures"
BLOCKED = (FIX / "blocked.onemoment.html").read_text(encoding="utf-8")  # снято 30.12.2026 в Actions
KEYS = [k for keys, _ in unlock.PROVIDERS.values() for k in keys] + ["UNLOCK_ORDER"]


@pytest.fixture(autouse=True)
def no_keys(monkeypatch):
    for k in KEYS:
        monkeypatch.delenv(k, raising=False)


def fake(monkeypatch, **impl):
    """Подменяет реализации сервисов: name=функция(url, render) → html."""
    for name, fn in impl.items():
        keys, _ = unlock.PROVIDERS[name]
        monkeypatch.setitem(unlock.PROVIDERS, name, (keys, fn))
        for k in keys:
            monkeypatch.setenv(k, f"secret-{name}-{k}")


def test_looks_blocked():
    assert fetch.looks_blocked(BLOCKED)
    for f in FIX.iterdir():
        if f.name != BLOCKED and not f.name.startswith("blocked."):
            assert not fetch.looks_blocked(f.read_text(encoding="utf-8", errors="replace")), f.name


# Страницы, отрендеренные сервисом, приходят HTML'ом — парсер browser-источников получает html_to_text.
@pytest.mark.parametrize("pid,buy,sell,updated", [
    ("tajmuhabath", 4.105, 4.15, date(2026, 12, 30)),
    ("jagsmoney", 4.12, 4.14, None),
    ("malikmaju", 4.063, 4.0786, date(2026, 11, 12)),  # дата нужна, иначе старый курс прошёл бы как свежий
])
def test_rendered_html_parses(pid, buy, sell, updated):
    q = PARSERS[pid](unlock.html_to_text((FIX / f"{pid}.rendered.html").read_text(encoding="utf-8")))
    assert (q.buy, q.sell, q.updated) == (buy, sell, updated)


def test_available_needs_keys_and_keeps_order(monkeypatch):
    assert unlock.available() == []
    monkeypatch.setenv("BRIGHTDATA_API_KEY", "x")  # без BRIGHTDATA_ZONE — не считается
    monkeypatch.setenv("ZENROWS_API_KEY", "x")
    monkeypatch.setenv("FIRECRAWL_API_KEY", "x")
    assert unlock.available() == ["firecrawl", "zenrows"]
    monkeypatch.setenv("BRIGHTDATA_ZONE", "z")
    assert unlock.available() == ["firecrawl", "zenrows", "brightdata"]  # brightdata — последним
    monkeypatch.delenv("BRIGHTDATA_ZONE")
    monkeypatch.setenv("UNLOCK_ORDER", "")  # в Actions незаданная vars.UNLOCK_ORDER приходит пустой
    assert unlock.available() == ["firecrawl", "zenrows"]
    monkeypatch.setenv("UNLOCK_ORDER", "zenrows,firecrawl")
    assert unlock.available() == ["zenrows", "firecrawl"]


def test_get_skips_blocked_and_wrong_pages(monkeypatch):
    calls = []

    def blocked(url, render):
        calls.append("firecrawl")
        return BLOCKED

    def no_rates(url, render):
        calls.append("scrapingant")
        return "<html><body>Welcome</body></html>"

    def good(url, render):
        calls.append("zenrows")
        return "<html><body><table><tr><td>USD US DOLLAR</td><td>4.1</td></tr></table></body></html>"

    fake(monkeypatch, firecrawl=blocked, scrapingant=no_rates, zenrows=good, brightdata=no_rates)
    body, via = unlock.get({"url": "https://x", "wait_for": r"US DOLLAR\s+\d"}, render=True)
    assert via == "zenrows" and calls == ["firecrawl", "scrapingant", "zenrows"]
    assert body == "USD US DOLLAR\n4.1"  # render → текст, как innerText


def test_get_all_fail_hides_keys(monkeypatch):
    def leak(url, render):
        raise RuntimeError("bad url https://api?apikey=secret-zenrows-ZENROWS_API_KEY")

    fake(monkeypatch, zenrows=leak)
    with pytest.raises(fetch.FetchError) as e:
        unlock.get({"url": "https://x"}, render=False)
    assert "secret" not in str(e.value) and "zenrows" in str(e.value)


def test_pipeline_falls_back_when_site_blocks(monkeypatch):
    def blocked_http(spec):
        raise fetch.FetchError("сайт показал проверку на бота (HTTP 200)", BLOCKED)

    monkeypatch.setattr(fetch, "http", blocked_http)
    spec = {"type": "http", "url": "https://x"}
    with pytest.raises(fetch.FetchError):  # ключей нет — исходная ошибка
        pipeline._fetch(spec, None)

    fake(monkeypatch, firecrawl=lambda url, render: "<p>rates</p>")
    assert pipeline._fetch(spec, None) == ("<p>rates</p>", "firecrawl")
    # POST/прогрев сессии сервисы не повторят — без резерва
    with pytest.raises(fetch.FetchError):
        pipeline._fetch({**spec, "warmup": "https://x/home"}, None)
