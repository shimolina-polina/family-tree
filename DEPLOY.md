# Публичное развёртывание «Корней»

Сервис — это один Node.js-процесс: он раздаёт собранный фронтенд из `dist/` и API `/api/*`, а данные хранит в `DATA_DIR/db.json`. Поэтому для публичного запуска нужны:

1. **Один инстанс** (не несколько реплик — файловая база не предназначена для параллельной записи из разных процессов).
2. **Постоянный диск/volume** для `DATA_DIR` (иначе данные пропадут при перезапуске/редеплое).
3. Переменные окружения:
   - `PUBLIC_URL=https://ваш-домен` — обязательно для корректного `redirect_uri` Яндекс OAuth;
   - `YANDEX_CLIENT_ID`, `YANDEX_CLIENT_SECRET` — если нужен вход через Яндекс;
   - `DATA_DIR=/data` — путь к постоянному диску;
   - `PORT` — обычно задаётся платформой автоматически.
4. В настройках OAuth-приложения Яндекса Callback URL: `https://ваш-домен/api/auth/yandex/callback`.

## Вариант 1. Docker на любом VPS (Timeweb, Selectel, Yandex Cloud, Hetzner и т.п.)

На сервере с Docker:

```bash
git clone <ваш-репозиторий> korni && cd korni
# или скопируйте папку проекта на сервер

docker build -t korni .
docker run -d --name korni --restart unless-stopped \
  -p 8787:8787 \
  -v korni_data:/data \
  -e PUBLIC_URL=https://ваш-домен \
  -e YANDEX_CLIENT_ID=... \
  -e YANDEX_CLIENT_SECRET=... \
  korni
```

Сверху поставьте reverse-proxy с HTTPS (Caddy — проще всего):

```caddyfile
ваш-домен {
    reverse_proxy 127.0.0.1:8787
}
```

## Вариант 2. Railway.app (быстро, без своего сервера)

1. Загрузите проект в GitHub и создайте проект в Railway из репозитория (или `railway up` из папки проекта).
2. Build Command: `npm run build`, Start Command: `npm start`.
3. Добавьте Volume и смонтируйте его в `/data`; задайте `DATA_DIR=/data`.
4. В Variables задайте `PUBLIC_URL=https://<домен>.up.railway.app`, `YANDEX_CLIENT_ID`, `YANDEX_CLIENT_SECRET`.
5. В Яндекс OAuth добавьте Callback URL: `https://<домен>.up.railway.app/api/auth/yandex/callback`.

## Вариант 3. Render.com

1. New → Web Service → подключите репозиторий (Docker или Node).
2. Build Command: `npm install && npm run build`; Start Command: `npm start`.
3. Добавьте Persistent Disk (например, `/var/data`) и переменную `DATA_DIR=/var/data`.
4. Переменные: `PUBLIC_URL=https://ваш-сервис.onrender.com`, `YANDEX_CLIENT_ID`, `YANDEX_CLIENT_SECRET`.
5. В Яндекс OAuth: `https://ваш-сервис.onrender.com/api/auth/yandex/callback`.

> Бесплатные тарифы Render/Railway могут засыпать или не давать постоянный диск — для сохранности данных проверьте условия тарифа.

## Вариант 4. Fly.io

```bash
fly launch --no-deploy
fly volumes create korni_data --size 1
# в fly.toml смонтируйте volume в /data и задайте DATA_DIR=/data
fly secrets set PUBLIC_URL=https://ваш-домен YANDEX_CLIENT_ID=... YANDEX_CLIENT_SECRET=...
fly deploy
```

## Проверка после деплоя

- `GET https://ваш-домен/api/health` → `{"ok":true,...}`
- регистрация/вход работают;
- данные сохраняются после перезапуска контейнера/сервиса (проверьте, что volume смонтирован);
- вход через Яндекс возвращает на `https://ваш-домен/`.

## Ограничения быстрого варианта

Файл `db.json` подходит для семейного сервиса на несколько комнат и десятки участников. Если нужны большие нагрузки, несколько инстансов и отказоустойчивость — файловое хранилище стоит заменить на PostgreSQL (плюс внешнее хранилище для фотографий) и вынести realtime-обновления в отдельный слой.
