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

Дальше всё само: каждый день в 03:05 UTC (11:05 по Малайзии, GitHub может опоздать
на 5–30 мин).

MerchanTrade и Suria Muhabat закрыты от ботов — их курс можно вписать руками в
[config/manual_rates.yaml](config/manual_rates.yaml) (учитывается только на указанную дату).

## Локально

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m playwright install chromium
.venv\Scripts\python -m pytest -q
.venv\Scripts\python -m bot --no-telegram --no-save
```
