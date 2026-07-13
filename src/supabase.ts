import { createClient } from '@supabase/supabase-js'

/**
 * Клиент Supabase. Ключи берутся из переменных окружения Vite
 * (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).
 *
 * Локально — задаются в .env.local, на Vercel — в Project Settings → Environment Variables.
 * Anon-ключ публичный (безопасен для фронтенда) — доступ к данным ограничивают RLS-политики.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** true, если ключи заданы — иначе показываем подсказку по настройке. */
export const isSupabaseConfigured = Boolean(url && anonKey)

/** Реф проекта Supabase (первый сегмент хоста) — для бейджа окружения. */
export const projectRef = (() => {
  try {
    return url ? new URL(url).hostname.split('.')[0] : ''
  } catch {
    return ''
  }
})()

/** true во время `npm run dev` (локальная разработка). В прод-сборке — false. */
export const isDevMode = import.meta.env.DEV

// Фолбэк-значения нужны только чтобы createClient не падал, пока ключи не заданы
// (пустая env-строка не заменяется через ??, поэтому используем ||).
export const supabase = createClient(
  url || 'https://placeholder.supabase.co',
  anonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    },
  },
)

/** Уникальный id этой вкладки — чтобы не применять собственные realtime-обновления. */
export const clientId =
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : String(Math.random()).slice(2)
