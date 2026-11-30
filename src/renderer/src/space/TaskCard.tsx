import { Bell, CalendarDays, CheckCircle2, Flag, ListChecks, Lock, Paperclip } from 'lucide-react'
import type { Task } from '@shared/api'
import { mentionsToPlain } from '../mentions/mentions'
import { dueTone, priorityMeta, reminderLabel, relativeDay, tagColor } from './taskMeta'
import './space.css'

const MAX_TAGS = 3

const DUE_CLASS = {
  overdue: 'text-rose-400',
  today: 'text-amber-300',
  soon: 'text-white/70',
  normal: '',
} as const

export function TaskCard({ task, done, dragging }: { task: Task; done: boolean; dragging?: boolean }) {
  const stepsDone = task.steps.filter((s) => s.done).length
  const stepsTotal = task.steps.length
  const pct = stepsTotal ? Math.round((stepsDone / stepsTotal) * 100) : done ? 100 : 0
  const prio = priorityMeta(task.priority)
  const tags = task.tags ?? []
  const tone = task.dueDate ? dueTone(task.dueDate, done) : 'normal'
  const reminder = task.remindAt && !task.reminded ? task.remindAt : null
  const hasMeta =
    stepsTotal > 0 || !!task.dueDate || !!reminder || !!prio.color || task.attachments > 0 || task.agentHidden

  return (
    <article
      className={`task-card ${dragging ? 'is-dragging' : ''} ${done ? 'is-done' : ''} ${prio.color ? `prio-${prio.value}` : ''}`}
      style={prio.color ? ({ '--prio': prio.color } as React.CSSProperties) : undefined}
    >
      {prio.color && <span className="task-prio-bar" />}

      <div className="flex items-start gap-2">
        {done && <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-400" />}
        <h4 className="min-w-0 flex-1 break-words text-[13.5px] font-medium leading-snug">{task.title}</h4>
      </div>
      {task.description && <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-white/40">{mentionsToPlain(task.description)}</p>}

      {tags.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {tags.slice(0, MAX_TAGS).map((t) => (
            <span key={t} className="tag-chip max-w-[8.5rem]" style={{ '--tag': tagColor(t) } as React.CSSProperties}>
              <span>{t}</span>
            </span>
          ))}
          {tags.length > MAX_TAGS && (
            <span className="text-[11px] font-medium text-white/35" title={tags.slice(MAX_TAGS).join(', ')}>
              +{tags.length - MAX_TAGS}
            </span>
          )}
        </div>
      )}

      {hasMeta && (
        <div className="mt-2.5 flex items-center gap-3 text-[11.5px] text-white/45">
          {prio.color && (
            <span className="flex items-center" style={{ color: prio.color }} title={`Приоритет: ${prio.label.toLowerCase()}`}>
              <Flag size={12.5} fill={prio.value === 3 ? 'currentColor' : 'none'} />
            </span>
          )}
          {stepsTotal > 0 && (
            <span className={`flex items-center gap-1 tabular-nums ${stepsDone === stepsTotal ? 'text-emerald-400' : ''}`}>
              <ListChecks size={13} /> {stepsDone}/{stepsTotal}
            </span>
          )}
          {task.dueDate && (
            <span
              className={`flex items-center gap-1 ${DUE_CLASS[tone]}`}
              title={tone === 'overdue' ? 'Срок прошёл' : 'Срок'}
            >
              <CalendarDays size={13} /> {relativeDay(task.dueDate)}
            </span>
          )}
          {task.attachments > 0 && (
            <span className="flex items-center gap-1 tabular-nums" title={`Файлов: ${task.attachments}`}>
              <Paperclip size={12.5} /> {task.attachments}
            </span>
          )}
          {task.agentHidden && (
            <span className="flex items-center text-amber-300/80" title="Скрыто от агентов">
              <Lock size={12} />
            </span>
          )}
          {reminder && (
            <span className="ml-auto flex items-center text-white/50" title={`Напомнить ${reminderLabel(reminder)}`}>
              <Bell size={12.5} />
            </span>
          )}
        </div>
      )}

      {stepsTotal > 0 && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${pct}%`, background: pct === 100 ? '#34d399' : 'rgba(255,255,255,.55)' }}
          />
        </div>
      )}
    </article>
  )
}
