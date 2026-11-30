import { useEffect, useState } from 'react'
import { BellRing, Check, X } from 'lucide-react'
import type { Task, TaskPatch } from '@shared/api'
import { Field } from '../ui/pickers'
import { addDays, at, localStamp, untilText } from './time'

export interface ReminderPreset {
  label: string
  value: string
  /** Пересчитать значение в момент клика (для «через час»). */
  fresh?: () => string
}

/** Сдвинуть локальную метку 'YYYY-MM-DDTHH:mm' на минуты. */
function shiftStamp(stamp: string, minutes: number): string {
  const [date, time = '00:00'] = stamp.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return localStamp(new Date(y, m - 1, d, hh, mm + minutes))
}

const inHour = (now: Date): ReminderPreset => ({
  label: 'Через 1 час',
  value: localStamp(new Date(now.getTime() + 3600_000)),
  fresh: () => localStamp(new Date(Date.now() + 3600_000)),
})

/** Быстрые варианты для задачи (относительно «сейчас» и срока). */
function taskPresets(dueDate: string | null, now: Date): ReminderPreset[] {
  const nowStamp = localStamp(now)
  const today = nowStamp.slice(0, 10)
  const list: ReminderPreset[] = [inHour(now)]
  const evening = at(today, '18:00')
  if (evening > nowStamp) list.push({ label: 'Сегодня в 18:00', value: evening })
  list.push({ label: 'Завтра в 9:00', value: at(localStamp(addDays(now, 1)).slice(0, 10), '09:00') })
  if (dueDate) {
    const onDue = at(dueDate, '09:00')
    if (onDue > nowStamp) list.push({ label: 'В день срока в 9:00', value: onDue })
  }
  return list
}

/** Быстрые варианты для своего дела в календаре (относительно его даты и времени). */
export function eventPresets(date: string, time: string | null, now: Date): ReminderPreset[] {
  const nowStamp = localStamp(now)
  const list: ReminderPreset[] = []
  if (time) {
    const start = at(date, time)
    list.push({ label: 'В момент начала', value: start })
    list.push({ label: 'За 15 минут', value: shiftStamp(start, -15) })
    list.push({ label: 'За 1 час', value: shiftStamp(start, -60) })
  }
  if (!time || time > '09:00') list.push({ label: 'В этот день в 9:00', value: at(date, '09:00') })
  list.push({ label: 'Накануне в 18:00', value: shiftStamp(at(date, '18:00'), -24 * 60) })
  const future = list.filter((p) => p.value > nowStamp)
  // Дело уже прошло или вот-вот — пусть хотя бы «через час» будет под рукой.
  return future.length ? future : [inHour(now)]
}

/** Тик раз в минуту, чтобы варианты и «через N мин» не устаревали при открытом окне. */
function useMinuteNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

/** Поле «Напомнить»: дата+время, быстрые варианты, сброс. Общее для задач и своих дел. */
export function ReminderPicker({
  value,
  reminded,
  presets,
  onChange,
  label = 'Напомнить',
}: {
  value: string | null
  reminded: boolean
  /** Варианты для текущего момента времени. */
  presets: (now: Date) => ReminderPreset[]
  onChange: (v: string | null) => void
  label?: string
}) {
  const now = useMinuteNow()
  const set = (v: string | null) => {
    if (v !== value) onChange(v)
  }

  return (
    <Field label={label}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="datetime-local"
          className="input !w-auto [color-scheme:dark]"
          value={value ?? ''}
          onChange={(e) => set(e.target.value ? e.target.value.slice(0, 16) : null)}
        />
        {value && (
          <button
            type="button"
            className="icon-btn"
            onClick={(e) => {
              e.preventDefault()
              set(null)
            }}
            title="Убрать напоминание"
          >
            <X size={15} />
          </button>
        )}
        {value && reminded && (
          <span className="inline-flex items-center gap-1 text-[12px] font-medium text-emerald-400/90">
            <Check size={13} strokeWidth={2.5} /> Напомнено
          </span>
        )}
        {value && !reminded && (
          <span className="inline-flex items-center gap-1 text-[12px] text-white/45">
            <BellRing size={13} /> {untilText(value, now)}
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {presets(now).map((p) => {
          const active = p.value === value
          return (
            <button
              key={p.label}
              type="button"
              onClick={(e) => {
                e.preventDefault()
                set(p.fresh ? p.fresh() : p.value)
              }}
              className={`rounded-full border px-3 py-1 text-[12px] font-medium transition ${
                active
                  ? 'border-white bg-white text-black'
                  : 'border-white/[0.08] text-white/55 hover:border-white/20 hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              {p.label}
            </button>
          )
        })}
      </div>
    </Field>
  )
}

/** Поле «Напомнить» в карточке задачи. */
export function ReminderField({ task, onPatch }: { task: Task; onPatch: (p: TaskPatch) => void }) {
  return (
    <ReminderPicker
      value={task.remindAt}
      reminded={task.reminded}
      presets={(now) => taskPresets(task.dueDate, now)}
      onChange={(v) => onPatch({ remindAt: v })}
    />
  )
}
