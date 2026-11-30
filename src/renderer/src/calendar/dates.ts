/** Даты календаря — всё в локальном времени, формат 'YYYY-MM-DD'. */

export const MONTHS_NOM = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
]

export const MONTHS_GEN = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
]

/** С понедельника. */
export const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const WEEKDAYS_FULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']

export function toIso(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function fromIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(iso: string, n: number): string {
  const d = fromIso(iso)
  d.setDate(d.getDate() + n)
  return toIso(d)
}

/** Индекс дня недели с понедельника: 0 — пн … 6 — вс. */
export const weekdayIndex = (iso: string) => (fromIso(iso).getDay() + 6) % 7

/** Разница в днях: b − a. */
export function diffDays(a: string, b: string): number {
  return Math.round((fromIso(b).getTime() - fromIso(a).getTime()) / 86_400_000)
}

/** 42 дня (6 недель) сетки месяца, начиная с понедельника. */
export function monthGrid(year: number, month: number): string[] {
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) => toIso(new Date(year, month, 1 - offset + i)))
}

/** 'Вторник, 24 ноября' (+ год, если не текущий). */
export function dayTitle(iso: string): string {
  const d = fromIso(iso)
  const year = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ''
  return `${WEEKDAYS_FULL[weekdayIndex(iso)]}, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${year}`
}

export function relativeLabel(iso: string, today: string): string | null {
  const n = diffDays(today, iso)
  if (n === 0) return 'Сегодня'
  if (n === 1) return 'Завтра'
  if (n === -1) return 'Вчера'
  return null
}
