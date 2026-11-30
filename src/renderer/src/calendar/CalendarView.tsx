import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  AlertCircle,
  BellRing,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Star,
  StickyNote,
} from 'lucide-react'
import type { CalEvent, CalendarData, CalendarTask, DayMark } from '@shared/api'
import { rpc } from '../lib/api'
import { plural, shortDate, todayIso } from '../lib/format'
import { useNavigate } from '../nav'
import { Modal, modalDepth } from '../ui/Modal'
import { DayPanel, type EditTarget } from './DayPanel'
import { MONTHS_NOM, WEEKDAYS_SHORT, addDays, dayTitle, diffDays, monthGrid, relativeLabel, weekdayIndex } from './dates'
import { GENERAL_COLOR, loadAllSpaces, toSpaceInfo, type SpaceInfo } from './spaces'
import './calendar.css'

const MAX_CHIPS = 2
const UPCOMING_LIMIT = 6
const EMPTY: CalendarData = { tasks: [], marks: [], events: [] }

/** Что лежит в ячейке дня: своё дело или задача доски. */
type Item = { kind: 'event'; ev: CalEvent } | { kind: 'task'; t: CalendarTask }

const itemDate = (it: Item) => (it.kind === 'event' ? it.ev.date : (it.t.dueDate ?? ''))
const itemDone = (it: Item) => (it.kind === 'event' ? it.ev.done : it.t.done)
const itemKey = (it: Item) => (it.kind === 'event' ? `e:${it.ev.id}` : `t:${it.t.id}`)

function pushTo<K, V>(map: Map<K, V[]>, key: K, v: V) {
  const list = map.get(key)
  if (list) list.push(v)
  else map.set(key, [v])
}

/**
 * Месячный календарь: задачи доски со сроком + свои дела + отметки дней.
 * Без nodeId — общий (все пространства), с nodeId — календарь одного модуля.
 */
