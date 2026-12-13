"""Мелкие помощники: числа, даты, часовой пояс Малайзии."""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone

# В Малайзии нет перехода на летнее время: UTC+8 круглый год.
MYT = timezone(timedelta(hours=8), "MYT")

_NUM = re.compile(r"\d+(?:\.\d+)?")


class ParseError(Exception):
    """Не удалось найти курс в ответе сайта."""


def now_myt() -> datetime:
    return datetime.now(MYT)


def to_float(text: str | None) -> float | None:
    if text is None:
        return None
    m = _NUM.search(text.replace(",", "."))
    return float(m.group()) if m else None


_MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def find_date(text: str | None) -> date | None:
    """Достаёт дату из строк вида '2026-12-11 10:27', '13-12-2026 10:41 AM', '12 Nov 2026, 15:35'."""
    if not text:
        return None
    try:
        if m := re.search(r"(\d{4})-(\d{1,2})-(\d{1,2})", text):
            return date(int(m[1]), int(m[2]), int(m[3]))
        if m := re.search(r"(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})", text):
            return date(int(m[3]), int(m[2]), int(m[1]))
        if m := re.search(r"(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})", text):
            month = _MONTHS.get(m[2].lower())
            if month:
                return date(int(m[3]), month, int(m[1]))
    except ValueError:
        return None
    return None
