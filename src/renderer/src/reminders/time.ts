/** Время напоминаний — локальное 'YYYY-MM-DDTHH:mm'. */

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const pad = (n: number) => String(n).padStart(2, '0')

export function localStamp(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 'YYYY-MM-DD' + 'HH:mm' */
export const at = (date: string, time: string) => `${date}T${time}`

export function addDays(d: Date, days: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + days)
  return r
}

/** '2026-11-24T09:00' → 'сегодня, 09:00' / 'завтра, 09:00' / 'вчера, 09:00' / '28 ноя, 09:00' */
export function humanStamp(stamp: string, now = new Date()): string {
  const [date, time = ''] = stamp.split('T')
  const today = localStamp(now).slice(0, 10)
  if (date === today) return `сегодня, ${time}`
  if (date === localStamp(addDays(now, 1)).slice(0, 10)) return `завтра, ${time}`
  if (date === localStamp(addDays(now, -1)).slice(0, 10)) return `вчера, ${time}`
  const [y, m, d] = date.split('-').map(Number)
  const year = y !== now.getFullYear() ? ` ${y}` : ''
  return `${d} ${MONTHS[m - 1]}${year}, ${time}`
}

/** Сколько осталось: 'через 25 мин', 'через 3 ч 10 мин', 'через 2 дн.' */
export function untilText(stamp: string, now = new Date()): string {
  const [date, time = '00:00'] = stamp.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  const diff = Math.round((new Date(y, m - 1, d, hh, mm).getTime() - now.getTime()) / 60_000)
  if (diff <= 0) return 'вот-вот'
  if (diff < 60) return `через ${diff} мин`
  if (diff < 24 * 60) {
    const h = Math.floor(diff / 60)
    const min = diff % 60
    return min ? `через ${h} ч ${min} мин` : `через ${h} ч`
  }
  return `через ${Math.round(diff / (24 * 60))} дн.`
}
