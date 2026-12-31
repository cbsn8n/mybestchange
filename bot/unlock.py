"""Резервная загрузка через сервисы парсинга — когда сайт не пускает серверы GitHub.

С 29.12.2026 часть сайтов отдаёт серверам GitHub (адреса дата-центров) страницу проверки
«One moment, please… request is being verified» или HTTP 415, хотя из обычного интернета
открывается. Тогда страницу берём через внешний сервис. Подключены те, чей ключ задан
в переменных окружения (в Actions — секреты); порядок — UNLOCK_ORDER.

  firecrawl    FIRECRAWL_API_KEY                                          1000 кредитов/мес, 1–5 за страницу
  scrapingant  SCRAPINGANT_API_KEY                                        10000 кредитов/мес, 25–125 за страницу
  zenrows      ZENROWS_API_KEY                                            пробный период
  brightdata   BRIGHTDATA_API_KEY + BRIGHTDATA_ZONE (зона Web Unlocker)   5000 запросов/мес бесплатно

Ответ сервиса принимается, только если в нём нет страницы проверки и (для browser-источников)
есть regex `wait_for` — иначе пробуем следующий сервис.
"""
from __future__ import annotations

import logging
import os
import re
from typing import Callable

import requests
from bs4 import BeautifulSoup

from .fetch import FetchError, looks_blocked

log = logging.getLogger("bot")

TIMEOUT = 150  # рендеринг с прокси бывает долгим
RENDER_WAIT_MS = 6000
DEFAULT_ORDER = "firecrawl,scrapingant,zenrows,brightdata"  # brightdata — последним (решение владельца)


def _brightdata(url: str, render: bool) -> str:
    r = requests.post(
        "https://api.brightdata.com/request",
        headers={"Authorization": f"Bearer {os.environ['BRIGHTDATA_API_KEY']}"},
        json={"zone": os.environ["BRIGHTDATA_ZONE"], "url": url, "format": "raw"},
        timeout=TIMEOUT)
    r.raise_for_status()
    return r.text


def _firecrawl(url: str, render: bool) -> str:
    r = requests.post(
        "https://api.firecrawl.dev/v2/scrape",
        headers={"Authorization": f"Bearer {os.environ['FIRECRAWL_API_KEY']}"},
        json={"url": url, "formats": ["rawHtml"], "onlyMainContent": False, "proxy": "auto",
              "maxAge": 0, "storeInCache": False, "waitFor": RENDER_WAIT_MS if render else 0},
        timeout=TIMEOUT)
    r.raise_for_status()
    data = r.json().get("data") or {}
    html = data.get("rawHtml") or data.get("html")
    if not html:
        raise ValueError("пустой ответ")
    return html


def _scrapingant(url: str, render: bool) -> str:
    r = requests.get(
        "https://api.scrapingant.com/v2/general",
        headers={"x-api-key": os.environ["SCRAPINGANT_API_KEY"]},
        params={"url": url, "browser": str(render).lower(), "proxy_type": "residential"},
        timeout=TIMEOUT)
    r.raise_for_status()
    return r.text


def _zenrows(url: str, render: bool) -> str:
    params = {"apikey": os.environ["ZENROWS_API_KEY"], "url": url, "premium_proxy": "true"}
    if render:
        params.update(js_render="true", wait=str(RENDER_WAIT_MS))
    r = requests.get("https://api.zenrows.com/v1/", params=params, timeout=TIMEOUT)
    r.raise_for_status()
    return r.text


PROVIDERS: dict[str, tuple[tuple[str, ...], Callable[[str, bool], str]]] = {
    "brightdata": (("BRIGHTDATA_API_KEY", "BRIGHTDATA_ZONE"), _brightdata),
    "firecrawl": (("FIRECRAWL_API_KEY",), _firecrawl),
    "scrapingant": (("SCRAPINGANT_API_KEY",), _scrapingant),
    "zenrows": (("ZENROWS_API_KEY",), _zenrows),
}


def available() -> list[str]:
    """Сервисы, для которых заданы ключи, в порядке UNLOCK_ORDER."""
    order = [p.strip() for p in (os.environ.get("UNLOCK_ORDER") or DEFAULT_ORDER).split(",") if p.strip()]
    return [p for p in order if p in PROVIDERS and all(os.environ.get(k) for k in PROVIDERS[p][0])]


def supports(spec: dict) -> bool:
    """POST и прогрев сессии (cookies) через сервисы не повторить — такие источники без резерва."""
    return spec.get("method", "GET").upper() == "GET" and not spec.get("warmup")


def html_to_text(html: str) -> str:
    """Приближение innerText: видимый текст, блоки и ячейки — с новой строки."""
    soup = BeautifulSoup(html, "lxml")
    for tag in soup(["script", "style", "noscript", "template", "svg"]):
        tag.decompose()
    text = soup.get_text("\n")
    return "\n".join(line.strip() for line in text.splitlines() if line.strip())


def _scrub(msg: str) -> str:
    """Ключи могут попасть в текст ошибки (zenrows — в URL) — вырезаем."""
    for keys, _ in PROVIDERS.values():
        for k in keys:
            v = os.environ.get(k)
            if v and len(v) > 4:
                msg = msg.replace(v, "***")
    return msg


def get(spec: dict, render: bool, providers: list[str] | None = None) -> tuple[str, str]:
    """Загружает spec['url'] через первый сработавший сервис → (тело, имя сервиса).

    Для render=True тело — текст страницы (как innerText у Browser), иначе HTML.
    """
    names = providers if providers is not None else available()
    if not names:
        raise FetchError("резервные сервисы не подключены (нет ключей)")
    pattern = spec.get("wait_for")
    errors, last_body = [], None
    for name in names:
        if name not in PROVIDERS:
            errors.append(f"{name}: неизвестный сервис")
            continue
        try:
            html = PROVIDERS[name][1](spec["url"], render)
            last_body = html
            if looks_blocked(html):
                raise ValueError("сервис тоже получил страницу проверки")
            body = html_to_text(html) if render else html
            if pattern and not re.search(pattern, body if render else html_to_text(html), re.I):
                raise ValueError(f"на странице нет /{pattern}/")
            log.info("  %s: страница получена через %s", spec["url"], name)
            return body, name
        except Exception as e:  # noqa: BLE001 — сервис упал → следующий
            if isinstance(e, requests.HTTPError) and e.response is not None:
                msg = f"HTTP {e.response.status_code} {' '.join(e.response.text.split())[:150]}"
            else:
                msg = f"{type(e).__name__}: {e}"
            errors.append(_scrub(f"{name}: {msg}"))
    raise FetchError("резерв не помог — " + "; ".join(errors), last_body)
