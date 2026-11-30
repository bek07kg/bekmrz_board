import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, BellOff, CalendarDays } from 'lucide-react'
import type { ReminderItem } from '@shared/api'
import { rpc } from '../lib/api'
import { useNavigate } from '../nav'
import { addDays, humanStamp, localStamp } from './time'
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
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                <BellOff size={22} className="text-white/25" />
                <div className="text-[13px] text-white/60">Напоминаний нет</div>
                <div className="text-[12px] leading-relaxed text-white/35">
                  Задайте время в поле «Напомнить» у задачи или у своего дела в календаре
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
                        <button
                          key={`${r.kind}:${r.id}`}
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
                      ))}
                    </div>
                  )
                })}
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  )
}
