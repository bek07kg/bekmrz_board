/**
 * Регулярные дела (миграция 7): список того, что нужно делать каждый день / неделю / месяц или со своим интервалом.
 * Статус — только «сделано / не сделано» в ТЕКУЩЕМ периоде (дата очередного раза, см. src/shared/routines.ts):
 * отметка хранится в routine_log для даты периода, отметки шагов — в routine_steps.done_key.
 * Пришёл новый период — дело и его шаги снова «не сделано», ничего не нужно сбрасывать.
 */
import { randomUUID } from 'node:crypto'
import type { ApiMethods, NewRoutine, Priority, RepeatUnit, Routine, RoutinePatch, RoutineStep } from '../../shared/api'
import {
  isIsoDate,
  localDate,
  nextAfter,
  occurrenceOn,
  previousOccurrences,
  type Schedule,
} from '../../shared/routines'
import { db, now, tx, type Row } from '../repo'

type RoutineMethods = Extract<keyof ApiMethods, `routines.${string}`>

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const UNITS: RepeatUnit[] = ['day', 'week', 'month']
/** Сколько прошлых периодов показывать точками */
const HISTORY = 7

export const scheduleOf = (r: Row): Schedule => ({
  unit: (r.unit as RepeatUnit) || 'day',
  every: Number(r.every) || 1,
  weekdays: String(r.weekdays ?? '')
    .split(',')
    .map(Number)
    .filter((n) => n >= 1 && n <= 7),
  monthDay: r.month_day === null || r.month_day === undefined ? null : Number(r.month_day),
  start: r.start_date as string,
})

const splitTags = (s: unknown) =>
  String(s ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)

function toRoutine(r: Row, today = localDate()): Routine {
  const id = r.id as string
  const sched = scheduleOf(r)
  const period = occurrenceOn(sched, today)
  const past = period ? previousOccurrences(sched, period, HISTORY) : []
  const logged = new Set(
    (db().prepare('SELECT period FROM routine_log WHERE routine_id = ?').all(id) as Row[]).map((x) => String(x.period)),
  )
  const steps: RoutineStep[] = (
    db().prepare('SELECT * FROM routine_steps WHERE routine_id = ? ORDER BY position').all(id) as Row[]
  ).map((s) => ({
    id: s.id as string,
    routineId: id,
    title: s.title as string,
    done: !!period && s.done_key === period,
    position: Number(s.position),
  }))
  return {
    id,
    nodeId: (r.node_id as string | null) ?? null,
    title: r.title as string,
    description: String(r.description ?? ''),
    priority: (Number(r.priority) || 0) as Priority,
    tags: splitTags(r.tags),
    unit: sched.unit,
    every: sched.every,
    weekdays: sched.weekdays,
    monthDay: sched.monthDay,
    startDate: sched.start,
    time: (r.time as string | null) || null,
    position: Number(r.position),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    period,
    next: nextAfter(sched, today),
    dueToday: period === today,
    done: !!period && logged.has(period),
    history: past.map((p) => logged.has(p)),
    steps,
  }
}

function row(id: string): Row {
  const r = db().prepare('SELECT * FROM routines WHERE id = ?').get(String(id)) as Row | undefined
  if (!r) throw new Error('Регулярное дело не найдено.')
  return r
}

export const getRoutine = (id: string) => toRoutine(row(id))

/** Текущий период дела (дата) или null. */
const periodOf = (r: Row) => occurrenceOn(scheduleOf(r), localDate())

// ── Проверки ввода ─────────────────────────────────────────

