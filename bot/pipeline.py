"""Сбор котировок: загрузка → парсинг → проверки → оценка недостающего курса → снимок."""
from __future__ import annotations

import logging
import os
import statistics
import time
from pathlib import Path
from typing import Any

import requests
import yaml

from . import fetch, unlock
from .parsers import PARSERS, RawQuote
from .util import now_myt

log = logging.getLogger("bot")

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config" / "exchangers.yaml"


def load_config(path: Path = CONFIG) -> dict:
    with open(path, encoding="utf-8") as f:
        cfg = yaml.safe_load(f)
    ids = [e["id"] for e in cfg["exchangers"]]
    if len(ids) != len(set(ids)):
        raise ValueError("в config/exchangers.yaml повторяются id")
    return cfg


def market_mid() -> dict | None:
    """Рыночный (межбанковский) курс USD/MYR — ориентир для проверки и для графиков сайта."""
    sources = [
        ("frankfurter.dev (ECB)", "https://api.frankfurter.dev/v1/latest?base=USD&symbols=MYR",
         lambda d: (d["rates"]["MYR"], d.get("date"))),
        ("open.er-api.com", "https://open.er-api.com/v6/latest/USD",
         lambda d: (d["rates"]["MYR"], (d.get("time_last_update_utc") or "")[:16])),
    ]
    for name, url, pick in sources:
        try:
            r = requests.get(url, timeout=20, headers={"User-Agent": "usd-myr-rates-bot"})
            r.raise_for_status()
            mid, day = pick(r.json())
            return {"mid": round(float(mid), 4), "source": name, "date": day}
        except Exception as e:  # noqa: BLE001
            log.warning("рыночный курс: %s недоступен: %s", name, e)
    return None


def _fetch(spec: dict, browser: fetch.Browser, via: list[str] | None = None) -> tuple[str, str | None]:
    """→ (тело, через какой сервис). Сайт не пустил (FetchError) → резервные сервисы (unlock).

    via — сразу через эти сервисы, минуя прямой заход (для проверки: --via).
    """
    kind = spec.get("type", "http")
    if kind not in ("http", "browser"):
        raise ValueError(f"неизвестный fetch.type: {kind}")
    render = kind == "browser"
    if via:
        if not unlock.supports(spec):
            raise fetch.FetchError("источник с POST/прогревом — через резервные сервисы не грузится")
        return unlock.get(spec, render, via)
    try:
        return (browser.text(spec) if render else fetch.http(spec)), None
    except fetch.FetchError as e:
        if not unlock.supports(spec) or not unlock.available():
            raise
        log.info("  %s: %s — пробую резервные сервисы", spec["url"], e)
        try:
            return unlock.get(spec, render)
        except fetch.FetchError as e2:
            raise fetch.FetchError(f"{e}; {e2}", e2.body or e.body) from e2


RETRY_DELAY = int(os.environ.get("RETRY_DELAY", "60"))  # пауза перед повтором упавших, сек


def _collect_one(ex: dict, browser: fetch.Browser, today, settings: dict, attempt: int,
                 via: list[str] | None = None) -> dict:
    row = {k: ex.get(k) for k in ("id", "name", "website", "maps_url")}
    row.update(branches=ex.get("branches") or [], buy=None, sell=None,
               buy_estimated=False, sell_estimated=False, updated=None, error=None, via=None)
    if not ex.get("enabled", True):
        row.update(status="disabled", error=ex.get("disabled_reason"))
        return row
    t0 = time.monotonic()
    body: str | None = None
    try:
        parse = PARSERS.get(ex.get("parser") or "")
        if parse is None:
            raise ValueError(f"нет парсера {ex.get('parser')!r}")
        body, row["via"] = _fetch(ex["fetch"], browser, via)
        q: RawQuote = parse(body)
        row.update(buy=q.buy, sell=q.sell, status="ok",
                   updated=q.updated.isoformat() if q.updated else None)
        if q.updated and (today - q.updated).days > settings.get("max_age_days", 7):
            row.update(status="stale", error=f"курс не обновлялся с {q.updated:%d.%m.%Y}")
    except Exception as e:  # noqa: BLE001 — один сломанный сайт не должен ронять прогон
        row.update(status="error", error=f"{type(e).__name__}: {e}")
        _dump(f"{ex['id']}.try{attempt}", body if body is not None else getattr(e, "body", None))
    log.info("%-14s %-8s buy=%s sell=%s %.1fs %s%s", ex["id"], row["status"], row["buy"],
             row["sell"], time.monotonic() - t0, f"[{row['via']}] " if row["via"] else "", row["error"] or "")
    return row