export function CalendarView({
  nodeId = null,
  initialDate,
  leading,
  embedded = false,
}: {
  nodeId?: string | null
  /** Открыть сразу этот день ('YYYY-MM-DD'), например по клику на уведомление. */
  initialDate?: string
  /** Слева в шапке (кнопка «назад», значок). */
  leading?: ReactNode
  /** Встроен во вкладку модуля: компактнее, без своей «страницы». */
  embedded?: boolean
}) {
  const navigate = useNavigate()
  const today = todayIso()
  const [cursor, setCursor] = useState(() => {
    const d = initialDate ? new Date(`${initialDate}T00:00`) : new Date()
    const ok = !Number.isNaN(d.getTime())
    return ok ? { y: d.getFullYear(), m: d.getMonth() } : { y: new Date().getFullYear(), m: new Date().getMonth() }
  })
  const [dir, setDir] = useState(0)
  const [data, setData] = useState<CalendarData>(EMPTY)
  const [overdue, setOverdue] = useState<Item[]>([])
  const [spaces, setSpaces] = useState<SpaceInfo[]>([])
  const [spaceId, setSpaceId] = useState<string | null>(nodeId)
  const [selected, setSelected] = useState<{ date: string; edit: EditTarget } | null>(() =>
    initialDate ? { date: initialDate, edit: null } : null,
  )

  const days = useMemo(() => monthGrid(cursor.y, cursor.m), [cursor])
  const monthKey = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}`
  const from = days[0]
  const to = days[days.length - 1]

  // ── Загрузка ──
  const reqId = useRef(0)
  const reload = useCallback(async () => {
    const id = ++reqId.current
    try {
      const [range, past] = await Promise.all([
        rpc('calendar.range', from, to, nodeId),
        rpc('calendar.range', '0000-01-01', addDays(today, -1), nodeId),
      ])
      if (id !== reqId.current) return
      setData(range)
      setOverdue(
        [
          ...past.events.filter((e) => !e.done).map((ev): Item => ({ kind: 'event', ev })),
          ...past.tasks.filter((t) => !t.done).map((t): Item => ({ kind: 'task', t })),
        ].sort((a, b) => itemDate(a).localeCompare(itemDate(b))),
      )
    } catch (err) {
      console.error('[calendar]', err)
    }
  }, [from, to, today, nodeId])

  useEffect(() => {
    void reload()
  }, [reload])

  const loadSpaces = useCallback(async () => {
    try {
      const list = nodeId ? [toSpaceInfo(await rpc('nodes.get', nodeId))] : await loadAllSpaces()
      setSpaces(list)
      // выбранное пространство могли удалить снаружи — тогда берём первое
      setSpaceId((cur) => (cur && list.some((s) => s.id === cur) ? cur : (list[0]?.id ?? null)))
    } catch (err) {
      console.error('[calendar]', err)
    }
  }, [nodeId])

  useEffect(() => {
    void loadSpaces()
  }, [loadSpaces])

  // Данные поменяли снаружи (агент через MCP) — тихо перечитать месяц и список пространств.
  const reloadRef = useRef(reload)
  reloadRef.current = reload
  useEffect(() => {
    const refresh = () => {
      void reloadRef.current()
      void loadSpaces()
    }
    const offChanged = window.api.on('data-changed', refresh)
    const offReplaced = window.api.on('data-replaced', refresh)
    return () => {
      offChanged()
      offReplaced()
    }
  }, [loadSpaces])

  const spaceById = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces])

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalEvent[]>()
    for (const e of data.events) pushTo(map, e.date, e)
    return map
  }, [data.events])

  const tasksByDate = useMemo(() => {
    const map = new Map<string, CalendarTask[]>()
    for (const t of data.tasks) if (t.dueDate) pushTo(map, t.dueDate, t)
    return map
  }, [data.tasks])

  const marksByDate = useMemo(() => new Map(data.marks.map((m) => [m.date, m])), [data.marks])

  const eventColor = useCallback(
    (ev: CalEvent) => (ev.nodeId ? (spaceById.get(ev.nodeId)?.color ?? GENERAL_COLOR) : GENERAL_COLOR),
    [spaceById],
  )

  // ── Навигация по месяцам ──
  const shift = useCallback((delta: number) => {
    setDir(delta)
    setCursor(({ y, m }) => {
      const d = new Date(y, m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  }, [])

  const goToday = () => {
    const d = new Date()
    const delta = (d.getFullYear() - cursor.y) * 12 + (d.getMonth() - cursor.m)
    if (delta !== 0) shift(delta)
  }

  useEffect(() => {
    if (selected) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.defaultPrevented || modalDepth() > 0 || el?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === 'ArrowLeft') shift(-1)
      else if (e.key === 'ArrowRight') shift(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, shift])

  // ── Действия ──
  const openTask = useCallback(
    (t: CalendarTask) => navigate({ screen: 'space', nodeId: t.nodeId, taskId: t.id }),
    [navigate],
  )
  const openEvent = useCallback((ev: CalEvent) => setSelected({ date: ev.date, edit: ev.id }), [])
  const openItem = useCallback(
    (it: Item) => (it.kind === 'event' ? openEvent(it.ev) : openTask(it.t)),
    [openEvent, openTask],
  )

  /** «Новое дело»: на сегодня, если смотрим текущий месяц, иначе — на 1-е число. */
  const newEvent = () => {
    const date = today.startsWith(monthKey) ? today : `${monthKey}-01`
    setSelected({ date, edit: 'new' })
  }

  const onMarkChange = useCallback((mark: DayMark) => {
    setData((d) => {
      const rest = d.marks.filter((m) => m.date !== mark.date)
      const keep = mark.important || mark.note.trim() !== ''
      return { ...d, marks: keep ? [...rest, mark].sort((a, b) => a.date.localeCompare(b.date)) : rest }
    })
  }, [])

  const closeDay = useCallback(() => setSelected(null), [])

  // ── Сводка ──
  const monthTasks = data.tasks.filter((t) => t.dueDate?.startsWith(monthKey))
  const monthDone = monthTasks.filter((t) => t.done).length
  const monthEvents = data.events.filter((e) => e.date.startsWith(monthKey))
  const summary =
    [
      monthTasks.length
        ? `${monthTasks.length} ${plural(monthTasks.length, ['задача', 'задачи', 'задач'])} · ${monthDone} выполнено`
        : '',
      monthEvents.length ? `${monthEvents.length} ${plural(monthEvents.length, ['дело', 'дела', 'дел'])}` : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'В этом месяце пока ничего не запланировано'
  const monthMarks = data.marks.filter((m) => m.date.startsWith(monthKey))
  const upcoming = data.events
    .filter((e) => !e.done && e.date >= today)
    .slice(0, UPCOMING_LIMIT)
  const isCurrentMonth = today.startsWith(monthKey)
  const selDate = selected?.date ?? null
  const selectedLabel = selDate ? relativeLabel(selDate, today) : null

  return (
    <div className={`flex h-full min-h-0 flex-col ${embedded ? 'cal-embedded' : ''}`}>
      <header
        className={`relative z-10 flex flex-wrap items-center gap-x-4 gap-y-2 ${embedded ? 'px-1 pb-3 pt-1' : 'px-6 pb-4 pt-5'}`}
      >
        {leading}
        <div className="min-w-0">
          <h1 className={`truncate font-semibold tracking-tight ${embedded ? 'text-lg' : 'text-xl'}`}>
            {MONTHS_NOM[cursor.m]} <span className="font-normal text-white/35">{cursor.y}</span>
          </h1>
          <p className="truncate text-[13px] text-white/45">{summary}</p>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button className="btn" onClick={newEvent} title="Добавить своё дело с напоминанием">
            <CalendarPlus size={15} /> Новое дело
          </button>
          <button
            className={`btn ${isCurrentMonth ? '' : 'btn-primary'}`}
            onClick={goToday}
            title="Перейти к текущему месяцу"
          >
            Сегодня
          </button>
          <div className="flex rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1">
            <button className="icon-btn" onClick={() => shift(-1)} title="Предыдущий месяц (←)">
              <ChevronLeft size={18} />
            </button>
            <button className="icon-btn" onClick={() => shift(1)} title="Следующий месяц (→)">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </header>

      <main className={`relative z-10 flex min-h-0 flex-1 gap-4 ${embedded ? '' : 'px-6 pb-6'}`}>
        {/* Сетка месяца */}
        <section className="cal-board flex min-w-0 flex-1 flex-col p-2">
          <div className="grid grid-cols-7 gap-1.5 px-1 pb-2 pt-1.5">
            {WEEKDAYS_SHORT.map((w, i) => (
              <div
                key={w}
                className={`px-2 text-[11px] font-semibold uppercase tracking-wider ${
                  i >= 5 ? 'text-white/25' : 'text-white/40'
                }`}
              >
                {w}
              </div>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div
              key={monthKey}
              className="cal-grid grid h-full grid-cols-7 grid-rows-[repeat(6,minmax(88px,1fr))] gap-1.5"
              style={{ '--dir': dir } as CSSProperties}
            >
              {days.map((iso) => (
                <DayCell
                  key={iso}
                  iso={iso}
                  today={today}
                  inMonth={iso.startsWith(monthKey)}
                  events={eventsByDate.get(iso) ?? []}
                  tasks={tasksByDate.get(iso) ?? []}
                  mark={marksByDate.get(iso)}
                  eventColor={eventColor}
                  onOpen={() => setSelected({ date: iso, edit: null })}
                  onOpenItem={openItem}
                />
              ))}
            </div>
          </div>
        </section>

        {/* Боковая панель */}
        <aside className="hidden w-72 shrink-0 flex-col gap-4 overflow-y-auto lg:flex">
          <OverdueCard items={overdue} today={today} eventColor={eventColor} onOpenItem={openItem} />
          {upcoming.length > 0 && (
            <div className="cal-side-card">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-white/80">
                <CalendarClock size={15} className="text-white/60" /> Ближайшие дела
              </div>
              <div className="flex flex-col gap-1">
                {upcoming.map((ev) => (
                  <button
                    key={ev.id}
                    className="flex items-start gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-white/[0.05]"
                    onClick={() => openEvent(ev)}
                  >
                    <span
                      className="mt-1.5 h-2 w-2 shrink-0 rounded-full ring-1 ring-white/10"
                      style={{ background: eventColor(ev) }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-white/85">
                        {ev.title || 'Без названия'}
                      </span>
                      <span className="flex items-center gap-1.5 truncate text-[11.5px] text-white/40">
                        {relativeLabel(ev.date, today) ?? shortDate(ev.date)}
                        {ev.time && <span className="tabular-nums">· {ev.time}</span>}
                        {ev.remindAt && !ev.reminded && <BellRing size={11} className="shrink-0 text-white/45" />}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {monthMarks.length > 0 && (
            <div className="cal-side-card">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-white/80">
                <Star size={15} className="text-amber-300" /> Отмеченные дни
              </div>
              <div className="flex flex-col gap-1">
                {monthMarks.map((m) => (
                  <button
                    key={m.date}
                    className="rounded-xl px-2.5 py-2 text-left transition hover:bg-white/[0.05]"
                    onClick={() => setSelected({ date: m.date, edit: null })}
                  >
                    <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-white/80">
                      {m.important && <Star size={12} className="fill-amber-300 text-amber-300" />}
                      {shortDate(m.date)}
                      <span className="font-normal text-white/30">· {WEEKDAYS_SHORT[weekdayIndex(m.date)]}</span>
                    </div>
                    {m.note.trim() && (
                      <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-white/45">{m.note}</p>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </main>

      <Modal
        open={!!selected}
        onClose={closeDay}
        width={600}
        title={
          selDate && (
            <div className="flex items-center gap-2.5">
              <span className="truncate">{dayTitle(selDate)}</span>
              {selectedLabel && (
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    selectedLabel === 'Сегодня' ? 'bg-white text-black' : 'bg-white/10 text-white/70'
                  }`}
                >
                  {selectedLabel}
                </span>
              )}
            </div>
          )
        }
      >
        {selected && (
          <DayPanel
            key={`${selected.date}|${selected.edit ?? ''}`}
            date={selected.date}
            today={today}
            tasks={tasksByDate.get(selected.date) ?? []}
            events={eventsByDate.get(selected.date) ?? []}
            mark={marksByDate.get(selected.date)}
            spaces={spaces}
            spaceById={spaceById}
            fixedNodeId={nodeId}
            spaceId={spaceId}
            initialEdit={selected.edit}
            onSpaceChange={setSpaceId}
            onMarkChange={onMarkChange}
            onChanged={reload}
            onOpenTask={openTask}
            onOpenSpace={nodeId ? undefined : (id) => navigate({ screen: 'space', nodeId: id })}
            onGoToMap={nodeId ? undefined : () => navigate({ screen: 'map' })}
          />
        )}
      </Modal>
    </div>
  )
}

