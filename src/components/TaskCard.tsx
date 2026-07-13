import { memo } from 'react'
import type { CSSProperties } from 'react'
import type { Status, Task } from '../types'
import { formatTaskDates, progressColor } from '../format'
import { IconCalendar, IconCheck } from './Icons'

interface Props {
  task: Task
  statusById: Record<string, Status>
  /** Цвет левой полоски = цвет проекта (колонки). */
  accent: string
  onOpen: (task: Task) => void
}

/** Карточка задачи. memo — чтобы не перерисовывать все карточки при изменении одной. */
export const TaskCard = memo(function TaskCard({
  task,
  statusById,
  accent,
  onOpen,
}: Props) {
  const dates = formatTaskDates(task.startDate, task.endDate)

  // Полоска слева — по цвету статуса; свечение вокруг — по прогрессу
  // (0% красный → 50% оранжевый → 100% зелёный).
  const statusColor =
    (task.statusIds[0] && statusById[task.statusIds[0]]?.color) || accent
  const progColor = progressColor(task.progress)
  const progGlow = progressColor(task.progress, 0.65)

  const style: CSSProperties = {
    ['--card-accent' as string]: statusColor,
    ['--glow' as string]: progGlow,
  }

  return (
    <div
      style={style}
      className="card shrink-0 rounded-xl2 p-3.5"
      onClick={() => onOpen(task)}
    >
      {/* Заголовок */}
      <h3 className="mb-2.5 text-[14px] font-semibold leading-tight tracking-tight">
        {task.title}
      </h3>

      {/* Статусы задачи (может быть несколько) */}
      {task.statusIds.length > 0 && (
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {task.statusIds.map((sid) => {
            const st = statusById[sid]
            if (!st) return null
            return (
              <span
                key={sid}
                className="flex items-center gap-1.5 rounded-lg px-2 py-[3px] text-[11px] font-semibold"
                style={{
                  background: st.color + '26',
                  color: st.color,
                  border: `1px solid ${st.color}55`,
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: st.color }}
                />
                {st.title}
              </span>
            )
          })}
        </div>
      )}

      {/* Теги */}
      {task.tags.length > 0 && (
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {task.tags.map((t) => (
            <span
              key={t}
              className="tag rounded-lg px-2 py-0.5 text-[11px] font-medium"
            >
              {t}
            </span>
          ))}
        </div>
      )}

      {/* Прогресс */}
      <div className="mb-1">
        <div className="text-dim mb-1.5 flex justify-between text-[11px]">
          {(task.steps?.length ?? 0) > 0 ? (
            <span className="flex items-center gap-1">
              <IconCheck className="h-3 w-3" />
              {task.steps.filter((s) => s.done).length}/{task.steps.length} шагов
            </span>
          ) : (
            <span>Прогресс</span>
          )}
          <span>{task.progress}%</span>
        </div>
        <div className="progress-track h-1.5 overflow-hidden rounded-full">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${task.progress}%`,
              background: `linear-gradient(90deg, #f43f5e, ${progColor})`,
              boxShadow: `0 0 8px ${progGlow}`,
            }}
          />
        </div>
      </div>

      {/* Сроки */}
      {dates && (
        <div className="mt-2.5 flex justify-end">
          <span
            className={[
              'card-deadline flex items-center gap-1 rounded-lg px-2 py-[3px] text-[11.5px]',
              dates.status === 'overdue' ? 'overdue' : '',
              dates.status === 'soon' ? 'soon' : '',
            ].join(' ')}
          >
            <IconCalendar className="h-3 w-3" />
            {dates.label}
          </span>
        </div>
      )}
    </div>
  )
})
