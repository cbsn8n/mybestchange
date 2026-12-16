"""Пост в Telegram-канал."""
from __future__ import annotations

import html
import os
from datetime import date

import requests

FOOTER = ('<a href="https://t.me/omgexchange">OMYGUIDE</a> '
          '#обменвалюты #малайзия #usdtomyr #котировки')


def format_post(snapshot: dict) -> str | None:
    ok = [r for r in snapshot["exchangers"] if r["status"] == "ok"]
    if not ok:
        return None
    d = date.fromisoformat(snapshot["date"])
    lines = [f"<b>USD/MYR (BUY) — {d:%d.%m.%Y}</b>", ""]
    best = round(max(r["buy"] for r in ok), 4)
    for r in ok:  # уже отсортированы по buy, лучший сверху
        name = html.escape(r["name"])
        link = f'<a href="{html.escape(r["maps_url"], quote=True)}">{name}</a>' if r.get("maps_url") else name
        mark = "≈" if r["buy_estimated"] else ""
        line = f"{link}: {mark}{r['buy']:.4f}"
        # самый выгодный курс дня — жирным (при равенстве — все лидеры)
        lines.append(f"<b>{line}</b>" if round(r["buy"], 4) == best else line)
    if any(r["buy_estimated"] for r in ok):
        lines += ["", "≈ — расчётно: обменник публикует только курс продажи"]
    lines += ["", FOOTER]
    return "\n".join(lines)


def send(text: str) -> None:
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    chat_id = os.environ.get("TELEGRAM_CHAT_ID")
    if not token or not chat_id:
        raise RuntimeError("не заданы TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID")
    r = requests.post(
        f"https://api.telegram.org/bot{token}/sendMessage",
        json={"chat_id": chat_id, "text": text, "parse_mode": "HTML",
              "link_preview_options": {"is_disabled": True}},
        timeout=30,
    )
    data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if not data.get("ok"):
        # токен в URL — в текст ошибки его не выводим
        raise RuntimeError(f"Telegram ответил {r.status_code}: {data.get('description') or r.text[:200]}")
