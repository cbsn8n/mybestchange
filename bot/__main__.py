"""Запуск: python -m bot [--no-telegram] [--no-save] [--only id1,id2]

Код выхода: 0 — всё ок; 1 — ни одной котировки или Telegram не принял пост;
2 — пост ушёл, но часть источников сломана (виден как ошибка в GitHub Actions,
чтобы владелец получил письмо и поправил парсер).
"""
from __future__ import annotations

import argparse
import logging
import os
import sys

from . import storage, telegram
from .pipeline import collect, load_config


def _summary(snapshot: dict) -> str:
    out = [f"## USD/MYR {snapshot['date']}", ""]
    m = snapshot.get("market")
    if m:
        out.append(f"Рыночный mid: **{m['mid']}** ({m['source']}, {m['date']})\n")
    out += ["| Обменник | Статус | Buy | Sell | Обновлено | Ошибка |", "|---|---|---|---|---|---|"]
    for r in snapshot["exchangers"]:
        buy = (f"≈{r['buy']}" if r["buy_estimated"] else r["buy"]) if r["buy"] is not None else ""
        out.append(f"| {r['name']} | {r['status']} | {buy} | {r['sell'] or ''} | {r['updated'] or ''} | {r['error'] or ''} |")
    return "\n".join(out) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m bot")
    ap.add_argument("--no-telegram", action="store_true", help="не отправлять пост, только напечатать")
    ap.add_argument("--no-save", action="store_true", help="не писать data/*.json")
    ap.add_argument("--only", help="опросить только эти id через запятую")
    args = ap.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")

    snapshot = collect(load_config(), set(args.only.split(",")) if args.only else None)
    summary = _summary(snapshot)
    print(summary)
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as f:
            f.write(summary)

    if not args.no_save and not args.only:
        storage.save(snapshot)

    post = telegram.format_post(snapshot)
    if post is None:
        print("Ни одной котировки — пост не отправлен.", file=sys.stderr)
        return 1
    print(post)
    if not args.no_telegram:
        telegram.send(post)
        print("Отправлено в Telegram.")

    broken = [r["name"] for r in snapshot["exchangers"] if r["status"] in ("error", "rejected")]
    if broken:
        print(f"Сломаны источники: {', '.join(broken)}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
