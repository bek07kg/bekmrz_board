-- ============================================================================
--  Bekmrz Board — схема Supabase
--  Хранение: одна JSON-строка (вся доска) на пользователя. Доступ — только к
--  своей строке (RLS). Синхронизация между устройствами — через Realtime.
--  Выполни этот скрипт в Supabase Dashboard → SQL Editor → New query → Run.
-- ============================================================================

-- 1. Таблица доски -----------------------------------------------------------
create table if not exists public.boards (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  last_client text,
  updated_at  timestamptz not null default now()
);

-- 2. Row Level Security ------------------------------------------------------
alter table public.boards enable row level security;

-- Пользователь работает ТОЛЬКО со своей строкой
drop policy if exists "own board select" on public.boards;
create policy "own board select" on public.boards
  for select using (auth.uid() = user_id);

drop policy if exists "own board insert" on public.boards;
create policy "own board insert" on public.boards
  for insert with check (auth.uid() = user_id);

drop policy if exists "own board update" on public.boards;
create policy "own board update" on public.boards
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own board delete" on public.boards;
create policy "own board delete" on public.boards
  for delete using (auth.uid() = user_id);

-- 3. Realtime (live-синхронизация между устройствами) ------------------------
-- Полная строка в payload изменений (нужно для чтения new.data / new.last_client)
alter table public.boards replica identity full;

-- Публикуем таблицу в realtime (если ещё не добавлена)
do $$
begin
  begin
    alter publication supabase_realtime add table public.boards;
  exception when duplicate_object then
    null; -- уже добавлена
  end;
end $$;
