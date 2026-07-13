import { projectTime } from '../format'
import { IconClock } from './Icons'

interface Props {
  startDate: string | null
  endDate: string | null
  /** цвет проекта — для полоски прогресса срока */
  color: string
}

/** Отчёт по времени проекта: начало → дедлайн + сколько прошло/осталось. */
export function ProjectTimeline({ startDate, endDate, color }: Props) {
  // Нужны обе даты, чтобы построить шкалу времени
  if (!startDate || !endDate) return null

  const t = projectTime(startDate, endDate)
  const barColor =
    t.state === 'overdue' ? '#f43f5e' : t.state === 'before' ? '#8a8a90' : color
  const labelColor =
    t.state === 'overdue'
      ? '#fb7185'
      : t.state === 'before'
        ? 'var(--text-dim)'
        : 'var(--text)'

  return (
    <div className="glass flex w-full items-center gap-3 rounded-xl2 px-3.5 py-2 lg:w-auto lg:min-w-[280px]">
      <IconClock className="text-dim h-[18px] w-[18px] shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between gap-2 text-[11.5px]">
          <span className="text-dim shrink-0">{t.startLabel}</span>
          <span
            className="truncate font-semibold"
            style={{ color: labelColor }}
          >
            {t.label}
          </span>
          <span className="text-dim shrink-0">{t.endLabel}</span>
        </div>
        <div className="progress-track h-1.5 overflow-hidden rounded-full">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${t.percent}%`,
              background: barColor,
              boxShadow: `0 0 8px ${barColor}99`,
            }}
          />
        </div>
      </div>
    </div>
  )
}
