"""Парсеры котировок USD/MYR по сайтам обменников.

Каждый парсер получает то, что вернул fetch (HTML, JSON-текст или видимый текст
страницы из браузера) и возвращает RawQuote. Нужен курс по крупным купюрам USD
(50/100), если сайт различает big/small.

Правило: BUY = обменник покупает USD у клиента (We Buy), SELL = продаёт (We Sell).
Колонки берём по заголовкам таблицы, а не по позиции — у Jalinan Duta, например,
порядок «We Sell | We Buy».
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import date
from typing import Callable

from bs4 import BeautifulSoup

from .util import ParseError, find_date, to_float


@dataclass
class RawQuote:
    buy: float | None
    sell: float | None
    updated: date | None = None  # дата обновления курса, если сайт её показывает


PARSERS: dict[str, Callable[[str], RawQuote]] = {}


def parser(name: str):
    def deco(fn):
        PARSERS[name] = fn
        return fn
    return deco


# ---------- общий разбор таблиц «We Buy / We Sell» ----------

_BUY_H = re.compile(r"\bwe\s*buy\b|^buy\b|\bbuying\b", re.I)
_SELL_H = re.compile(r"\bwe\s*sell\b|^sell\b|\bselling\b", re.I)


def _first(cells: list[str], rx: re.Pattern) -> int | None:
    for i, c in enumerate(cells):
        if rx.search(c):
            return i
    return None


def table_row(html: str, row_rx: str) -> tuple[str, str, list[str]]:
    """Ищет строку таблицы, подходящую под row_rx, и возвращает (buy, sell, все ячейки).

    Заголовок — первая строка таблицы, где есть и «buy», и «sell» в разных ячейках.
    """
    soup = BeautifulSoup(html, "lxml")
    rx = re.compile(row_rx, re.I)
    for table in soup.find_all("table"):
        header: tuple[int, int] | None = None
        thead = table.find("thead")
        if thead is not None:  # бывает <thead><th>..</th></thead> без <tr> (AntaraDuit)
            cells = [c.get_text(" ", strip=True) for c in thead.find_all("th")]
            bi, si = _first(cells, _BUY_H), _first(cells, _SELL_H)
            if bi is not None and si is not None and bi != si:
                header = (bi, si)
        for tr in table.find_all("tr"):
            cells = [c.get_text(" ", strip=True) for c in tr.find_all(["th", "td"], recursive=False)]
            if not cells:
                continue
            if header is None:
                bi, si = _first(cells, _BUY_H), _first(cells, _SELL_H)
                if bi is not None and si is not None and bi != si:
                    header = (bi, si)
                continue
            if rx.search(" | ".join(cells)) and len(cells) > max(header):
                return cells[header[0]], cells[header[1]], cells
    raise ParseError(f"строка /{row_rx}/ в таблице We Buy/We Sell не найдена")


def _quote(buy: str | None, sell: str | None, updated_text: str | None = None) -> RawQuote:
    q = RawQuote(to_float(buy), to_float(sell), find_date(updated_text))
    if q.buy is None and q.sell is None:
        raise ParseError("курс найден, но не распознан как число")
    return q


# ---------- сайты, отдающие готовый HTML ----------

@parser("antaraduit")
def antaraduit(html: str) -> RawQuote:
    buy, sell, cells = table_row(html, r"\bUSD\b.*US DOLLAR BIG")
    return _quote(buy, sell, " ".join(cells))


@parser("shedah")
def shedah(html: str) -> RawQuote:
    buy, sell, _ = table_row(html, r"\bUSD\b.*United States Dollar")
    return _quote(buy, sell)


@parser("klremit")
def klremit(html: str) -> RawQuote:
    buy, sell, cells = table_row(html, r"\|\s*USD\s*\|\s*US Dollar\b")
    return _quote(buy, sell, " ".join(cells))


@parser("rozmoney")
def rozmoney(html: str) -> RawQuote:
    buy, sell, cells = table_row(html, r"\bUSD-B\b")
    return _quote(buy, sell, " ".join(cells))


@parser("jalinanduta")
def jalinanduta(html: str) -> RawQuote:
    buy, sell, _ = table_row(html, r"\bUSD\b.*UNITED STATES DOLLAR")
    return _quote(buy, sell)


@parser("eglobex")
def eglobex(html: str) -> RawQuote:
    # Разметка битая (строки без <tr>), поэтому регэкспом. USB.jpg — крупные купюры.
    m = re.search(
        r"USB\.jpg[^>]*>\s*1 US Dollar\s*</td>\s*<td[^>]*\bbuy\b[^>]*>\s*([\d.]+)\s*</td>\s*<td[^>]*>\s*([\d.]+)",
        html, re.I)
    if not m:
        raise ParseError("строка '1 US Dollar' (USB) не найдена")
    return _quote(m[1], m[2])


@parser("mymoneymaster")
def mymoneymaster(html: str) -> RawQuote:
    soup = BeautifulSoup(html, "lxml")
    row = soup.select_one('tr[data-code="usd"]')
    if row is None:
        raise ParseError('tr[data-code="usd"] не найден')
    buy = row.select_one(".mmm-frb-rate-buy")
    sell = row.select_one(".mmm-frb-rate-sell")
    return _quote(buy and buy.get_text(), sell and sell.get_text())


@parser("wawasanilham")
def wawasanilham(body: str) -> RawQuote:
    # Ответ AJAX: {"table": "<tr>..</tr>..."}; колонки: Currency | Unit | We Buy | We Sell | Updated
    try:
        table = json.loads(body)["table"]
    except (ValueError, KeyError, TypeError) as e:
        raise ParseError(f"ожидался JSON с ключом table: {e}") from e
    soup = BeautifulSoup(f"<table>{table}</table>", "lxml")
    for tr in soup.find_all("tr"):
        cells = [c.get_text(" ", strip=True) for c in tr.find_all("td")]
        if cells and re.fullmatch(r"US DOLLAR", cells[0], re.I) and len(cells) >= 4:
            return _quote(cells[2], cells[3])
    raise ParseError("строка US DOLLAR не найдена")


# ---------- сайты, где курс рисует JS (парсим видимый текст из браузера) ----------

@parser("tajmuhabath")
def tajmuhabath(text: str) -> RawQuote:
    # «Flag Unit Code Currency We Buy We Sell Last Updated / 1 USD US DOLLAR 4.155 4.175 13-12-2026 ...»
    m = re.search(r"\bUSD\s+US DOLLAR\s+([\d.]+)\s+([\d.]+)\s+([\d-]{10})?", text)
    if not m:
        raise ParseError("строка 'USD US DOLLAR' не найдена")
    return _quote(m[1], m[2], m[3])


@parser("jagsmoney")
def jagsmoney(text: str) -> RawQuote:
    # «CURRENCY WE BUY WE SELL / 1 USD US DOLLAR 4.1630 4.1830»
    m = re.search(r"WE BUY\s+WE SELL.*?\bUSD\s+US DOLLAR\s+([\d.]+)\s+([\d.]+)", text, re.I | re.S)
    if not m:
        raise ParseError("таблица WE BUY / WE SELL со строкой USD не найдена")
    return _quote(m[1], m[2])


@parser("malikmaju")
def malikmaju(text: str) -> RawQuote:
    # бегущая строка «USD / 1 BUY 4.0630 SELL 4.0786» + «US Dollar Published 12 Nov 2026, 15:35»
    m = re.search(r"\bUSD\s*/\s*1\s*BUY\s*([\d.]+)\s*SELL\s*([\d.]+)", text)
    if not m:
        raise ParseError("'USD / 1 BUY .. SELL ..' не найдено")
    d = re.search(r"US Dollar\s+Published\s+([^\n]{0,40}?\d{4})", text)
    return _quote(m[1], m[2], d[1] if d else None)


@parser("maxmoney")
def maxmoney(text: str) -> RawQuote:
    # Публикуется только цена ПРОДАЖИ USD клиенту: «USD 1 = MYR 4.219». BUY оценивается позже.
    m = re.search(r"USD\s*1\s*=\s*MYR\s*([\d.]+)", text)
    if not m:
        raise ParseError("'USD 1 = MYR ..' не найдено")
    return _quote(None, m[1])


# ---------- ручной ввод (config/manual_rates.yaml) ----------

@parser("manual")
def manual(body: str) -> RawQuote:
    d = json.loads(body)
    num = lambda v: None if v is None else str(v)  # noqa: E731
    return _quote(num(d.get("buy")), num(d.get("sell")), str(d.get("date")))
