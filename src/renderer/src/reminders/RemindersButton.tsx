import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, BellOff, BellPlus, CalendarDays, X } from 'lucide-react'
import type { ReminderItem } from '@shared/api'
import { rpc } from '../lib/api'
import { useNavigate } from '../nav'
import { addDays, at, humanStamp, localStamp, untilText } from './time'
import { SpaceIcon } from '../ui/SpaceIcon'

const REFRESH_MS = 60_000
const POPOVER_W = 360

type GroupKey = 'missed' | 'today' | 'later' | 'shown'
const GROUPS: { key: GroupKey; title: string }[] = [
  { key: 'missed', title: 'Пропущенные' },
  { key: 'today', title: 'Сегодня' },
  { key: 'later', title: 'Позже' },
  { key: 'shown', title: 'Недавно показанные' },
]

function groupOf(r: ReminderItem, nowStamp: string, endOfToday: string): GroupKey {
  if (r.reminded) return 'shown'
  if (r.remindAt < nowStamp) return 'missed'
  if (r.remindAt <= endOfToday) return 'today'
  return 'later'
}

/** Кнопка-колокольчик на карте: счётчик ближайших напоминаний и их список. */
export function RemindersButton() {
  const navigate = useNavigate()
  const [items, setItems] = useState<ReminderItem[]>([])
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  const refresh = useCallback(async () => {
    try {
      const list = await rpc('reminders.list')
      setItems(list)
      setNow(new Date())
    } catch (err) {
      console.error('[reminders]', err)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const id = setInterval(() => void refresh(), REFRESH_MS)
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    const offData = window.api.on('data-replaced', () => void refresh())
    const offChanged = window.api.on('data-changed', () => void refresh())
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', onFocus)
      offData()
      offChanged()
    }
  }, [refresh])

  useEffect(() => {
    if (open) void refresh()
  }, [open, refresh])

  // Позиция под кнопкой (поповер в портале — чтобы не обрезался и не попал под backdrop-filter панели).
  const place = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    const right = Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - POPOVER_W - 8))
    setPos({ top: r.bottom + 8, right })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const nowStamp = localStamp(now)
  const soon = localStamp(addDays(now, 1))
  const endOfToday = `${nowStamp.slice(0, 10)}T23:59`
  const pending = items.filter((r) => !r.reminded && r.remindAt <= soon)
  const hasMissed = pending.some((r) => r.remindAt < nowStamp)

  const grouped = new Map<GroupKey, ReminderItem[]>()
  for (const r of items) {
    const g = groupOf(r, nowStamp, endOfToday)
    grouped.set(g, [...(grouped.get(g) ?? []), r])
  }
  // Показанные — свежие сверху.
  grouped.get('shown')?.reverse()

  const removeEvent = async (id: string) => {
    await rpc('events.remove', id)
    void refresh()
  }

  const openItem = (r: ReminderItem) => {
    setOpen(false)
    if (r.kind === 'event') navigate({ screen: 'calendar', date: r.date ?? undefined })
    else if (r.nodeId) navigate({ screen: 'space', nodeId: r.nodeId, taskId: r.id })
  }

  return (
    <>
      <button
        ref={btnRef}
        className={`bar-btn icon relative ${open ? '!bg-white/10 !text-white' : ''}`}
        title="Напоминания"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell size={16} />
        {pending.length > 0 && (
          <span
            className={`absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none tabular-nums ring-2 ring-[#121215] ${
              hasMissed ? 'bg-rose-500 text-white' : 'bg-white text-black'
            }`}
          >
            {pending.length > 99 ? '99+' : pending.length}
          </span>
        )}
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={popRef}
            className="popover fixed z-50 flex max-h-[min(560px,calc(100vh-90px))] flex-col overflow-hidden"
            style={{ top: pos.top, right: pos.right, width: POPOVER_W }}
          >
            <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
              <Bell size={15} className="text-white/60" />
              <span className="text-[13.5px] font-semibold">Напоминания</span>
              {pending.length > 0 && (
                <span className="ml-auto text-[11.5px] text-white/40">в ближайшие сутки: {pending.length}</span>
              )}
            </div>

            {items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-7 text-center">
                <BellOff size={22} className="text-white/25" />
                <div className="text-[13px] text-white/60">Напоминаний нет</div>
                <div className="text-[12px] leading-relaxed text-white/35">
                  Поставьте напоминание себе ниже — или в поле «Напомнить» у задачи
                </div>
              </div>
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {GROUPS.map(({ key, title }) => {
                  const list = grouped.get(key)
                  if (!list?.length) return null
                  return (
                    <div key={key} className="mb-1 last:mb-0">
                      <div
                        className={`px-2.5 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wider ${
                          key === 'missed' ? 'text-rose-400/80' : 'text-white/35'
                        }`}
                      >
                        {title}
                      </div>
                      {list.map((r) => (
                        <div key={`${r.kind}:${r.id}`} className="rem-row relative">
                        <button
                          onClick={() => openItem(r)}
                          className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/[0.06] ${
                            key === 'shown' ? 'opacity-60 hover:opacity-100' : ''
                          }`}
                        >
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[0.6rem] text-[15px]"
                            style={{
                              background: `color-mix(in srgb, ${r.spaceColor} 16%, #000)`,
                              border: `1px solid color-mix(in srgb, ${r.spaceColor} 35%, transparent)`,
                            }}
                          >
                            {r.spaceIcon ? <SpaceIcon icon={r.spaceIcon} size={15} /> : r.kind === 'event' ? <CalendarDays size={15} className="sp-icon" /> : '•'}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-white/90">
                              {r.title || 'Без названия'}
                            </span>
                            <span className="block truncate text-[11.5px] text-white/40">
                              {r.kind === 'event'
                                ? ['Дело в календаре', r.spaceTitle].filter(Boolean).join(' · ')
                                : r.spaceTitle || 'Пространство'}
                            </span>
                          </span>
                          <span
                            className={`shrink-0 text-[11.5px] tabular-nums ${
                              key === 'missed' ? 'text-rose-400' : key === 'today' ? 'text-white/80' : 'text-white/45'
                            }`}
                          >
                            {humanStamp(r.remindAt, now)}
                          </span>
                        </button>
                        {r.kind === 'event' && !r.nodeId && (
                          <button className="rem-del" title="Удалить напоминание" onClick={() => void removeEvent(r.id)}>
                            <X size={13} />
                          </button>
                        )}
                        </div>
                      ))}
                    </div>
                  )
                })}
              </div>
            )}

            <QuickReminder now={now} onCreated={() => void refresh()} />
          </div>,
          document.body,
        )}
    </>
  )
}

