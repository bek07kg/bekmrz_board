import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  BellRing,
  CalendarPlus,
  CheckCircle2,
  ChevronRight,
  Circle,
  ListChecks,
  Loader2,
  Map as MapIcon,
  Pencil,
  Plus,
  Star,
} from 'lucide-react'
import type { CalEvent, CalEventPatch, CalendarTask, DayMark, NewCalEvent } from '@shared/api'
import { rpc } from '../lib/api'
import { plural } from '../lib/format'
import { humanStamp } from '../reminders/time'
import { Field } from '../ui/pickers'
import { EventEditor } from './EventEditor'
import { GENERAL_COLOR, fullName, type SpaceInfo } from './spaces'
import { SpaceIcon } from '../ui/SpaceIcon'

const SAVE_DELAY = 500

/** Что сейчас редактируется в разделе «Мои дела»: новое дело или id существующего. */
export type EditTarget = 'new' | string | null

export function DayPanel({
  date,
  today,
  tasks,
  events,
  mark,
  spaces,
  spaceById,
  fixedNodeId,
  spaceId,
  initialEdit = null,
  onSpaceChange,
  onMarkChange,
  onChanged,
  onOpenTask,
  onOpenSpace,
  onGoToMap,
}: {
  date: string
  today: string
  tasks: CalendarTask[]
  events: CalEvent[]
  mark: DayMark | undefined
  /** Куда можно добавить задачу (в календаре модуля — только он сам). */
  spaces: SpaceInfo[]
  spaceById: Map<string, SpaceInfo>
  /** Календарь модуля: новые дела и задачи — только в этот модуль. */
  fixedNodeId: string | null
  spaceId: string | null
  /** Сразу открыть форму: новое дело или правку дела. */
  initialEdit?: EditTarget
  onSpaceChange: (id: string) => void
  onMarkChange: (m: DayMark) => void
  onChanged: () => Promise<void> | void
  onOpenTask: (t: CalendarTask) => void
  /** Перейти к модулю дела (только в общем календаре). */
  onOpenSpace?: (nodeId: string) => void
  onGoToMap?: () => void
}) {
  const [important, setImportant] = useState(mark?.important ?? false)
  const [note, setNote] = useState(mark?.note ?? '')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')

  // ── Заметка: автосохранение с задержкой ──
  const markRef = useRef(onMarkChange)
  markRef.current = onMarkChange
  const pending = useRef<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  /** Сколько сохранений отметки ещё в пути. */
  const inflight = useRef(0)
  const noteRef = useRef<HTMLTextAreaElement>(null)

  // Отметку поменяли снаружи (агент через MCP) — подтянуть, если пользователь сейчас её не редактирует.
  useEffect(() => {
    if (pending.current !== null || inflight.current > 0) return
    if (document.activeElement === noteRef.current) return
    setImportant(mark?.important ?? false)
    setNote(mark?.note ?? '')
  }, [mark?.important, mark?.note])

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    if (pending.current === null) return
    const value = pending.current
    pending.current = null
    inflight.current++
    void rpc('calendar.setMark', date, { note: value })
      .then((m) => {
        markRef.current(m)
        if (pending.current === null) setStatus('saved')
      })
      .finally(() => inflight.current--)
  }, [date])

  useEffect(() => () => flush(), [flush])

  const changeNote = (v: string) => {
    setNote(v)
    setStatus('saving')
    pending.current = v
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, SAVE_DELAY)
  }

  const toggleImportant = () => {
    const next = !important
    setImportant(next)
    // отправляем и актуальную заметку, чтобы не потерять несохранённый текст
    window.clearTimeout(timer.current)
    const hadPending = pending.current !== null
    pending.current = null
    inflight.current++
    void rpc('calendar.setMark', date, { important: next, note })
      .then((m) => {
        markRef.current(m)
        if (hadPending) setStatus('saved')
      })
      .finally(() => inflight.current--)
  }

  // ── Свои дела ──
  const [edit, setEdit] = useState<EditTarget>(initialEdit)
  // Дело удалили снаружи, пока его форма открыта, — закрыть форму.
  useEffect(() => {
    if (edit && edit !== 'new' && !events.some((e) => e.id === edit)) setEdit(null)
  }, [edit, events])

  const createEvent = async (input: NewCalEvent) => {
    await rpc('events.create', input)
    await onChanged()
  }
  const updateEvent = async (id: string, patch: CalEventPatch) => {
    await rpc('events.update', id, patch)
    await onChanged()
  }
  const removeEvent = async (id: string) => {
    await rpc('events.remove', id)
    await onChanged()
  }
  const toggleDone = (e: CalEvent) => void updateEvent(e.id, { done: !e.done }).catch(console.error)

  const editorProps = {
    date,
    defaultNodeId: fixedNodeId,
    nodeChoices: fixedNodeId ? null : spaces,
    onCreate: createEvent,
    onUpdate: updateEvent,
    onDelete: removeEvent,
    onClose: () => setEdit(null),
  }

  // ── Новая задача ──
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const activeSpace = spaces.find((s) => s.id === spaceId) ?? spaces[0]

  const addTask = async () => {
    const t = title.trim()
    if (!t || !activeSpace || busy) return
    setBusy(true)
    setError('')
    try {
      const board = await rpc('board.load', activeSpace.id)
      const columns = [...board.columns].sort((a, b) => a.position - b.position)
      const column = columns.find((c) => !c.isDone) ?? columns[0]
      if (!column) throw new Error('В этом пространстве нет колонок — добавьте колонку на доске.')
      const task = await rpc('tasks.create', { nodeId: activeSpace.id, columnId: column.id, title: t })
      await rpc('tasks.update', task.id, { dueDate: date })
      setTitle('')
      await onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось добавить задачу')
    } finally {
      setBusy(false)
    }
  }

  const doneCount = tasks.filter((t) => t.done).length
  const isPast = date < today
  const summary = [
    tasks.length ? `${tasks.length} ${plural(tasks.length, ['задача', 'задачи', 'задач'])} · ${doneCount} выполнено` : '',
    events.length ? `${events.length} ${plural(events.length, ['дело', 'дела', 'дел'])}` : '',
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="flex flex-col gap-6">
      {/* Отметка дня */}
      <div className="flex items-center gap-3">
        <button className={`cal-star-toggle ${important ? 'is-on' : ''}`} onClick={toggleImportant}>
          <Star size={15} className={important ? 'fill-amber-300 text-amber-300' : ''} />
          Важный день
        </button>
        <span className="text-[12.5px] text-white/40">{summary || 'Пока пусто'}</span>
      </div>

      {/* Мои дела */}
      <section className="flex flex-col gap-1.5">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wider text-white/40">Мои дела</span>
          {edit !== 'new' && (
            <button className="btn btn-sm ml-auto !bg-white/[0.06]" onClick={() => setEdit('new')}>
              <CalendarPlus size={14} /> Новое дело
            </button>
          )}
        </div>

        {edit === 'new' && (
          <div className="cal-ev-form">
            <EventEditor key="new" {...editorProps} />
          </div>
        )}

        {events.length === 0 && edit !== 'new' && (
          <button
            className="rounded-2xl border border-dashed border-white/[0.08] px-4 py-3 text-left text-[13px] text-white/40 transition hover:border-white/20 hover:text-white/70"
            onClick={() => setEdit('new')}
          >
            Своих дел на этот день нет — добавьте встречу, звонок или напоминание себе
          </button>
        )}

        {events.map((ev) =>
          edit === ev.id ? (
            <div key={ev.id} className="cal-ev-form">
              <EventEditor key={ev.id} event={ev} {...editorProps} />
            </div>
          ) : (
            <EventRow
              key={ev.id}
              event={ev}
              overdue={isPast && !ev.done}
              space={ev.nodeId ? spaceById.get(ev.nodeId) : undefined}
              showSpace={!fixedNodeId}
              onToggle={() => toggleDone(ev)}
              onEdit={() => setEdit(ev.id)}
              onOpenSpace={onOpenSpace}
            />
          ),
        )}
      </section>

      {/* Задачи канбана */}
      {tasks.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <div className="mb-1 text-xs font-medium uppercase tracking-wider text-white/40">Задачи с доски</div>
          {tasks.map((t) => {
            const overdue = isPast && !t.done
            const stepsDone = t.steps.filter((s) => s.done).length
            return (
              <button
                key={t.id}
                className={`cal-task-row group ${overdue ? 'is-overdue' : ''}`}
                style={{ '--c': t.spaceColor } as CSSProperties}
                onClick={() => onOpenTask(t)}
                title="Открыть задачу на доске"
              >
                <div className="cal-space-icon">
                  <SpaceIcon icon={t.spaceIcon} size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11.5px] text-white/40">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: t.spaceColor }} />
                    <span className="truncate">{t.spaceTitle || 'Без названия'}</span>
                    {overdue && <span className="shrink-0 font-medium text-rose-400">· просрочено</span>}
                  </div>
                  <div
                    className={`truncate text-[14px] font-medium leading-snug ${
                      t.done ? 'text-white/40 line-through' : overdue ? 'text-rose-100' : 'text-white/90'
                    }`}
                  >
                    {t.title || 'Без названия'}
                  </div>
                </div>
                {t.steps.length > 0 && (
                  <span
                    className={`flex shrink-0 items-center gap-1 text-[11.5px] ${
                      stepsDone === t.steps.length ? 'text-emerald-400' : 'text-white/40'
                    }`}
                  >
                    <ListChecks size={13} /> {stepsDone}/{t.steps.length}
                  </span>
                )}
                {t.done ? (
                  <CheckCircle2 size={17} className="shrink-0 text-emerald-400" />
                ) : (
                  <Circle size={17} className={`shrink-0 ${overdue ? 'text-rose-400/70' : 'text-white/20'}`} />
                )}
                <ChevronRight
                  size={15}
                  className="-ml-1 shrink-0 text-white/20 transition group-hover:translate-x-0.5 group-hover:text-white/60"
                />
              </button>
            )
          })}
        </section>
      )}

      {/* Добавить задачу на доску */}
      <section className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
        <div className="mb-3 text-xs font-medium uppercase tracking-wider text-white/40">
          {fixedNodeId ? 'Добавить задачу на доску модуля' : 'Добавить задачу на доску'}
        </div>
        {spaces.length === 0 ? (
          <div className="flex items-center gap-3">
            <p className="flex-1 text-[13px] leading-relaxed text-white/50">
              Пока нет ни одного пространства. Создайте его на карте — и сюда можно будет добавлять задачи.
            </p>
            {onGoToMap && (
              <button className="btn" onClick={onGoToMap}>
                <MapIcon size={15} /> На карту
              </button>
            )}
          </div>
        ) : (
          <>
            {!fixedNodeId && (
              <div className="mb-3 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                {spaces.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`cal-space-pill ${s.id === activeSpace?.id ? 'is-active' : ''}`}
                    style={{ '--c': s.color } as CSSProperties}
                    onClick={() => onSpaceChange(s.id)}
                    title={fullName(s)}
                  >
                    <SpaceIcon icon={s.icon} size={13} />
                    <span className="truncate">{s.title}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input
                className="input"
                placeholder={`Новая задача в «${activeSpace?.title || 'Без названия'}»`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void addTask()
                }}
              />
              <button
                className="btn btn-primary !h-10 disabled:opacity-40"
                onClick={() => void addTask()}
                disabled={busy || !title.trim()}
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                Добавить
              </button>
            </div>
            {error && <p className="mt-2 text-[12.5px] text-rose-400">{error}</p>}
          </>
        )}
      </section>

      {/* Заметка */}
      <Field label="Заметка дня">
        <textarea
          ref={noteRef}
          className="input selectable min-h-28 resize-y leading-relaxed"
          rows={4}
          placeholder="Что важно помнить об этом дне…"
          value={note}
          onChange={(e) => changeNote(e.target.value)}
          onBlur={flush}
        />
      </Field>
      <div className="-mt-4 h-3 text-right text-[11px] text-white/30">
        {status === 'saving' ? 'Сохраняю…' : status === 'saved' ? 'Сохранено' : ''}
      </div>
    </div>
  )
}

