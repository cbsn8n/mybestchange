# USD/MYR — обменники Куала-Лумпура

Ежедневный пост с курсами покупки USD сетевыми обменниками KL в Telegram-канал
[OMYGUIDE](https://t.me/omgexchange) + сайт с картой и графиками (GitHub Pages).
Подробности устройства — в [AGENTS.md](AGENTS.md), бриф сайта — в [docs/SITE_BRIEF.md](docs/SITE_BRIEF.md).

## Развёртывание (один раз)

1. Создать **публичный** репозиторий на GitHub (Pages и неограниченные минуты Actions
   бесплатны только для публичных) и запушить код.
2. Settings → Secrets and variables → Actions → New repository secret:
   - `TELEGRAM_BOT_TOKEN` — токен бота;
   - `TELEGRAM_CHAT_ID` — id канала (вида `-100…`);
   - по желанию — ключи резервных сервисов на случай, если сайт обменника не пускает серверы
     GitHub (см. ниже).
3. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
4. Actions → «Daily USD/MYR» → Run workflow (галку Telegram можно снять для пробы).

Дальше всё само. Расписание GitHub ненадёжно (бывает, пропускает запуски или опаздывает
на часы), поэтому основной запуск — внешний бесплатный будильник:

### Резервные сервисы парсинга

Часть сайтов обменников иногда не пускает серверы GitHub: показывает проверку «One moment,
please…» вместо курсов. Тогда бот берёт страницу через сервис парсинга — по очереди те, чей ключ
задан (`bot/unlock.py`). Хватает одного; несколько — на случай, если у одного кончился лимит.

| Сервис | Секреты | Бесплатно |
|---|---|---|
| [Firecrawl](https://www.firecrawl.dev/) | `FIRECRAWL_API_KEY` | 1000 кредитов/мес (1–5 за страницу) |
| [ScrapingAnt](https://scrapingant.com/) | `SCRAPINGANT_API_KEY` | 10 000 кредитов/мес (25–125 за страницу) |
| [ZenRows](https://www.zenrows.com/) | `ZENROWS_API_KEY` | пробный период |
| [Bright Data](https://brightdata.com/products/web-unlocker) (Web Unlocker) | `BRIGHTDATA_API_KEY`, `BRIGHTDATA_ZONE` — имя зоны Web Unlocker | 5000 запросов/мес |

Лимиты — по сайтам сервисов на 30.12.2026, проверяйте там. Нужно около 6–12 страниц в день,
и только в дни, когда сайты не пускают. Порядок — переменная `UNLOCK_ORDER` (Settings → Variables),
по умолчанию `firecrawl,scrapingant,zenrows,brightdata`. Проверить ключ локально: положить его в `.env` и запустить
`python -m bot --force --only tajmuhabath,shedah --via firecrawl` (в канал не постит, данные не пишет).

### Точный запуск через cron-job.org

1. GitHub (аккаунт cbsn8n) → Settings → Developer settings → Personal access tokens →
   **Fine-grained tokens** → Generate new token: Repository access — Only select repositories →
   `cbsn8n/mybestchange`; Permissions → Repository → **Actions: Read and write** (остальное не
   трогать); срок — максимальный, пометить в календаре продление.
2. https://cron-job.org → бесплатная регистрация → Create cronjob:
   - URL: `https://api.github.com/repos/cbsn8n/mybestchange/actions/workflows/daily.yml/dispatches`
   - Schedule: каждый день в **11:05**, часовой пояс **Asia/Kuala_Lumpur**
   - Advanced → Request method **POST**; Headers:
     `Authorization: Bearer <токен из п.1>`, `Accept: application/vnd.github+json`,
     `X-GitHub-Api-Version: 2022-11-28`, `Content-Type: application/json`
   - Request body: `{"ref":"main","inputs":{"telegram":"true"}}`
   - «Test run» должен вернуть **204** и запустить «Daily USD/MYR» в Actions.

Запасной запуск GitHub — 11:35 MYT. Бот публикует только с 10:30 до 15:00 MYT и не больше
одного поста в день, так что опоздавший или повторный запуск ничего не испортит.
Ручной запуск вне окна:

```powershell
gh workflow run daily.yml --repo cbsn8n/mybestchange -f force=true
```

## Локально

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m playwright install chromium
.venv\Scripts\python -m pytest -q
.venv\Scripts\python -m bot --no-telegram --no-save
```
