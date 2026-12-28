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

## Vercel: можно ли задеплоить и как

**Целиком текущий сервис на Vercel задеплоить нельзя.** Причины:

- Vercel запускает код как serverless-функции: нет одного долгоживущего процесса и нет постоянного диска. Файл `server/data/db.json` в `/tmp` живёт только до перезапуска инстанса и не общий между запросами — комнаты, пользователи и история пропадут.
- Realtime-синхронизация через SSE (`/api/rooms/:id/events`) рассчитана на долгоживущее соединение; serverless-функции Vercel ограничены по времени.
- `server/index.mjs` — обычный `http.createServer`, его нельзя просто указать как точку входа Vercel.

### Вариант A (рекомендуется): фронтенд на Vercel, API — на Railway/Fly/Render/VPS

1. Поднимите бэкенд на Railway (или другом хосте с постоянным диском) по инструкции выше. Получите публичный домен API, например `korni-api.up.railway.app`.
2. В корне проекта создайте `vercel.json` (шаблон — `vercel.json.example`):
   ```json
   {
     "buildCommand": "npm run build",
     "outputDirectory": "dist",
     "rewrites": [
       { "source": "/api/:path*", "destination": "https://korni-api.up.railway.app/api/:path*" },
       { "source": "/(.*)", "destination": "/index.html" }
     ]
   }
   ```
3. На бэкенде задайте:
   ```env
   PUBLIC_URL=https://ваш-проект.vercel.app
   YANDEX_CLIENT_ID=...
   YANDEX_CLIENT_SECRET=...
   ```
4. В Яндекс OAuth добавьте Callback URL:
   ```text
   https://ваш-проект.vercel.app/api/auth/yandex/callback
   ```
5. Задеплойте фронтенд:
   ```bash
   npm i -g vercel
   vercel
   vercel --prod
   ```
   Или подключите репозиторий в панели Vercel (Framework Preset: Vite, Build Command: `npm run build`, Output Directory: `dist`).

> Проверьте live-обновления: SSE идёт через rewrite Vercel, и Vercel может буферизовать/обрывать долгие ответы. Если синхронизация между участниками не работает — надёжнее держать и фронтенд, и API на одном хосте с volume (Railway/VPS), а не разделять через Vercel.

### Вариант B: полностью на Vercel (требует переделки бэкенда)

Понадобится заменить файловое хранилище и SSE:

- пользователи/сессии/комнаты/история → Postgres (Neon, Supabase, Vercel Postgres);
- realtime → polling или внешний сервис (Supabase Realtime, Ably, Pusher);
- API переписать в serverless-функции (`/api/*`), долгие SSE-соединения убрать;
- для фотографий — объектное хранилище (Vercel Blob / S3) вместо base64 в дереве.

Это уже не «быстрый деплой», а отдельная миграция.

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

## Доступ AI-помощника к проду

На сервере задайте переменную `ADMIN_TOKEN` (длинный случайный токен). Она включает защищённые маршруты `/api/admin/*`, через которые AI-помощник может читать комнаты и вносить изменения в древо; каждое изменение попадает в историю с автором «AI-помощник».

Локально токен и адрес прода хранятся в `.env.prod` (файл в `.gitignore`):

```env
PROD_URL=https://ваш-домен.up.railway.app
ADMIN_TOKEN=...
```

Проверка и примеры:

```bash
npm run prod-admin -- rooms
npm run prod-admin -- get --room "Название комнаты"
npm run prod-admin -- add-person --room "Название комнаты" --name "Имя Фамилия" --relative "ФИО родственника" --relation child
```
