# USD/MYR — обменники Куала-Лумпура

Ежедневный пост с курсами покупки USD сетевыми обменниками KL в Telegram-канал
[OMYGUIDE](https://t.me/omgexchange) + сайт с картой и графиками (GitHub Pages).
Подробности устройства — в [AGENTS.md](AGENTS.md), бриф сайта — в [docs/SITE_BRIEF.md](docs/SITE_BRIEF.md).

## Развёртывание (один раз)

1. Создать **публичный** репозиторий на GitHub (Pages и неограниченные минуты Actions
   бесплатны только для публичных) и запушить код.
2. Settings → Secrets and variables → Actions → New repository secret:
   - `TELEGRAM_BOT_TOKEN` — токен бота;
   - `TELEGRAM_CHAT_ID` — id канала (вида `-100…`).
3. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
4. Actions → «Daily USD/MYR» → Run workflow (галку Telegram можно снять для пробы).

Дальше всё само. Расписание GitHub ненадёжно (бывает, пропускает запуски или опаздывает
на часы), поэтому основной запуск — внешний бесплатный будильник:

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
