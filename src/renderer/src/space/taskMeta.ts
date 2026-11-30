import type { Priority, Task } from '@shared/api'
import { PALETTE } from '../lib/constants'
import { shortDate, todayIso } from '../lib/format'

// ── Приоритет ──────────────────────────────────────────────

export interface PriorityMeta {
  value: Priority
  label: string
  /** null — без индикатора */
  color: string | null
}

export const PRIORITIES: PriorityMeta[] = [
  { value: 0, label: 'Нет', color: null },
  { value: 1, label: 'Низкий', color: '#60a5fa' },
  { value: 2, label: 'Средний', color: '#f59e0b' },
  { value: 3, label: 'Высокий', color: '#f43f5e' },
]

export const priorityMeta = (p: Priority | number | undefined): PriorityMeta =>
  PRIORITIES.find((x) => x.value === p) ?? PRIORITIES[0]

// ── Теги ───────────────────────────────────────────────────

/** Цвет тега — детерминированно по хэшу названия. */
export function tagColor(tag: string): string {
  const s = tag.toLocaleLowerCase('ru')
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return PALETTE[Math.abs(h) % PALETTE.length]
}

/** Привести тег к виду для сохранения: без запятых, лишних пробелов, не длиннее 32 символов. */
export function normalizeTag(raw: string): string {
  return raw.replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32)
}

export const sameTag = (a: string, b: string) => a.toLocaleLowerCase('ru') === b.toLocaleLowerCase('ru')

/** Все теги доски, по частоте использования. */
export function collectTags(tasks: Iterable<Task>): string[] {
  const counts = new Map<string, { tag: string; n: number }>()
  for (const t of tasks)
    for (const tag of t.tags ?? []) {
      const key = tag.toLocaleLowerCase('ru')
      const e = counts.get(key)
      if (e) e.n++
      else counts.set(key, { tag, n: 1 })
    }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, 'ru')).map((e) => e.tag)
}

// ── Даты ───────────────────────────────────────────────────

function isoShift(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 'YYYY-MM-DD' → «сегодня» / «завтра» / «вчера» / «24 ноя». */
export function relativeDay(iso: string): string {
  if (iso === todayIso()) return 'сегодня'
  if (iso === isoShift(1)) return 'завтра'
  if (iso === isoShift(-1)) return 'вчера'
  return shortDate(iso)
}

export type DueTone = 'overdue' | 'today' | 'soon' | 'normal'

export function dueTone(iso: string, done: boolean): DueTone {
  if (done) return 'normal'
  const today = todayIso()
  if (iso < today) return 'overdue'
  if (iso === today) return 'today'
  if (iso === isoShift(1)) return 'soon'
  return 'normal'
}

/** 'YYYY-MM-DDTHH:mm' → «сегодня в 14:30» */
export function reminderLabel(remindAt: string): string {
  const [date, time = ''] = remindAt.split('T')
  return `${relativeDay(date)}${time ? ` в ${time.slice(0, 5)}` : ''}`
}

// ── Поиск ──────────────────────────────────────────────────

/** Нормализация для поиска: регистр (с учётом кириллицы) и ё → е. */
export const norm = (s: string) => s.toLocaleLowerCase('ru').replace(/ё/g, 'е')
