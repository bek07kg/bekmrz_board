/**
 * Свои дела в календаре (таблица events, миграция 6) — не задачи канбана.
 * Дата — 'YYYY-MM-DD', время — 'HH:mm' или null (весь день),
 * напоминание — ЛОКАЛЬНОЕ 'YYYY-MM-DDTHH:mm' (как у задач, см. reminders.ts).
 */
import { randomUUID } from 'node:crypto'
import type { ApiMethods, CalEvent, CalEventPatch } from '../../shared/api'
import { buildSet, db, now, type Row } from '../repo'

type EventMethods = Extract<keyof ApiMethods, `events.${string}`>

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export const toEvent = (r: Row): CalEvent => ({
  id: r.id as string,
  nodeId: (r.node_id as string | null) ?? null,
  title: r.title as string,
  date: r.date as string,
  time: (r.time as string | null) || null,
  note: (r.note as string | null) ?? '',
  remindAt: (r.remind_at as string | null) || null,
  reminded: Boolean(r.reminded),
  done: Boolean(r.done),
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
})

// ── Проверки ───────────────────────────────────────────────

/** Настоящая календарная дата 'YYYY-MM-DD' (не 2026-02-31). */
function isDate(s: unknown): s is string {
  if (typeof s !== 'string') return false
  const m = DATE_RE.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(y, mo - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d
}

function checkDate(v: unknown): string {
  if (!isDate(v)) throw new Error(`Неверная дата: «${String(v)}» (нужно ГГГГ-ММ-ДД)`)
  return v
}

/** 'HH:mm' или null; пустая строка — тоже «весь день». */
function checkTime(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'string' || !TIME_RE.test(v)) throw new Error(`Неверное время: «${String(v)}» (нужно ЧЧ:ММ)`)
  return v
}

/** 'YYYY-MM-DDTHH:mm' (локальное) или null. Секунды из <input type="datetime-local"> отбрасываем. */
function checkRemind(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'string') {
    const [date, time = ''] = v.split('T')
    const hm = time.slice(0, 5)
    if (isDate(date) && TIME_RE.test(hm) && (time.length === 5 || /^:\d{2}(\.\d+)?$/.test(time.slice(5)))) {
      return `${date}T${hm}`
    }
  }
  throw new Error(`Неверное время напоминания: «${String(v)}» (нужно ГГГГ-ММ-ДДTЧЧ:ММ)`)
}

function checkTitle(v: unknown): string {
  const t = typeof v === 'string' ? v.trim() : ''
  if (!t) throw new Error('У дела должно быть название')
  return t
}

function checkNode(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'string') throw new Error('Неверный id паука')
  const r = db().prepare('SELECT id FROM nodes WHERE id = ?').get(v)
  if (!r) throw new Error(`Паук не найден: ${v}`)
  return v
}

export function getEvent(id: string): CalEvent {
  const r = db().prepare('SELECT * FROM events WHERE id = ?').get(id) as Row | undefined
  if (!r) throw new Error(`Дело не найдено: ${id}`)
  return toEvent(r)
}

// ── Методы ─────────────────────────────────────────────────

export const eventHandlers: Pick<ApiMethods, EventMethods> = {
  'events.create': (input) => {
    const id = randomUUID()
    const t = now()
    db()
      .prepare(
        `INSERT INTO events (id, node_id, title, date, time, note, remind_at, reminded, done, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      )
      .run(
        id,
        checkNode(input.nodeId),
        checkTitle(input.title),
        checkDate(input.date),
        checkTime(input.time),
        typeof input.note === 'string' ? input.note : '',
        checkRemind(input.remindAt),
        t,
        t,
      )
    return getEvent(id)
  },

  'events.update': (id, patch) => {
    const cur = getEvent(id)
    const p: Record<string, unknown> = {}
    if ('title' in patch) p.title = checkTitle(patch.title)
    if ('date' in patch) p.date = checkDate(patch.date)
    if ('time' in patch) p.time = checkTime(patch.time)
    if ('note' in patch) p.note = typeof patch.note === 'string' ? patch.note : ''
    if ('done' in patch) p.done = Boolean(patch.done)
    if ('remindAt' in patch) {
      p.remindAt = checkRemind(patch.remindAt)
      // новое время напоминания — снова ждём его
      if (p.remindAt !== cur.remindAt) p.reminded = false
    }
    const { sql, values } = buildSet(p, {
      title: 'title',
      date: 'date',
      time: 'time',
      note: 'note',
      done: 'done',
      remindAt: 'remind_at',
      reminded: 'reminded',
    } satisfies Partial<Record<keyof CalEventPatch | 'reminded', string>>)
    if (!sql) return cur
    db()
      .prepare(`UPDATE events SET ${sql}, updated_at = ? WHERE id = ?`)
      .run(...values, now(), id)
    return getEvent(id)
  },

  'events.remove': (id) => {
    db().prepare('DELETE FROM events WHERE id = ?').run(id)
  },
}
