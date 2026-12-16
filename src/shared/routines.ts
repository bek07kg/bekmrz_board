/**
 * Расписание регулярных дел: когда «надо сделать» и какой сейчас период.
 * Общая логика для программы (src/main/features/routines.ts, напоминания) и интерфейса.
 *
 * Период — это дата очередного раза (occurrence): с неё и до следующего раза дело либо сделано, либо нет.
 * Отметка «сделано» хранится для конкретной даты периода — с новым периодом она сама «сбрасывается».
 * Все даты — локальные 'YYYY-MM-DD'; считаем в UTC-днях, чтобы не мешал переход на летнее время.
 */
import type { RepeatUnit } from './api'

export interface Schedule {
  unit: RepeatUnit
  every: number
  /** 1–7 (пн–вс); пусто — день недели даты начала */
  weekdays: number[]
  /** 1–31; null — число даты начала */
  monthDay: number | null
  start: string
}

const DAY = 86_400_000
const pad = (n: number) => String(n).padStart(2, '0')

const toDays = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.floor(Date.UTC(y, m - 1, d) / DAY)
}
const fromDays = (n: number): string => {
  const d = new Date(n * DAY)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}
/** 1 — пн … 7 — вс */
const weekday = (n: number): number => {
  const w = new Date(n * DAY).getUTCDay()
  return w === 0 ? 7 : w
}
const daysInMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate()

export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const addDays = (iso: string, n: number) => fromDays(toDays(iso) + n)

export const isIsoDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m - 1)
}

const norm = (s: Schedule): Schedule => {
  const every = Math.max(1, Math.min(365, Math.floor(Number(s.every) || 1)))
  const days = [...new Set((s.weekdays ?? []).map(Number).filter((w) => w >= 1 && w <= 7))].sort()
  const md = s.monthDay ? Math.max(1, Math.min(31, Math.floor(s.monthDay))) : null
  return { unit: s.unit, every, weekdays: days, monthDay: md, start: s.start }
}

/** Это день «надо сделать»? */
function isOccurrence(s: Schedule, n: number): boolean {
  const start = toDays(s.start)
  if (n < start) return false
  if (s.unit === 'day') return (n - start) % s.every === 0
  if (s.unit === 'week') {
    const days = s.weekdays.length ? s.weekdays : [weekday(start)]
    if (!days.includes(weekday(n))) return false
    // недели считаем от понедельника недели начала
    const mon0 = start - (weekday(start) - 1)
    const mon = n - (weekday(n) - 1)
    return ((mon - mon0) / 7) % s.every === 0
  }
  // месяц
  const a = new Date(start * DAY)
  const b = new Date(n * DAY)
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth())
  if (months < 0 || months % s.every !== 0) return false
  const want = s.monthDay ?? a.getUTCDate()
  return b.getUTCDate() === Math.min(want, daysInMonth(b.getUTCFullYear(), b.getUTCMonth()))
}

/** Сколько дней максимум между двумя разами (для поиска назад/вперёд). */
const span = (s: Schedule) => (s.unit === 'day' ? s.every : s.unit === 'week' ? 7 * s.every + 7 : 31 * s.every + 31)

/** Последний раз не позже даты day; null — расписание ещё не началось. */
export function occurrenceOn(sched: Schedule, day: string): string | null {
  const s = norm(sched)
  if (!isIsoDate(s.start)) return null
  const start = toDays(s.start)
  let n = toDays(day)
  if (n < start) return null
  if (s.unit === 'day') return fromDays(n - ((n - start) % s.every))
  for (let i = 0, lim = span(s) + 1; i <= lim && n >= start; i++, n--) if (isOccurrence(s, n)) return fromDays(n)
  return null
}

/** Следующий раз строго после day. */
export function nextAfter(sched: Schedule, day: string): string {
  const s = norm(sched)
  if (!isIsoDate(s.start)) return day
  const start = toDays(s.start)
  let n = Math.max(toDays(day) + 1, start)
  if (s.unit === 'day') {
    const r = (n - start) % s.every
    return fromDays(r === 0 ? n : n + s.every - r)
  }
  for (let i = 0, lim = span(s) + 1; i <= lim; i++, n++) if (isOccurrence(s, n)) return fromDays(n)
  return fromDays(n)
}

/** Прошлые разы до period (не включая), от старых к новым, не больше count. */
export function previousOccurrences(sched: Schedule, period: string, count: number): string[] {
  const out: string[] = []
  let cur = period
  while (out.length < count) {
    const prev = occurrenceOn(sched, addDays(cur, -1))
    if (!prev) break
    out.unshift(prev)
    cur = prev
  }
  return out
}

const WD = ['', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']
export const WEEKDAY_SHORT = WD.slice(1)

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

/** «Каждый день», «Каждые 2 недели: пн, ср», «Каждый месяц, 15-го». */
export function describeSchedule(sched: Schedule): string {
  const s = norm(sched)
  const n = s.every
  if (s.unit === 'day') return n === 1 ? 'Каждый день' : `Каждые ${n} ${plural(n, 'день', 'дня', 'дней')}`
  if (s.unit === 'week') {
    const days = (s.weekdays.length ? s.weekdays : isIsoDate(s.start) ? [weekday(toDays(s.start))] : []).map((w) => WD[w])
    const head = n === 1 ? 'Каждую неделю' : `Каждые ${n} ${plural(n, 'неделю', 'недели', 'недель')}`
    if (days.length === 7) return n === 1 ? 'Каждый день' : `${head}: все дни`
    return days.length ? `${head}: ${days.join(', ')}` : head
  }
  const day = s.monthDay ?? (isIsoDate(s.start) ? Number(s.start.slice(8)) : 1)
  const head = n === 1 ? 'Каждый месяц' : `Каждые ${n} ${plural(n, 'месяц', 'месяца', 'месяцев')}`
  return `${head}, ${day}-го`
}
