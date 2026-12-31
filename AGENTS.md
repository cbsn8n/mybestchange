# USD/MYR rates bot + site

Ежедневно в ≈11:05 MYT собирает с сайтов сетевых обменников Куала-Лумпура курс USD/MYR,
публикует пост в Telegram-канал и обновляет статический сайт. Всё бесплатно и в одном
месте: **GitHub Actions** (cron, Python, Playwright) + **GitHub Pages** (сайт + JSON-данные),
история курсов хранится в репозитории (`data/`).

## Ключевое правило предметной области

В посте и рейтинге — курс **BUY**: обменник *покупает* у клиента наличные USD (клиент сдаёт
доллары, получает MYR). Больше = выгоднее. Заголовок поста «USD/MYR (BUY)». SELL хранится для
графиков и для оценки BUY, если сайт публикует только один курс (тогда BUY = SELL × (1 − медианный
спред остальных), в посте помечается «≈»). Берём крупные купюры (USD big, 50/100).
Ошибка старого бота (Pipedream, до 12.2026): у части сайтов брал SELL вместо BUY.

## Устройство

- `config/exchangers.yaml` — источники (≤20, только сетевые обменники): ссылка Google Maps,
  как загружать (`http` / `browser`), имя парсера, `enabled`, филиалы для карты.
- `bot/fetch.py` — HTTP (requests, браузерный UA, ретраи) и `Browser` (Playwright Chromium,
  ждёт regex `wait_for` в видимом тексте, отдаёт innerText).
- `bot/parsers.py` — по функции на сайт; колонки берутся **по заголовкам** We Buy/We Sell
  (`table_row`), не по позиции.
- `bot/pipeline.py` — сбор, проверки (buy>sell → rejected; отклонение >5% от рыночного mid →
  rejected; дата курса старше `max_age_days` → stale), оценка недостающего курса.
- `bot/storage.py` — `data/latest.json` (снимок) и `data/history.json` (день = строка).
- `bot/telegram.py` — пост (HTML, название = ссылка на Google Maps).
- Запуск: внешний будильник cron-job.org → `workflow_dispatch` в 11:05 MYT (основной);
  cron GitHub `35 3 * * *` (11:35 MYT) — запасной. Бот без `--force` работает только в окне
  10:30–15:00 MYT и постит не больше раза в день (`data/last_post.json`).
- `.github/workflows/daily.yml` — тесты → `python -m bot` → коммит `data/`
  → вызов `pages.yml`. `pages.yml` — сборка `site/` + `data/` в Pages.
- `site/` — сейчас заглушка; полноценный сайт по `docs/SITE_BRIEF.md`.
- `bot/unlock.py` — резерв: сайт не пустил (FetchError: страница проверки, 4xx, таймаут) →
  сервисы парсинга по очереди `UNLOCK_ORDER` (по умолчанию firecrawl,scrapingant,zenrows,brightdata),
  только с заданными ключами; ответ принимается, если нет страницы проверки и есть `wait_for`.
  Через какой сервис взят курс — поле `via` в снимке и колонка «Через» в Summary. Источники с POST
  или `warmup` (Wawasan) через резерв не идут.