function checkNode(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (!db().prepare(`SELECT 1 FROM nodes WHERE id = ? AND kind = 'space'`).get(String(v))) {
    throw new Error('Паук не найден.')
  }
  return String(v)
}
const checkUnit = (v: unknown): RepeatUnit => {
  if (!UNITS.includes(v as RepeatUnit)) throw new Error('Повтор: день, неделя или месяц.')
  return v as RepeatUnit
}
const checkEvery = (v: unknown): number => {
  const n = Math.floor(Number(v))
  if (!Number.isFinite(n) || n < 1 || n > 365) throw new Error('Интервал — от 1 до 365.')
  return n
}
const checkWeekdays = (v: unknown): string => {
  if (!Array.isArray(v)) return ''
  return [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort().join(',')
}
const checkMonthDay = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Math.floor(Number(v))
  if (!Number.isFinite(n) || n < 1 || n > 31) throw new Error('Число месяца — от 1 до 31.')
  return n
}
const checkStart = (v: unknown): string => {
  if (!isIsoDate(v)) throw new Error(`Неверная дата начала: «${String(v)}»`)
  return v
}
const checkTime = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'string' || !TIME_RE.test(v)) throw new Error('Время — ЧЧ:ММ.')
  return v
}
const checkTitle = (v: unknown): string => {
  const t = String(v ?? '').trim().slice(0, 300)
  if (!t) throw new Error('Нужно название.')
  return t
}

// ── API ────────────────────────────────────────────────────