// ── Ячейка дня ─────────────────────────────────────────────

function DayCell({
  iso,
  today,
  inMonth,
  events,
  tasks,
  mark,
  eventColor,
  onOpen,
  onOpenItem,
}: {
  iso: string
  today: string
  inMonth: boolean
  events: CalEvent[]
  tasks: CalendarTask[]
  mark: DayMark | undefined
  eventColor: (ev: CalEvent) => string
  onOpen: () => void
  onOpenItem: (it: Item) => void
}) {
  const day = Number(iso.slice(8))
  const isToday = iso === today
  const isPast = iso < today
  const weekend = weekdayIndex(iso) >= 5
  // свои дела — первыми (по времени), затем задачи доски
  const items: Item[] = [
    ...events.map((ev): Item => ({ kind: 'event', ev })),
    ...tasks.map((t): Item => ({ kind: 'task', t })),
  ]
  const hasOverdue = isPast && items.some((it) => !itemDone(it))
  const visible = items.slice(0, MAX_CHIPS)
  const more = items.length - visible.length

  const cls = [
    'cal-cell',
    inMonth ? '' : 'is-out',
    isToday ? 'is-today' : '',
    weekend ? 'is-weekend' : '',
    mark?.important ? 'is-important' : '',
    hasOverdue ? 'is-overdue' : '',
  ].join(' ')

  return (
    <div
      role="button"
      tabIndex={0}
      className={cls}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          onOpen()
        }
      }}
    >
      <div className="flex items-center gap-1">
        <span className="cal-daynum">{day === 1 && !isToday ? shortDate(iso) : day}</span>
        <span className="ml-auto flex items-center gap-1 pr-0.5">
          {mark?.note.trim() && <StickyNote size={12} className="text-white/45" aria-label="Есть заметка" />}
          {mark?.important && (
            <Star
              size={13}
              className="fill-amber-300 text-amber-300 drop-shadow-[0_0_6px_rgb(252_211_77/0.6)]"
              aria-label="Важный день"
            />
          )}
        </span>
      </div>
      <div className="mt-1 flex min-h-0 flex-col gap-[3px] overflow-hidden">
        {visible.map((it) => {
          const done = itemDone(it)
          const overdue = isPast && !done
          if (it.kind === 'event') {
            const ev = it.ev
            return (
              <button
                key={itemKey(it)}
                type="button"
                className={`cal-chip cal-ev ${done ? 'is-done' : ''} ${overdue ? 'is-overdue' : ''}`}
                style={{ '--c': eventColor(ev) } as CSSProperties}
                title={[ev.time, ev.title, ev.remindAt && !ev.reminded ? '🔔' : ''].filter(Boolean).join(' · ')}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenItem(it)
                }}
              >
                {ev.time && <span className="cal-chip-time">{ev.time}</span>}
                <span className="truncate">{ev.title || 'Без названия'}</span>
                {ev.remindAt && !ev.reminded && !done && (
                  <BellRing size={10} className="ml-auto shrink-0 text-white/45" aria-label="С напоминанием" />
                )}
              </button>
            )
          }
          const t = it.t
          return (
            <button
              key={itemKey(it)}
              type="button"
              className={`cal-chip ${done ? 'is-done' : ''} ${overdue ? 'is-overdue' : ''}`}
              style={{ '--c': t.spaceColor } as CSSProperties}
              title={`${t.spaceIcon || '🗂️'} ${t.spaceTitle || 'Без названия'} · ${t.title}`}
              onClick={(e) => {
                e.stopPropagation()
                onOpenItem(it)
              }}
            >
              <span className="truncate">{t.title || 'Без названия'}</span>
            </button>
          )
        })}
        {more > 0 && <span className="px-1.5 text-[11px] font-medium text-white/40">+{more}</span>}
      </div>
    </div>
  )
}

