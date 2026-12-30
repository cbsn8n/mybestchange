"""Загрузка страниц: обычный HTTP и headless-браузер (Playwright) для JS-сайтов."""
from __future__ import annotations

import re
import time

import requests

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")
HEADERS = {"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"}
TIMEOUT = 30


# Страницы проверки на бота (хостинговые защиты, Cloudflare): вместо курсов — «подождите».
_BLOCK_RX = re.compile(
    r"<title>\s*(One moment, please|Just a moment|Attention Required)"
    r"|request is being verified", re.I)


def looks_blocked(text: str) -> bool:
    return bool(_BLOCK_RX.search(text[:20000]))


class FetchError(Exception):
    def __init__(self, msg: str, body: str | None = None):
        super().__init__(msg)
        self.body = body  # что сайт отдал на самом деле — для отладки (DEBUG_DIR)


def http(spec: dict) -> str:
    """spec: {url, method?=GET, warmup?=url} — warmup открывается тем же сеансом (cookies)."""
    method = spec.get("method", "GET").upper()
    last: Exception | None = None
    for attempt in range(3):
        try:
            with requests.Session() as s:
                s.headers.update(HEADERS)
                if spec.get("warmup"):
                    s.get(spec["warmup"], timeout=TIMEOUT)
                    s.headers.update({"Referer": spec["warmup"], "X-Requested-With": "XMLHttpRequest"})
                r = s.request(method, spec["url"], timeout=TIMEOUT)
            if looks_blocked(r.text):
                raise FetchError(f"сайт показал проверку на бота (HTTP {r.status_code})", r.text)
            if 400 <= r.status_code < 500:
                raise FetchError(f"HTTP {r.status_code} — сайт отказал в доступе", r.text)
            r.raise_for_status()
            if not r.encoding or r.encoding.lower() == "iso-8859-1":
                r.encoding = r.apparent_encoding
            return r.text
        except FetchError:
            raise
        except requests.RequestException as e:
            last = e
            time.sleep(3 * (attempt + 1))
    raise FetchError(f"{type(last).__name__}: {last}")


class Browser:
    """Один Chromium на весь прогон; поднимается лениво при первом browser-источнике."""

    def __init__(self) -> None:
        self._pw = None
        self._browser = None

    def text(self, spec: dict) -> str:
        """Открывает страницу, ждёт появления regex spec['wait_for'] в видимом тексте, отдаёт innerText."""
        if self._browser is None:
            from playwright.sync_api import sync_playwright
            self._pw = sync_playwright().start()
            self._browser = self._pw.chromium.launch()
        page = self._browser.new_page(locale="en-US")
        try:
            page.goto(spec["url"], wait_until="domcontentloaded", timeout=60_000)
            pattern = spec.get("wait_for")
            if pattern:
                re.compile(pattern)  # ошибка в конфиге — сразу
                try:
                    page.wait_for_function(
                        "p => new RegExp(p, 'i').test(document.body ? document.body.innerText : '')",
                        arg=pattern, timeout=45_000)
                except Exception as e:  # noqa: BLE001 — таймаут Playwright
                    try:
                        body = f"URL: {page.url}\n\n{page.inner_text('body')}\n\n----- HTML -----\n{page.content()}"
                    except Exception:  # noqa: BLE001
                        body = None
                    raise FetchError(f"за 45 с на странице не появилось /{pattern}/", body) from e
            return page.inner_text("body")
        finally:
            page.close()

    def close(self) -> None:
        if self._browser is not None:
            self._browser.close()
            self._pw.stop()
            self._browser = self._pw = None