- Секреты в GitHub: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`; резерв — `BRIGHTDATA_API_KEY` +
  `BRIGHTDATA_ZONE`, `FIRECRAWL_API_KEY`, `SCRAPINGANT_API_KEY`, `ZENROWS_API_KEY` (любые из них).
  Локально — в `.env` (в `.gitignore`). В репозиторий не коммитить
  (`prompts.txt` с токеном в `.gitignore`).

## Команды

```powershell
.venv\Scripts\python -m pytest -q                        # парсеры на сохранённых страницах
.venv\Scripts\python -m bot --no-telegram --no-save      # живой прогон, только печать
.venv\Scripts\python -m bot --no-telegram --only jagsmoney,tajmuhabath
.venv\Scripts\python -m bot --force --only tajmuhabath,shedah --via firecrawl   # проверить ключ сервиса
```
Коды выхода: 0 ок; 1 нет котировок / Telegram отказал; 2 пост ушёл, но часть источников сломана
(в Actions прогон красный → письмо владельцу, таблица причин в Summary).

## Как чинить отвалившийся источник

1. `python -m bot --no-telegram --no-save --only <id>` — смотреть ошибку.
   В Actions ответы сайтов при ошибках лежат в артефакте прогона `debug-pages`
   (`<id>.try1.txt`, `<id>.try2.txt`). Упавшие источники повторяются через 60 с (`RETRY_DELAY`).
2. Сохранить свежую страницу в `tests/fixtures/<id>.html` (для browser — innerText в `.txt`),
   поправить парсер и ожидания в `tests/test_parsers.py`, `pytest`.
3. Если сайт ушёл на JS — `fetch.type: browser` + `wait_for`.

## Грабли (проверено 14.12.2026)

- Защита от ботов (решение владельца 30.12.2026): если сайт не пускает серверы GitHub, страница
  берётся через сервисы парсинга (`bot/unlock.py`: Bright Data, Firecrawl, ScrapingAnt, ZenRows —
  какие подключены ключами). С 29.12.2026 Taj Muhabath, Shedah, Jalinan Duta, Roz, AntaraDuit,
  Malik Maju отдают серверам GitHub «One moment, please… request is being verified» (или 415),
  из обычного интернета открываются. MerchanTrade и Suria Muhabat (Cloudflare) владелец ранее
  решил не добавлять — через резерв не пробовали.
- Не использовать ключи/пароли, зашитые во фронтенд сайтов (MaxMoney api-key, Taj Muhabath
  rateboard) — вместо этого рендерить страницу в браузере как посетитель.
- Признаки страницы проверки — `fetch.looks_blocked`: только `<title>` и «request is being verified».
  Не добавлять `challenge-platform`/`cf-chl-`: Cloudflare вставляет их и в обычные страницы (MyMoneyMaster).
- Страница от сервиса — HTML; для browser-источников парсер получает `unlock.html_to_text`, а в HTML
  бывает скрытый текст, которого нет в innerText (Malik Maju: «MYR per 1 USD» перед «Published»).
  Регэкспы browser-парсеров проверять на обоих вариантах (`tests/fixtures/<id>.rendered.html`).
- MaxMoney публикует только SELL, и виджет сейчас не рендерится даже в обычном браузере — выключен,
  парсер (SELL → оценка BUY) готов.
- Порог отсева по рынку — 5% (`max_deviation_from_market`); при 4% 31.12.2026 отсекался настоящий
  курс AntaraDuit (buy 4.00 при рынке 4.18, широкий спред в праздники).
- Malik Maju: курсы на сайте от 12.11.2026 — автоматически отсеивается как stale.
- LuLu Money показывает только курс для переводов (MYR→USD, buy=sell) — не добавлен.
  Golden KL Union — только переводы. AsiaPac/EZ Money — нет курсов на сайте.
- Jalinan Duta: порядок колонок «We Sell | We Buy». AntaraDuit: `<thead>` без `<tr>`.
  E-Globex: строки таблицы без `<tr>` (регэксп). Wawasan: ModSecurity режет простой UA, курс —
  AJAX `getRateHistory/1` после захода на /home.
- Jags Money переехал на jags.ai (Next.js, нужен browser).
- С серверов GitHub сайты изредка разово отдают ошибку (было 14.12.2026: 415, пустые таблицы,
  таймауты browser) — следующий прогон прошёл чисто. Поэтому есть повтор; не спешить чинить парсер
  по одному красному прогону — смотреть `debug-pages`.
- Telegram: id канала только с префиксом `-100` (`-1003182628090`), иначе «chat not found».
- Обменники обновляют курс около 10:25–10:45 MYT; в 09:00 часть показывала вчерашний — поэтому запуск в 11:05.
- Cron GitHub ненадёжен: 14–15.12.2026 пропустил два запуска и выполнил один с опозданием 16 ч
  (ночной пост) — поэтому внешний будильник + окно публикации. Ручной запуск вне окна —
  `gh workflow run daily.yml --repo cbsn8n/mybestchange -f force=true`.
- Ещё про cron GitHub: плановые workflow отключаются через 60 дней без активности
  в репо — ежедневный коммит `data/` это предотвращает.
