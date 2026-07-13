const MS_DAY = 86_400_000

/** Прогресс (0..100) по выполненным шагам. */
export function stepsProgress(steps: { done: boolean }[]): number {
  if (!steps.length) return 0
  const done = steps.filter((s) => s.done).length
  return Math.round((done / steps.length) * 100)
}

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

/** Русское склонение слова «день» по числу. */
export function daysWord(n: number): string {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return 'дней'
  if (b === 1) return 'день'
  if (b >= 2 && b <= 4) return 'дня'
  return 'дней'
}

export interface ProjectTimeInfo {
  startLabel: string
  endLabel: string
  totalDays: number
  /** дней до дедлайна (отрицательное = просрочено) */
  remainingDays: number
  /** доля прошедшего времени 0..100 */
  percent: number
  state: 'before' | 'active' | 'overdue'
  /** готовая подпись: «осталось N дней» / «просрочено на N» / «старт через N» */
  label: string
}

/** Отчёт по времени проекта (прогресс срока + сколько осталось до дедлайна). */
export function projectTime(
  startISO: string,
  endISO: string,
): ProjectTimeInfo {
  const today = startOfDay(new Date()).getTime()
  const start = parseISO(startISO).getTime()
  const end = parseISO(endISO).getTime()
  const denom = Math.max(MS_DAY, end - start)
  const totalDays = Math.max(1, Math.round((end - start) / MS_DAY))
  const remainingDays = Math.round((end - today) / MS_DAY)
  const percent = Math.max(0, Math.min(100, Math.round(((today - start) / denom) * 100)))
  const state: ProjectTimeInfo['state'] =
    today < start ? 'before' : today > end ? 'overdue' : 'active'

  let label: string
  if (state === 'before') {
    const toStart = Math.round((start - today) / MS_DAY)
    label = `старт через ${toStart} ${daysWord(toStart)}`
  } else if (state === 'overdue') {
    const over = Math.abs(remainingDays)
    label = `просрочено на ${over} ${daysWord(over)}`
  } else {
    label =
      remainingDays === 0
        ? 'последний день'
        : `осталось ${remainingDays} ${daysWord(remainingDays)}`
  }

  return {
    startLabel: formatDateShort(startISO),
    endLabel: formatDateShort(endISO),
    totalDays,
    remainingDays,
    percent,
    state,
    label,
  }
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