export const routineHandlers: Pick<ApiMethods, RoutineMethods> = {
  'routines.list': () => {
    const today = localDate()
    return (db().prepare('SELECT * FROM routines ORDER BY position, created_at').all() as Row[]).map((r) =>
      toRoutine(r, today),
    )
  },

  'routines.create': (input: NewRoutine) => {
    const id = randomUUID()
    const t = now()
    const { m } = db().prepare('SELECT COALESCE(MAX(position), 0) AS m FROM routines').get() as { m: number }
    db()
      .prepare(
        `INSERT INTO routines (id, node_id, title, unit, every, weekdays, month_day, start_date, time, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        checkNode(input.nodeId),
        checkTitle(input.title),
        input.unit === undefined ? 'day' : checkUnit(input.unit),
        input.every === undefined ? 1 : checkEvery(input.every),
        checkWeekdays(input.weekdays),
        checkMonthDay(input.monthDay),
        input.startDate === undefined ? localDate() : checkStart(input.startDate),
        checkTime(input.time),
        m + 1,
        t,
        t,
      )
    return getRoutine(id)
  },

  'routines.update': (id, patch: RoutinePatch) => {
    const r = row(id)
    const sets: string[] = []
    const values: (string | number | null)[] = []
    const set = (col: string, v: string | number | null) => {
      sets.push(`${col} = ?`)
      values.push(v)
    }
    if ('title' in patch) set('title', checkTitle(patch.title))
    if ('description' in patch) set('description', String(patch.description ?? '').slice(0, 20000))
    if ('priority' in patch) set('priority', Math.max(0, Math.min(3, Math.floor(Number(patch.priority) || 0))))
    if ('tags' in patch)
      set(
        'tags',
        [...new Set((patch.tags ?? []).map((x) => String(x).replace(/,/g, ' ').trim()).filter(Boolean))].join(','),
      )
    if ('nodeId' in patch) set('node_id', checkNode(patch.nodeId))
    if ('unit' in patch) set('unit', checkUnit(patch.unit))
    if ('every' in patch) set('every', checkEvery(patch.every))
    if ('weekdays' in patch) set('weekdays', checkWeekdays(patch.weekdays))
    if ('monthDay' in patch) set('month_day', checkMonthDay(patch.monthDay))
    if ('startDate' in patch) set('start_date', checkStart(patch.startDate))
    if ('time' in patch) {
      set('time', checkTime(patch.time))
      set('reminded_key', null) // новое время — напомнить снова
    }
    if (!sets.length) return toRoutine(r)
    db()
      .prepare(`UPDATE routines SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`)
      .run(...values, now(), String(id))
    return getRoutine(id)
  },

  'routines.remove': (id) => {
    db().prepare('DELETE FROM routines WHERE id = ?').run(String(id))
  },

  'routines.setDone': (id, done) => {
    const r = row(id)
    const period = periodOf(r)
    if (!period) throw new Error('Это дело ещё не началось.')
    if (done) {
      db()
        .prepare('INSERT OR IGNORE INTO routine_log (routine_id, period, done_at) VALUES (?, ?, ?)')
        .run(String(id), period, now())
    } else {
      db().prepare('DELETE FROM routine_log WHERE routine_id = ? AND period = ?').run(String(id), period)
    }
    db().prepare('UPDATE routines SET updated_at = ? WHERE id = ?').run(now(), String(id))
    return getRoutine(id)
  },

  'routines.reorder': (orderedIds) => {
    tx(() => {
      const st = db().prepare('UPDATE routines SET position = ? WHERE id = ?')
      orderedIds.forEach((rid, i) => st.run(i + 1, String(rid)))
    })
  },

  'routines.addStep': (routineId, title) => {
    row(routineId)
    const t = String(title ?? '').trim().slice(0, 300)
    if (!t) throw new Error('Пустой шаг.')
    const { m } = db()
      .prepare('SELECT COALESCE(MAX(position), 0) AS m FROM routine_steps WHERE routine_id = ?')
      .get(String(routineId)) as { m: number }
    db()
      .prepare('INSERT INTO routine_steps (id, routine_id, title, done_key, position) VALUES (?, ?, ?, NULL, ?)')
      .run(randomUUID(), String(routineId), t, m + 1)
    return getRoutine(routineId)
  },

  'routines.updateStep': (stepId, patch) => {
    const s = db().prepare('SELECT * FROM routine_steps WHERE id = ?').get(String(stepId)) as Row | undefined
    if (!s) throw new Error('Шаг не найден.')
    const routineId = s.routine_id as string
    if (patch.title !== undefined) {
      const t = String(patch.title).trim().slice(0, 300)
      if (t) db().prepare('UPDATE routine_steps SET title = ? WHERE id = ?').run(t, String(stepId))
    }
    if (patch.done !== undefined) {
      const period = periodOf(row(routineId))
      if (!period) throw new Error('Это дело ещё не началось.')
      db()
        .prepare('UPDATE routine_steps SET done_key = ? WHERE id = ?')
        .run(patch.done ? period : null, String(stepId))
    }
    return getRoutine(routineId)
  },

  'routines.removeStep': (stepId) => {
    const s = db().prepare('SELECT routine_id FROM routine_steps WHERE id = ?').get(String(stepId)) as Row | undefined
    if (!s) throw new Error('Шаг не найден.')
    db().prepare('DELETE FROM routine_steps WHERE id = ?').run(String(stepId))
    return getRoutine(s.routine_id as string)
  },
}

/**
 * Для напоминаний: дела со временем, которые надо сделать сегодня, время наступило,
 * ещё не сделаны и о них сегодня не напоминали. Помечает их напомненными.
 */
export function takeDueRoutineReminders(stamp: string): { id: string; title: string; spaceTitle: string }[] {
  const today = stamp.slice(0, 10)
  const hm = stamp.slice(11, 16)
  const rows = db()
    .prepare(
      `SELECT r.*, n.title AS space_title
         FROM routines r LEFT JOIN nodes n ON n.id = r.node_id
        WHERE r.time IS NOT NULL AND r.time <> '' AND r.time <= ?
          AND (r.reminded_key IS NULL OR r.reminded_key <> ?)`,
    )
    .all(hm, today) as Row[]
  const out: { id: string; title: string; spaceTitle: string }[] = []
  const mark = db().prepare('UPDATE routines SET reminded_key = ? WHERE id = ?')
  const isDone = db().prepare('SELECT 1 FROM routine_log WHERE routine_id = ? AND period = ?')
  for (const r of rows) {
    if (occurrenceOn(scheduleOf(r), today) !== today) continue
    mark.run(today, r.id as string)
    if (isDone.get(r.id as string, today)) continue
    out.push({
      id: r.id as string,
      title: r.title as string,
      spaceTitle: String(r.space_title ?? ''),
    })
  }
  return out
}
