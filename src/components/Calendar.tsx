import { useMemo, useState } from 'react'
import type { DayMark, Project, Task } from '../types'
import {
  WEEKDAYS_SHORT,
  dayInTaskRange,
  formatMonthYear,
  startOfDay,
  toISO,
} from '../format'
import { IconChevron, IconStar, IconBell } from './Icons'
import { DayModal } from './DayModal'

interface Props {
  tasks: Task[]
  projects: Project[]
  dayMarks: Record<string, DayMark>
  onOpenTask: (task: Task) => void
  setDayMark: (iso: string, patch: Partial<DayMark>) => void
  setTaskDay: (taskId: string, iso: string | null) => void
}

/**
 * Единый месячный календарь (одинаковый на главной и на страницах проектов):
 * в ячейках только цифры + индикаторы; клик по дню открывает модалку.
 */
export function Calendar({
  tasks,
  projects,
  dayMarks,
  onOpenTask,
  setDayMark,
  setTaskDay,
}: Props) {
  const today = startOfDay(new Date())
  const [cursor, setCursor] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  )
  const [openIso, setOpenIso] = useState<string | null>(null)

  const projColor = useMemo(() => {
    const m: Record<string, string> = {}
    for (const p of projects) m[p.id] = p.color
    return m
  }, [projects])

  const cells = useMemo(() => {
    const year = cursor.getFullYear()
    const month = cursor.getMonth()
    const first = new Date(year, month, 1)
    const offset = (first.getDay() + 6) % 7
    const gridStart = new Date(year, month, 1 - offset)

    return Array.from({ length: 42 }, (_, i) => {
      const date = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + i,
      )
      const iso = toISO(date)
      const dayTasks = tasks.filter((t) =>
        dayInTaskRange(iso, t.startDate, t.endDate),
      )
      const mark = dayMarks[iso]
      return {
        iso,
        day: date.getDate(),
        inMonth: date.getMonth() === month,
        isToday: date.getTime() === today.getTime(),
        tasks: dayTasks,
        important: mark?.important,
        reminder: mark?.reminder,
      }
    })
  }, [cursor, tasks, today, dayMarks])

  const shift = (delta: number) =>
    setCursor((c) => new Date(c.getFullYear(), c.getMonth() + delta, 1))

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2.5 pb-6 pt-1 sm:px-4">
      <div className="glass mx-auto max-w-[1200px] rounded-xl3 p-3 sm:p-4">
        {/* Навигация по месяцам */}
        <div className="mb-3 flex items-center gap-3 px-1">
          <h2 className="text-[17px] font-bold tracking-tight">
            {formatMonthYear(cursor)}
          </h2>
          <span className="text-faint text-[12px]">
            · {tasks.length} задач
          </span>
          <div className="flex-1" />
          <button
            className="btn btn-ghost grid h-9 w-9 place-items-center rounded-xl2 p-0"
            onClick={() => shift(-1)}
            aria-label="Предыдущий месяц"
          >
            <IconChevron className="h-4 w-4 rotate-180" />
          </button>
          <button
            className="btn btn-ghost grid h-9 w-9 place-items-center rounded-xl2 p-0"
            onClick={() => shift(1)}
            aria-label="Следующий месяц"
          >
            <IconChevron className="h-4 w-4" />
          </button>
        </div>

        {/* Дни недели */}
        <div className="mb-1 grid grid-cols-7 gap-1 sm:gap-1.5">
          {WEEKDAYS_SHORT.map((d) => (
            <div
              key={d}
              className="text-faint px-0.5 pb-1 text-center text-[10px] font-semibold uppercase tracking-wide sm:px-1 sm:text-[11px]"
            >
              {d}
            </div>
          ))}
        </div>

        {/* Сетка дней — только цифры + индикаторы */}
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {cells.map((cell) => (
            <button
              key={cell.iso}
              onClick={() => setOpenIso(cell.iso)}
              className={[
                'relative flex min-h-[52px] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border p-1 transition hover:border-white/25 hover:bg-white/[0.06] sm:min-h-[84px] sm:gap-2 sm:rounded-xl2 sm:p-1.5',
                cell.important
                  ? 'border-amber-300/40 bg-amber-300/[0.06]'
                  : cell.inMonth
                    ? 'border-white/10 bg-white/[0.02]'
                    : 'border-transparent bg-transparent opacity-40',
              ].join(' ')}
            >
              {/* Отметки дня — сверху слева */}
              {(cell.important || cell.reminder) && (
                <div className="absolute left-1 top-1 flex items-center gap-0.5 sm:left-1.5 sm:top-1.5">
                  {cell.important && (
                    <IconStar className="h-3.5 w-3.5 text-amber-300 sm:h-[17px] sm:w-[17px]" />
                  )}
                  {cell.reminder && (
                    <IconBell className="h-3.5 w-3.5 text-white/75 sm:h-[17px] sm:w-[17px]" />
                  )}
                </div>
              )}

              {/* Цифра */}
              <div
                className={[
                  'flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-bold sm:h-9 sm:w-9 sm:text-[16px]',
                  cell.isToday
                    ? 'bg-white text-black'
                    : cell.inMonth
                      ? 'text-white'
                      : 'text-dim',
                ].join(' ')}
              >
                {cell.day}
              </div>

              {/* Индикатор задач — точки по цвету проекта */}
              {cell.tasks.length > 0 && (
                <div className="flex h-1.5 items-center gap-0.5 sm:h-2 sm:gap-1">
                  {cell.tasks.slice(0, 4).map((t) => {
                    const c = projColor[t.projectId] ?? '#8a8a90'
                    return (
                      <span
                        key={t.id}
                        className="h-1 w-1 rounded-full sm:h-1.5 sm:w-1.5"
                        style={{ background: c, boxShadow: `0 0 5px ${c}` }}
                      />
                    )
                  })}
                  {cell.tasks.length > 4 && (
                    <span className="text-faint text-[9px] font-semibold sm:text-[10px]">
                      +{cell.tasks.length - 4}
                    </span>
                  )}
                </div>
              )}
            </button>
          ))}
        </div>
      </div>

      <DayModal
        iso={openIso}
        tasks={tasks}
        projects={projects}
        mark={openIso ? dayMarks[openIso] ?? {} : {}}
        onClose={() => setOpenIso(null)}
        onToggleImportant={(important) =>
          openIso && setDayMark(openIso, { important })
        }
        onToggleReminder={(reminder) =>
          openIso && setDayMark(openIso, { reminder })
        }
        onSetNote={(note) => openIso && setDayMark(openIso, { note })}
        onAttachTask={(taskId) => openIso && setTaskDay(taskId, openIso)}
        onDetachTask={(taskId) => setTaskDay(taskId, null)}
        onOpenTask={(t) => {
          setOpenIso(null)
          onOpenTask(t)
        }}
      />
    </div>
  )
}
