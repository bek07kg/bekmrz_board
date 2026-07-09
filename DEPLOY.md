# Деплой Bekmrz Board (Vercel + Supabase)

Фронтенд — на **Vercel**, база и авторизация — на **Supabase**. Данные хранятся
как один JSON на пользователя и синхронизируются между устройствами.

---

## 1. Supabase (база + авторизация)

1. Зайди на https://supabase.com → **New project**. Придумай пароль БД, выбери
   регион поближе (например, Frankfurt). Дождись создания (~1–2 мин).
2. **SQL Editor → New query** → вставь и запусти содержимое файла
   [`supabase/schema.sql`](supabase/schema.sql). Он создаёт таблицу `boards`,
   политики доступа (RLS) и включает realtime.
3. **Authentication → Providers → Email** — включён по умолчанию.
   - Для личного использования удобно **выключить** «Confirm email», чтобы вход
     был сразу после регистрации. (Authentication → Providers → Email →
     *Confirm email* → Off.) Если оставить включённым — после регистрации нужно
     будет перейти по ссылке из письма.
4. **Project Settings → API** — скопируй:
   - **Project URL** → это `VITE_SUPABASE_URL`
   - **anon public** ключ → это `VITE_SUPABASE_ANON_KEY`
     (этот ключ публичный, его безопасно держать во фронтенде — доступ к данным
     ограничивают RLS-политики).

### Локальный запуск
Впиши эти два значения в файл `.env.local` в корне проекта и перезапусти
`npm run dev`:

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
```

---

## 2. Залить код на GitHub

```bash
git init
git add .
git commit -m "Bekmrz Board"
git branch -M main
git remote add origin https://github.com/<ТВОЙ_ЛОГИН>/bekmrz-board.git
git push -u origin main
```

> `.env.local` не попадёт в репозиторий — он в `.gitignore`. Ключи задаются в
> Vercel отдельно (шаг 3).

---

## 3. Vercel (хостинг фронтенда)

1. https://vercel.com → **Add New → Project** → импортируй репозиторий с GitHub.
2. Vercel сам определит Vite. Настройки по умолчанию верны:
   - Build Command: `npm run build`
   - Output Directory: `dist`
3. **Environment Variables** — добавь те же два ключа:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. **Deploy**. Получишь адрес вида `https://bekmrz-board.vercel.app`.

---

## 4. Связать Vercel и Supabase (важно для входа)

В Supabase: **Authentication → URL Configuration**:
- **Site URL**: `https://<твой-проект>.vercel.app`
- **Redirect URLs**: добавь `https://<твой-проект>.vercel.app/**`
  и `http://localhost:5173/**` (для локальной разработки).

Готово. Теперь регистрируешься/входишь по email+паролю — и одна и та же доска
доступна на телефоне, домашнем и рабочем ПК; изменения подхватываются между
устройствами в реальном времени.

---

## Как это работает (кратко)
- Вся доска (`BoardState`) сериализуется в JSON и лежит в одной строке таблицы
  `boards` (ключ — `user_id`). Изменения сохраняются автоматически (debounce
  ~0.6 c).
- `localStorage` используется как офлайн-кэш и для мгновенной отрисовки — если
  сети нет, ты видишь последнюю версию; при появлении сети всё синхронизируется.
- Realtime-подписка обновляет доску, если её поменяли на другом устройстве.
- Конфликты решаются по принципу «последняя запись побеждает» (для одного
  пользователя это практически не проявляется).
