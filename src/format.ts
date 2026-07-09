const MS_DAY = 86_400_000

const MONTHS_SHORT = [
  'янв', 'фев', 'мар', 'апр', 'мая', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
]
const MONTHS_FULL = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
]
export const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

/** ISO 'YYYY-MM-DD' → локальная дата на полночь. */
export function parseISO(iso: string): Date {
  return new Date(iso + 'T00:00:00')
}

/** Date → ISO 'YYYY-MM-DD' (по локальному времени). */
export function toISO(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function startOfDay(d: Date): Date {
  const c = new Date(d)
  c.setHours(0, 0, 0, 0)
  return c
}

/** "13 июл" */
export function formatDateShort(iso: string): string {
  const d = parseISO(iso)
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`
}

/** "Июль 2026" */
export function formatMonthYear(d: Date): string {
  return `${MONTHS_FULL[d.getMonth()]} ${d.getFullYear()}`
}

/** "8 июля, ср" — заголовок дня. */
export function formatDayTitle(iso: string): string {
  return parseISO(iso).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    weekday: 'short',
  })
}

export interface DateInfo {
  label: string
  status: 'normal' | 'soon' | 'overdue'
}

/** Диапазон дат задачи + статус по дате окончания. */
export function formatTaskDates(
  startDate: string | null,
  endDate: string | null,
): DateInfo | null {
  if (!startDate && !endDate) return null

  let label: string
  if (startDate && endDate) {
    label = `${formatDateShort(startDate)} – ${formatDateShort(endDate)}`
  } else {
    label = formatDateShort((endDate ?? startDate)!)
  }

  const end = endDate ?? startDate!
  const today = startOfDay(new Date()).getTime()
  const diffDays = Math.round((parseISO(end).getTime() - today) / MS_DAY)

  let status: DateInfo['status'] = 'normal'
  if (diffDays < 0) status = 'overdue'
  else if (diffDays <= 3) status = 'soon'

  return { label, status }
}

/** Цвет по прогрессу: 0% красный → 50% оранжевый → 100% зелёный. Возвращает [r,g,b]. */
export function progressRGB(p: number): [number, number, number] {
  const x = Math.max(0, Math.min(100, p))
  const stops: Array<{ at: number; c: [number, number, number] }> = [
    { at: 0, c: [244, 63, 94] }, // красный
    { at: 50, c: [245, 158, 11] }, // оранжевый
    { at: 100, c: [34, 197, 94] }, // зелёный
  ]
  let a = stops[0]
  let b = stops[stops.length - 1]
  for (let i = 0; i < stops.length - 1; i++) {
    if (x >= stops[i].at && x <= stops[i + 1].at) {
      a = stops[i]
      b = stops[i + 1]
      break
    }
  }
  const t = b.at === a.at ? 0 : (x - a.at) / (b.at - a.at)
  return [
    Math.round(a.c[0] + (b.c[0] - a.c[0]) * t),
    Math.round(a.c[1] + (b.c[1] - a.c[1]) * t),
    Math.round(a.c[2] + (b.c[2] - a.c[2]) * t),
  ]
}

export function progressColor(p: number, alpha = 1): string {
  const [r, g, b] = progressRGB(p)
  return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** Попадает ли день внутрь диапазона задачи [start..end] (включительно). */
export function dayInTaskRange(
  dayISO: string,
  startDate: string | null,
  endDate: string | null,
): boolean {
  const s = startDate ?? endDate
  const e = endDate ?? startDate
  if (!s || !e) return false
  return dayISO >= s && dayISO <= e
}