// ── Просроченные ───────────────────────────────────────────

function OverdueCard({
  items,
  today,
  eventColor,
  onOpenItem,
}: {
  items: Item[]
  today: string
  eventColor: (ev: CalEvent) => string
  onOpenItem: (it: Item) => void
}) {
  if (items.length === 0) {
    return (
      <div className="cal-side-card flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-400/25 bg-emerald-400/10">
          <CheckCircle2 size={17} className="text-emerald-400" />
        </div>
        <div>
          <div className="text-[13px] font-semibold text-white/85">Всё по плану</div>
          <div className="text-[12px] text-white/40">Просроченного нет</div>
        </div>
      </div>
    )
  }
  return (
    <div className="cal-side-card border-rose-400/15 shadow-[0_20px_60px_-30px_rgb(244_63_94/0.45)]">
      <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-white/85">
        <AlertCircle size={15} className="text-rose-400" /> Просрочено
        <span className="ml-auto rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
          {items.length}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        {items.map((it) => {
          const date = itemDate(it)
          const n = date ? diffDays(date, today) : 0
          const isEvent = it.kind === 'event'
          const title = isEvent ? it.ev.title : it.t.title
          const color = isEvent ? eventColor(it.ev) : it.t.spaceColor
          const where = isEvent ? 'своё дело' : it.t.spaceTitle || 'Без названия'
          return (
            <button
              key={itemKey(it)}
              className="flex items-start gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-white/[0.05]"
              onClick={() => onOpenItem(it)}
            >
              <span
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${isEvent ? 'ring-1 ring-white/10' : ''}`}
                style={{ background: color }}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-white/85">{title || 'Без названия'}</span>
                <span className="block truncate text-[11.5px] text-white/40">
                  <span className="text-rose-400/90">
                    {n} {plural(n, ['день', 'дня', 'дней'])} назад
                  </span>{' '}
                  · {where}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