// ── Напомнить себе ─────────────────────────────────────────

const round5 = (d: Date) => {
  const r = new Date(d)
  r.setSeconds(0, 0)
  r.setMinutes(Math.ceil(r.getMinutes() / 5) * 5)
  return r
}

/** Быстрые варианты времени. */
function presets(now: Date): { label: string; stamp: string }[] {
  const today = localStamp(now).slice(0, 10)
  const tomorrow = localStamp(addDays(now, 1)).slice(0, 10)
  const tonight = at(today, '19:00') > localStamp(now)
  return [
    { label: 'Через 30 мин', stamp: localStamp(round5(new Date(now.getTime() + 30 * 60_000))) },
    { label: 'Через час', stamp: localStamp(round5(new Date(now.getTime() + 60 * 60_000))) },
    { label: tonight ? 'Вечером' : 'Завтра вечером', stamp: at(tonight ? today : tomorrow, '19:00') },
    { label: 'Завтра утром', stamp: at(tomorrow, '09:00') },
  ]
}

/**
 * Своё напоминание: текст + время. Сохраняется как «своё дело» общего календаря (без модуля)
 * с напоминанием — придёт уведомлением в это время.
 */
function QuickReminder({ now, onCreated }: { now: Date; onCreated: () => void }) {
  const [title, setTitle] = useState('')
  const [stamp, setStamp] = useState(() => localStamp(round5(new Date(now.getTime() + 60 * 60_000))))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [date, time] = stamp.split('T')
  const past = stamp <= localStamp(new Date())

  const submit = async () => {
    const t = title.trim()
    if (!t || busy) return
    if (past) {
      setError('Это время уже прошло')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await rpc('events.create', { title: t, date, time, remindAt: stamp, nodeId: null })
      setTitle('')
      setDone(true)
      setTimeout(() => setDone(false), 1800)
      onCreated()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rem-quick border-t border-white/[0.06] p-3">
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/40">
        <BellPlus size={13} /> Напомнить себе
      </div>
      <input
        className="input !h-9 text-[13px]"
        placeholder="О чём напомнить…"
        value={title}
        onChange={(e) => {
          setTitle(e.target.value)
          setError(null)
        }}
        onKeyDown={(e) => e.key === 'Enter' && void submit()}
      />
      <div className="mt-2 flex flex-wrap gap-1">
        {presets(now).map((p) => (
          <button key={p.label} type="button" className={`rem-chip ${p.stamp === stamp ? 'is-on' : ''}`} onClick={() => setStamp(p.stamp)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <input
          type="date"
          className="input !h-9 min-w-0 flex-1 text-[13px]"
          value={date}
          onChange={(e) => e.target.value && setStamp(at(e.target.value, time))}
        />
        <input
          type="time"
          className="input !h-9 !w-[92px] text-[13px]"
          value={time}
          onChange={(e) => e.target.value && setStamp(at(date, e.target.value))}
        />
        <button
          className="btn btn-primary !h-9 shrink-0 px-3 text-[13px]"
          disabled={!title.trim() || busy}
          onClick={() => void submit()}
        >
          {done ? 'Готово ✓' : 'Напомнить'}
        </button>
      </div>
      <div className={`mt-1.5 text-[11.5px] ${error || past ? 'text-rose-300' : 'text-white/35'}`}>
        {error ?? (past ? 'Это время уже прошло' : `${humanStamp(stamp, new Date())} · ${untilText(stamp, new Date())} · будет и в календаре`)}
      </div>
    </div>
  )
}
