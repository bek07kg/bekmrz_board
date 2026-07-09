import { useMemo, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import type { DayMark, Project, Task } from '../types'
import { dayInTaskRange, formatDayTitle } from '../format'
import { ensureNotifyPermission } from '../notify'
import { Scrim } from './modalKit'
import { IconClose, IconStar, IconBell, IconLink } from './Icons'

interface Props {
  iso: string | null
  tasks: Task[]
  projects: Project[]
  mark: DayMark
  onClose: () => void
  onToggleImportant: (important: boolean) => void
  onToggleReminder: (reminder: boolean) => void
  onSetNote: (note: string) => void
  onAttachTask: (taskId: string) => void
  onDetachTask: (taskId: string) => void
  onOpenTask: (task: Task) => void
}

/** Единая модалка дня для всех календарей: отметки дня + задачи всех проектов. */
export function DayModal({
  iso,
  tasks,
  projects,
  mark,
  onClose,
  onToggleImportant,
  onToggleReminder,
  onSetNote,
  onAttachTask,
  onDetachTask,
  onOpenTask,
}: Props) {
  const [adding, setAdding] = useState(false)

  const projById = useMemo(() => {
    const m: Record<string, Project> = {}
    for (const p of projects) m[p.id] = p
    return m
  }, [projects])

  const { onDay, others } = useMemo(() => {
    if (!iso) return { onDay: [], others: [] }
    const on: Task[] = []
    const off: Task[] = []
    for (const t of tasks) {
      if (dayInTaskRange(iso, t.startDate, t.endDate)) on.push(t)
      else off.push(t)
    }
    return { onDay: on, others: off }
  }, [iso, tasks])

  const handleReminder = async () => {
    const next = !mark.reminder
    if (next) {
      const ok = await ensureNotifyPermission()
      if (!ok) {
        alert(
          'Уведомления запрещены в браузере. Разрешите их в настройках сайта.',
        )
        return
      }
    }
    onToggleReminder(next)
  }

  const colorOf = (t: Task) => projById[t.projectId]?.color ?? '#8a8a90'
  const nameOf = (t: Task) => projById[t.projectId]?.title ?? ''

  return (
    <AnimatePresence>
      {iso && (
        <Scrim onClose={onClose}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold capitalize tracking-tight">
              {formatDayTitle(iso)}
            </h2>
            <button
              className="btn btn-ghost grid h-8 w-8 place-items-center rounded-xl2 p-0"
              onClick={onClose}
              aria-label="Закрыть"
            >
              <IconClose className="h-[18px] w-[18px]" />
            </button>
          </div>

          {/* Отметки дня */}
          <div className="mb-4 flex gap-2.5">
            <button
              className="btn flex-1 justify-center"
              onClick={() => onToggleImportant(!mark.important)}
              style={
                mark.important
                  ? {
                      background: 'rgba(234,179,8,0.14)',
                      borderColor: 'rgba(234,179,8,0.5)',
                      color: '#f0d68a',
                    }
                  : undefined
              }
            >
              <IconStar className="h-[16px] w-[16px]" />
              {mark.important ? 'Важный день' : 'Отметить важным'}
            </button>
            <button
              className="btn flex-1 justify-center"
              onClick={handleReminder}
              style={
                mark.reminder
                  ? {
                      background: 'rgba(255,255,255,0.12)',
                      borderColor: 'rgba(255,255,255,0.4)',
                      color: '#fff',
                    }
                  : undefined
              }
            >
              <IconBell className="h-[16px] w-[16px]" />
              {mark.reminder ? 'Напоминание вкл.' : 'Напомнить'}
            </button>
          </div>

          {/* Заметка */}
          <textarea
            className="textarea mb-4"
            placeholder="Заметка на день..."
            value={mark.note ?? ''}
            onChange={(e) => onSetNote(e.target.value)}
          />

          {/* Задачи на этот день */}
          <div className="text-dim mb-2 text-xs font-semibold uppercase tracking-wide">
            Задачи на этот день ({onDay.length})
          </div>
          <div className="mb-3 flex flex-col gap-2">
            {onDay.length === 0 && (
              <div className="text-faint rounded-xl2 border border-dashed border-white/10 px-3 py-4 text-center text-[13px]">
                Пока нет задач на этот день
              </div>
            )}
            {onDay.map((t) => {
              const c = colorOf(t)
              return (
                <div
                  key={t.id}
                  className="flex items-center gap-2 rounded-xl2 border p-2.5"
                  style={{
                    borderColor: c + '44',
                    background: `linear-gradient(90deg, ${c}1f, ${c}0d)`,
                    borderLeft: `3px solid ${c}`,
                  }}
                >
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => onOpenTask(t)}
                  >
                    <div className="truncate text-[13px] font-semibold">
                      {t.title}
                    </div>
                    <div
                      className="mt-0.5 truncate text-[11.5px]"
                      style={{ color: c }}
                    >
                      {nameOf(t)}
                    </div>
                  </button>
                  <button
                    className="btn btn-ghost h-7 shrink-0 px-2 text-[12px]"
                    onClick={() => onDetachTask(t.id)}
                    title="Открепить от дня"
                  >
                    Открепить
                  </button>
                </div>
              )
            })}
          </div>

          {/* Прикрепить существующую задачу */}
          {!adding ? (
            <button
              className="column-add flex w-full items-center justify-center gap-2 rounded-xl2 p-2.5 text-sm font-semibold"
              onClick={() => setAdding(true)}
            >
              <IconLink className="h-4 w-4" />
              Прикрепить задачу к этому дню
            </button>
          ) : (
            <div className="rounded-xl2 border border-white/10 bg-white/[0.02] p-2">
              <div className="text-dim mb-1.5 px-1 text-[12px] font-semibold">
                Выберите задачу:
              </div>
              <div className="scroll-thin flex max-h-48 flex-col gap-1 overflow-y-auto">
                {others.length === 0 && (
                  <div className="text-faint px-2 py-3 text-center text-[13px]">
                    Все задачи уже привязаны к датам
                  </div>
                )}
                {others.map((t) => {
                  const c = colorOf(t)
                  return (
                    <button
                      key={t.id}
                      className="flex items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] transition hover:bg-white/5"
                      onClick={() => {
                        onAttachTask(t.id)
                        setAdding(false)
                      }}
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ background: c }}
                      />
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                      <span className="text-faint shrink-0 text-[11px]">
                        {nameOf(t)}
                      </span>
                    </button>
                  )
                })}
              </div>
              <button
                className="btn btn-ghost mt-1 w-full justify-center text-[13px]"
                onClick={() => setAdding(false)}
              >
                Отмена
              </button>
            </div>
          )}
        </Scrim>
      )}
    </AnimatePresence>
  )
}