// ── Строка своего дела ─────────────────────────────────────

function EventRow({
  event: ev,
  overdue,
  space,
  showSpace,
  onToggle,
  onEdit,
  onOpenSpace,
}: {
  event: CalEvent
  overdue: boolean
  space: SpaceInfo | undefined
  showSpace: boolean
  onToggle: () => void
  onEdit: () => void
  onOpenSpace?: (nodeId: string) => void
}) {
  const color = space?.color ?? GENERAL_COLOR
  const firstLine = ev.note.trim().split(/\r?\n/)[0]
  return (
    <div
      role="button"
      tabIndex={0}
      className={`cal-ev-row group ${overdue ? 'is-overdue' : ''} ${ev.done ? 'is-done' : ''}`}
      style={{ '--c': color } as CSSProperties}
      onClick={onEdit}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          onEdit()
        }
      }}
      title="Изменить дело"
    >
      <button
        type="button"
        className="cal-ev-check"
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
        title={ev.done ? 'Вернуть в работу' : 'Отметить выполненным'}
        aria-pressed={ev.done}
      >
        {ev.done ? (
          <CheckCircle2 size={18} className="text-emerald-400" />
        ) : (
          <Circle size={18} className={overdue ? 'text-rose-400/70' : 'text-white/30'} />
        )}
      </button>
      <span className="cal-ev-time">{ev.time ?? 'весь день'}</span>
      <div className="min-w-0 flex-1">
        <div
          className={`truncate text-[14px] font-medium leading-snug ${
            ev.done ? 'text-white/40 line-through' : overdue ? 'text-rose-100' : 'text-white/90'
          }`}
        >
          {ev.title || 'Без названия'}
        </div>
        {(firstLine || ev.remindAt || (showSpace && space) || overdue) && (
          <div className="mt-0.5 flex min-w-0 items-center gap-2 text-[11.5px] text-white/40">
            {showSpace && space && (
              <button
                type="button"
                className="flex min-w-0 shrink-0 items-center gap-1 rounded-md hover:text-white/80 disabled:pointer-events-none"
                disabled={!onOpenSpace}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenSpace?.(space.id)
                }}
                title={`Открыть «${fullName(space)}»`}
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: space.color }} />
                <span className="max-w-40 truncate">
                  {space.title}
                </span>
              </button>
            )}
            {overdue && <span className="shrink-0 font-medium text-rose-400">просрочено</span>}
            {ev.remindAt && (
              <span
                className={`flex shrink-0 items-center gap-1 ${ev.reminded ? 'text-white/30' : 'text-white/55'}`}
                title={ev.reminded ? 'Напоминание показано' : 'Напомню'}
              >
                <BellRing size={11} /> {humanStamp(ev.remindAt)}
              </span>
            )}
            {firstLine && <span className="truncate">{firstLine}</span>}
          </div>
        )}
      </div>
      <Pencil size={14} className="shrink-0 text-white/0 transition group-hover:text-white/40" />
    </div>
  )
}
