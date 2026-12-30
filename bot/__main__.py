"""Запуск: python -m bot [--no-telegram] [--no-save] [--only id1,id2] [--force] [--via сервис]

Ключи резервных сервисов (bot/unlock.py) берутся из окружения; локально — из файла .env
(KEY=VALUE, в репозиторий не коммитится).

Защита от кривого расписания: без --force бот работает только в окне POST_WINDOW по
Малайзии (вне окна — ничего не собирает и не пишет, код 0) и публикует не больше
одного поста в день (отметка в data/last_post.json).

Код выхода: 0 — всё ок; 1 — ни одной котировки или Telegram не принял пост;
2 — пост ушёл, но часть источников сломана (виден как ошибка в GitHub Actions,
чтобы владелец получил письмо и поправил парсер).
"""
from __future__ import annotations

import argparse
import logging
import os
import sys
from datetime import time

from . import storage, telegram
from .pipeline import collect, load_config
from .util import now_myt

# Обменники обновляют курсы ~10:25–10:45 MYT; позже 15:00 — значит, запуск сильно опоздал.
POST_WINDOW = (time(10, 30), time(15, 0))


def in_post_window(t: time) -> bool:
    return POST_WINDOW[0] <= t <= POST_WINDOW[1]


def _note(text: str) -> None:
    print(text)
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as f:
            f.write(text + "\n")


def _summary(snapshot: dict) -> str:
    out = [f"## USD/MYR {snapshot['date']}", ""]
    m = snapshot.get("market")
    if m:
        out.append(f"Рыночный mid: **{m['mid']}** ({m['source']}, {m['date']})\n")
    out += ["| Обменник | Статус | Buy | Sell | Обновлено | Через | Ошибка |", "|---|---|---|---|---|---|---|"]
    for r in snapshot["exchangers"]:
        buy = (f"≈{r['buy']}" if r["buy_estimated"] else r["buy"]) if r["buy"] is not None else ""
        out.append(f"| {r['name']} | {r['status']} | {buy} | {r['sell'] or ''} | {r['updated'] or ''} | {r.get('via') or ''} | {r['error'] or ''} |")
    return "\n".join(out) + "\n"


def _load_dotenv(path: str = ".env") -> None:
    """Локальный запуск: KEY=VALUE из .env, не перекрывая уже заданные переменные."""
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            key, sep, value = line.strip().partition("=")
            if sep and key and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m bot")
    ap.add_argument("--no-telegram", action="store_true", help="не отправлять пост, только напечатать")
    ap.add_argument("--no-save", action="store_true", help="не писать data/*.json")
    ap.add_argument("--only", help="опросить только эти id через запятую")
    ap.add_argument("--force", action="store_true",
                    help="игнорировать окно публикации и отметку «сегодня уже постили»")
    ap.add_argument("--via", help="грузить сразу через эти резервные сервисы (через запятую), "
                                  "минуя прямой заход — проверка ключей; данные не пишутся")
    args = ap.parse_args(argv)
    _load_dotenv()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")

    now = now_myt()
    if not args.force and not in_post_window(now.time()):
        _note(f"Сейчас {now:%H:%M} MYT — вне окна {POST_WINDOW[0]:%H:%M}–{POST_WINDOW[1]:%H:%M}: "
              "ничего не делаю (запуск опоздал или пришёл не вовремя). Для ручного запуска — --force.")
        return 0

    via = [v.strip() for v in args.via.split(",") if v.strip()] if args.via else None
    if via:
        args.no_telegram = True  # проверочный прогон — в канал не постим
    snapshot = collect(load_config(), set(args.only.split(",")) if args.only else None, via)
    summary = _summary(snapshot)
    print(summary)
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as f:
            f.write(summary)

    if not args.no_save and not args.only and not via:
        storage.save(snapshot)

    post = telegram.format_post(snapshot)
    if post is None:
        print("Ни одной котировки — пост не отправлен.", file=sys.stderr)
        return 1
    print(post)
    if not args.no_telegram:
        if not args.force and storage.last_post_date() == snapshot["date"]:
            _note(f"Пост за {snapshot['date']} уже отправлен — повторно не публикую (для повтора — --force).")
        else:
            telegram.send(post)
            print("Отправлено в Telegram.")
            if not args.no_save:
                storage.mark_posted(snapshot["date"], now_myt().isoformat(timespec="seconds"))

    broken = [r["name"] for r in snapshot["exchangers"] if r["status"] in ("error", "rejected")]
    if broken:
        print(f"Сломаны источники: {', '.join(broken)}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
