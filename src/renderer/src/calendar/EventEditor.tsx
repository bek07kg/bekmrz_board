import { useState } from 'react'
import { Clock, Loader2, Trash2, X } from 'lucide-react'
import type { CalEvent, CalEventPatch, NewCalEvent } from '@shared/api'
import { ReminderPicker, eventPresets } from '../reminders/ReminderField'
import { useConfirm } from '../ui/Modal'
import { Field } from '../ui/pickers'
import { fullName, type SpaceInfo } from './spaces'
import { iconText } from '@shared/icons'

interface Draft {
  title: string
  date: string
  time: string
  note: string
  remindAt: string | null
  nodeId: string | null
}

/**
 * Форма своего дела: создание (event не задан) или правка.
 * nodeChoices — список модулей для нового дела (глобальный календарь); null — модуль фиксирован.
 */
export function EventEditor({
  event,
  date,
  defaultNodeId,
  nodeChoices,
  onCreate,
  onUpdate,
  onDelete,
  onClose,
}: {
  event?: CalEvent
  date: string
  defaultNodeId: string | null
  nodeChoices: SpaceInfo[] | null
  onCreate: (input: NewCalEvent) => Promise<void>
  onUpdate: (id: string, patch: CalEventPatch) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onClose: () => void
}) {
  const confirm = useConfirm()
  const [d, setD] = useState<Draft>(() => ({
    title: event?.title ?? '',
    date: event?.date ?? date,
    time: event?.time ?? '',
    note: event?.note ?? '',
    remindAt: event?.remindAt ?? null,
    nodeId: event ? event.nodeId : defaultNodeId,
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((cur) => ({ ...cur, [k]: v }))

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  const save = () => {
    const title = d.title.trim()
    if (!title || !d.date || busy) return
    const time = d.time || null
    if (!event) {
      void run(() => onCreate({ nodeId: d.nodeId, title, date: d.date, time, note: d.note, remindAt: d.remindAt }))
      return
    }
    const patch: CalEventPatch = {}
    if (title !== event.title) patch.title = title
    if (d.date !== event.date) patch.date = d.date
    if (time !== event.time) patch.time = time
    if (d.note !== event.note) patch.note = d.note
    if (d.remindAt !== event.remindAt) patch.remindAt = d.remindAt
    if (Object.keys(patch).length === 0) return onClose()
    void run(() => onUpdate(event.id, patch))
  }

  const remove = async () => {
    if (!event) return
    const ok = await confirm({ title: 'Удалить дело?', text: `«${event.title}» исчезнет из календаря.`, okText: 'Удалить', danger: true })
    if (ok) void run(() => onDelete(event.id))
  }

  const reminded = !!event && event.reminded && d.remindAt === event.remindAt

  return (
    <div
      className="cal-ev-editor flex flex-col gap-4"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          save()
        }
      }}
    >
      <input
        autoFocus
        className="input !h-11 !text-[15px] font-medium"
        placeholder="Что нужно сделать?"
        value={d.title}
        onChange={(e) => set('title', e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            save()
          }
        }}
      />

      <div className="flex flex-wrap gap-3">
        <Field label="Дата">
          <input
            type="date"
            className="input !w-auto [color-scheme:dark]"
            value={d.date}
            onChange={(e) => e.target.value && set('date', e.target.value)}
          />
        </Field>
        <Field label="Время">
          <div className="flex items-center gap-1.5">
            <input
              type="time"
              className="input !w-auto [color-scheme:dark]"
              value={d.time}
              onChange={(e) => set('time', e.target.value)}
            />
            {d.time ? (
              <button
                type="button"
                className="icon-btn"
                title="Весь день (без времени)"
                onClick={(e) => {
                  e.preventDefault()
                  set('time', '')
                }}
              >
                <X size={15} />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 pl-1 text-[12px] text-white/35">
                <Clock size={12} /> весь день
              </span>
            )}
          </div>
        </Field>
        {!event && nodeChoices && nodeChoices.length > 0 && (
          <Field label="Модуль">
            <select
              className="input !w-auto max-w-64 [color-scheme:dark]"
              value={d.nodeId ?? ''}
              onChange={(e) => set('nodeId', e.target.value || null)}
            >
              <option value="">Общее — без модуля</option>
              {nodeChoices.map((s) => (
                <option key={s.id} value={s.id}>
                  {iconText(s.icon) ? `${iconText(s.icon)} ` : ''}
                  {fullName(s)}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      <ReminderPicker
        value={d.remindAt}
        reminded={reminded}
        presets={(now) => eventPresets(d.date, d.time || null, now)}
        onChange={(v) => set('remindAt', v)}
      />

      <Field label="Заметка">
        <textarea
          className="input selectable min-h-20 resize-y leading-relaxed"
          rows={3}
          placeholder="Подробности, адрес, ссылка…"
          value={d.note}
          onChange={(e) => set('note', e.target.value)}
        />
      </Field>

      {error && <p className="-mt-2 text-[12.5px] text-rose-400">{error}</p>}

      <div className="flex items-center gap-2">
        {event && (
          <button type="button" className="btn btn-ghost-danger" onClick={() => void remove()} disabled={busy}>
            <Trash2 size={15} /> Удалить
          </button>
        )}
        <span className="ml-auto hidden text-[11px] text-white/25 sm:inline">Ctrl+Enter — сохранить</span>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          Отмена
        </button>
        <button
          type="button"
          className="btn btn-primary disabled:opacity-40"
          onClick={save}
          disabled={busy || !d.title.trim() || !d.date}
        >
          {busy && <Loader2 size={15} className="animate-spin" />}
          {event ? 'Сохранить' : 'Добавить дело'}
        </button>
      </div>
    </div>
  )
}
