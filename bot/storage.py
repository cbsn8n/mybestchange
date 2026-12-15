"""Данные для сайта: data/latest.json (снимок) и data/history.json (по дням, для графиков)."""
from __future__ import annotations

import json
from pathlib import Path

from .pipeline import ROOT

DATA = ROOT / "data"


def _write(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    tmp.replace(path)


def save(snapshot: dict, data_dir: Path = DATA) -> None:
    _write(data_dir / "latest.json", snapshot)

    hist_path = data_dir / "history.json"
    hist = json.loads(hist_path.read_text(encoding="utf-8")) if hist_path.exists() else {
        "pair": snapshot["pair"], "days": []}
    day = {
        "date": snapshot["date"],
        "market_mid": (snapshot.get("market") or {}).get("mid"),
        "quotes": {
            r["id"]: {"buy": r["buy"], "sell": r["sell"], **({"buy_estimated": True} if r["buy_estimated"] else {})}
            for r in snapshot["exchangers"] if r["status"] == "ok"
        },
    }
    # повторный запуск в тот же день перезаписывает день, а не дублирует
    days = sorted([d for d in hist["days"] if d["date"] != day["date"]] + [day], key=lambda d: d["date"])
    # один день — одна строка: компактно и читаемые git-диффы
    body = ",\n".join(json.dumps(d, ensure_ascii=False, separators=(",", ":")) for d in days)
    tmp = hist_path.with_suffix(".tmp")
    tmp.write_text(f'{{"pair":{json.dumps(hist["pair"])},"days":[\n{body}\n]}}\n', encoding="utf-8")
    tmp.replace(hist_path)


def last_post_date(data_dir: Path = DATA) -> str | None:
    """Дата (MYT, ISO) последнего успешно отправленного поста — защита от повторов за день."""
    p = data_dir / "last_post.json"
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8")).get("date")
    except ValueError:
        return None


def mark_posted(day: str, at: str, data_dir: Path = DATA) -> None:
    _write(data_dir / "last_post.json", {"date": day, "posted_at": at})