def collect(cfg: dict, only: set[str] | None = None, via: list[str] | None = None) -> dict[str, Any]:
    settings = cfg.get("settings", {})
    today = now_myt().date()
    browser = fetch.Browser()
    sources = [ex for ex in cfg["exchangers"] if not only or ex["id"] in only]
    try:
        rows = [_collect_one(ex, browser, today, settings, 1, via) for ex in sources]
        # Сайты иногда разово отдают ошибку или пустую страницу — упавшие пробуем ещё раз.
        failed = [i for i, r in enumerate(rows) if r["status"] == "error"]
        if failed:
            log.info("повтор через %d с для: %s", RETRY_DELAY, ", ".join(rows[i]["id"] for i in failed))
            time.sleep(RETRY_DELAY)
            for i in failed:
                rows[i] = _collect_one(sources[i], browser, today, settings, 2, via)
    finally:
        browser.close()

    market = market_mid()
    _validate(rows, market, settings)
    spread = _estimate(rows, settings)
    ok = sorted((r for r in rows if r["status"] == "ok"), key=lambda r: -r["buy"])
    rest = [r for r in rows if r["status"] != "ok"]
    return {
        "pair": "USD/MYR",
        "rate_meaning": "buy = exchanger buys USD cash from customer (customer gets MYR); sell = exchanger sells USD",
        "date": today.isoformat(),
        "generated_at": now_myt().isoformat(timespec="seconds"),
        "market": market,
        "spread_median": spread,
        "exchangers": ok + rest,
    }


def _dump(source_id: str, body: str | None) -> None:
    """При ошибке сохраняет, что отдал сайт, в $DEBUG_DIR (в Actions уходит в артефакт debug-pages)."""
    d = os.environ.get("DEBUG_DIR")
    if d and body:
        Path(d).mkdir(parents=True, exist_ok=True)
        (Path(d) / f"{source_id}.txt").write_text(body, encoding="utf-8")


def _validate(rows: list[dict], market: dict | None, settings: dict) -> None:
    """Отбраковка явно неверных значений: перепутанные колонки, чужая валюта, сдвиг запятой."""
    max_dev = settings.get("max_deviation_from_market", 0.05)
    ok = [r for r in rows if r["status"] == "ok"]
    if market:
        ref = market["mid"]
    else:
        vals = [r["buy"] for r in ok if r["buy"] is not None] or [r["sell"] for r in ok]
        ref = statistics.median(vals) if vals else None
    for r in ok:
        if r["buy"] is not None and r["sell"] is not None and r["buy"] > r["sell"]:
            r.update(status="rejected", error=f"buy {r['buy']} > sell {r['sell']}: колонки перепутаны?")
            continue
        val = r["buy"] if r["buy"] is not None else r["sell"]
        if ref and abs(val / ref - 1) > max_dev:
            r.update(status="rejected", error=f"{val} слишком далеко от ориентира {ref}")


def _estimate(rows: list[dict], settings: dict) -> float:
    """Если сайт публикует только один курс, второй оцениваем по медианному спреду остальных."""
    ok = [r for r in rows if r["status"] == "ok"]
    spreads = [(r["sell"] - r["buy"]) / r["sell"] for r in ok if r["buy"] and r["sell"]]
    spread = round(statistics.median(spreads), 5) if spreads else settings.get("default_spread", 0.012)
    for r in ok:
        if r["buy"] is None:
            r.update(buy=round(r["sell"] * (1 - spread), 4), buy_estimated=True)
        elif r["sell"] is None:
            r.update(sell=round(r["buy"] / (1 - spread), 4), sell_estimated=True)
    return spread
