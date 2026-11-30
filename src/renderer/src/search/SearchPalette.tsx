import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Clock,
  CornerDownLeft,
  LayoutGrid,
  Search,
  Sparkles,
  SquareCheck,
  StickyNote,
} from 'lucide-react'
import type { SearchResult } from '@shared/api'
import { rpc } from '../lib/api'
import { plural } from '../lib/format'
import { useNavigate } from '../nav'

/** Событие, открывающее палитру из любого места: `window.dispatchEvent(new CustomEvent(OPEN_EVENT))`. */
const OPEN_EVENT = 'spider:open-search'
const DEBOUNCE_MS = 120
const RECENT_LIMIT = 8

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl'

const low = (s: string) => s.toLocaleLowerCase('ru')
const splitTerms = (q: string) => low(q).split(/\s+/).filter(Boolean)

// ── Публичные компоненты ───────────────────────────────────

/** Палитра поиска. Открывается по Ctrl+K / ⌘K или событием `spider:open-search`. */
export function SearchPalette() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // e.code — чтобы работало и в русской раскладке (там e.key === 'л')
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyK' || low(e.key) === 'k')) {
        e.preventDefault()
        e.stopPropagation()
        setOpen((v) => !v)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener(OPEN_EVENT, onOpen)
    }
  }, [])

  const close = useCallback(() => setOpen(false), [])
  if (!open) return null
  return createPortal(<Palette onClose={close} />, document.body)
}

/** Кнопка поиска для панелей (открывает палитру). */
export function SearchButton() {
  return (
    <button
      className="bar-btn icon"
      title={`Поиск (${MOD}+K)`}
      onClick={() => window.dispatchEvent(new CustomEvent(OPEN_EVENT))}
    >
      <Search size={16} />
    </button>
  )
}

// ── Палитра ────────────────────────────────────────────────

type Item = { key: string; kind: 'result'; r: SearchResult } | { key: string; kind: 'calendar' }

interface Section {
  label: string
  icon: ReactNode
  items: Item[]
}

const TYPE_LABEL: Record<SearchResult['type'], string> = {
  space: 'Пространства',
  task: 'Задачи',
  note: 'Заметки',
  core: 'Центр',
}

const TYPE_ICON: Record<SearchResult['type'], (size: number) => ReactNode> = {
  space: (s) => <LayoutGrid size={s} />,
  task: (s) => <SquareCheck size={s} />,
  note: (s) => <StickyNote size={s} />,
  core: (s) => <Sparkles size={s} />,
}

/** Подходит ли запрос под действие «Открыть календарь». */
function matchesCalendar(q: string): boolean {
  const t = low(q.trim())
  if (!t) return false
  if (t.includes('кал')) return true
  return t.length >= 2 && ('календарь'.startsWith(t) || 'calendar'.startsWith(t))
}

function Palette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  /** Для какого запроса пришли текущие results (чтобы не мигать «Ничего не найдено» во время ожидания). */
  const [resultsFor, setResultsFor] = useState('')
  const [recent, setRecent] = useState<SearchResult[] | null>(null)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const seq = useRef(0)

  const trimmed = query.trim()

  // Недавние пространства — один раз при открытии
  useEffect(() => {
    let alive = true
    rpc('map.load')
      .then((data) => {
        if (!alive) return
        const spaces = data.nodes
          .filter((n) => n.kind === 'space')
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
          .slice(0, RECENT_LIMIT)
          .map<SearchResult>((n) => {
            const st = data.stats[n.id]
            const body = n.body.replace(/\s+/g, ' ').trim()
            const subtitle =
              st && st.total > 0
                ? `${st.total} ${plural(st.total, ['задача', 'задачи', 'задач'])} · ${st.done} готово`
                : body || 'Нет задач'
            return {
              type: 'space',
              id: n.id,
              nodeId: n.id,
              title: n.title || 'Без названия',
              subtitle,
              color: n.color,
              icon: n.icon,
            }
          })
        setRecent(spaces)
      })
      .catch(() => alive && setRecent([]))
    return () => {
      alive = false
    }
  }, [])

  // Поиск с задержкой; устаревшие ответы игнорируем
  useEffect(() => {
    const id = ++seq.current
    if (!trimmed) {
      setResults([])
      setResultsFor('')
      return
    }
    const timer = setTimeout(() => {
      rpc('search.query', trimmed)
        .then((res) => {
          if (id !== seq.current) return
          setResults(res)
          setResultsFor(trimmed)
        })
        .catch(() => {
          if (id !== seq.current) return
          setResults([])
          setResultsFor(trimmed)
        })
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [trimmed])

  const loading = !!trimmed && resultsFor !== trimmed

  const sections = useMemo<Section[]>(() => {
    if (!trimmed) {
      if (!recent?.length) return []
      return [
        {
          label: 'Недавние пространства',
          icon: <Clock size={12} />,
          items: recent.map((r) => ({ key: 'recent:' + r.id, kind: 'result' as const, r })),
        },
      ]
    }
    const out: Section[] = []
    if (matchesCalendar(trimmed)) {
      out.push({ label: 'Действия', icon: null, items: [{ key: 'action:calendar', kind: 'calendar' }] })
    }
    // Группы по типу — в порядке лучшего результата каждой группы
    const byType = new Map<SearchResult['type'], Item[]>()
    for (const r of results) {
      const list = byType.get(r.type) ?? []
      list.push({ key: r.type + ':' + r.id, kind: 'result', r })
      byType.set(r.type, list)
    }
    for (const [type, items] of byType) {
      out.push({ label: TYPE_LABEL[type], icon: TYPE_ICON[type](12), items })
    }
    return out
  }, [trimmed, results, recent])

  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections])

  useEffect(() => {
    setActive(0)
  }, [flat])

  // Держать выбранный пункт в поле зрения
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const choose = useCallback(
    (item: Item | undefined) => {
      if (!item) return
      onClose()
      if (item.kind === 'calendar') return navigate({ screen: 'calendar' })
      const { r } = item
      if (r.type === 'space') navigate({ screen: 'space', nodeId: r.nodeId })
      else if (r.type === 'task') navigate({ screen: 'space', nodeId: r.nodeId, taskId: r.id })
      else navigate({ screen: 'map', focusNodeId: r.id })
    },
    [navigate, onClose],
  )

  // Esc — закрыть (в фазе захвата, чтобы не закрылось ничего под палитрой)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const onInputKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    const n = flat.length
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (n) setActive((a) => (a + 1) % n)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (n) setActive((a) => (a - 1 + n) % n)
    } else if (e.key === 'PageDown' || (e.key === 'End' && e.ctrlKey)) {
      e.preventDefault()
      if (n) setActive((a) => Math.min(n - 1, a + 5))
    } else if (e.key === 'PageUp' || (e.key === 'Home' && e.ctrlKey)) {
      e.preventDefault()
      if (n) setActive((a) => Math.max(0, a - 5))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      choose(flat[active])
    }
  }

  const terms = useMemo(() => splitTerms(trimmed), [trimmed])
  let idx = 0

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-center bg-black/55 px-4 pt-[14vh] backdrop-blur-[3px] animate-[fade_.12s_ease-out]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label="Поиск"
        className="modal-panel flex h-fit max-h-[72vh] w-full max-w-[640px] flex-col overflow-hidden rounded-3xl animate-[pop_.15s_ease-out]"
      >
        {/* Поле поиска */}
        <div className="relative flex items-center gap-3 px-5">
          <Search size={20} className="shrink-0 text-white/40" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKey}
            placeholder="Искать пространства, задачи, заметки…"
            spellCheck={false}
            className="h-[60px] min-w-0 flex-1 bg-transparent text-[17px] text-white outline-none placeholder:text-white/25"
          />
          {loading && (
            <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-[1.5px] border-white/15 border-t-white/70" />
          )}
          <Kbd>Esc</Kbd>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
        </div>

        {/* Результаты */}
        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-2">
          {sections.map((s) => (
            <div key={s.label} className="mb-1 last:mb-0">
              <div className="flex items-center gap-1.5 px-3 pb-1.5 pt-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-white/30">
                {s.icon}
                {s.label}
              </div>
              {s.items.map((item) => {
                const i = idx++
                return (
                  <Row
                    key={item.key}
                    idx={i}
                    item={item}
                    terms={terms}
                    active={i === active}
                    onHover={() => setActive(i)}
                    onChoose={() => choose(item)}
                  />
                )
              })}
            </div>
          ))}

          {!trimmed && recent && recent.length === 0 && (
            <div className="px-4 py-8 text-center text-[13px] text-white/35">
              Начните вводить — найдём пространства, задачи и заметки
            </div>
          )}
          {trimmed && !loading && flat.length === 0 && (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center animate-[fade_.15s_ease-out]">
              <Search size={22} className="text-white/15" />
              <div className="text-[14px] text-white/55">Ничего не найдено</div>
              <div className="text-[12px] text-white/30">Попробуйте другое слово</div>
            </div>
          )}
        </div>

        {/* Подсказки */}
        <div className="flex items-center gap-4 border-t border-white/[0.06] px-5 py-2.5 text-[11.5px] text-white/35">
          <span className="flex items-center gap-1.5">
            <Kbd>
              <ArrowUp size={11} />
            </Kbd>
            <Kbd>
              <ArrowDown size={11} />
            </Kbd>
            выбрать
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>
              <CornerDownLeft size={11} />
            </Kbd>
            открыть
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Esc</Kbd>
            закрыть
          </span>
          <span className="ml-auto flex items-center gap-1.5">
            <Kbd>{MOD}</Kbd>
            <Kbd>K</Kbd>
            поиск
          </span>
        </div>
      </div>
    </div>
  )
}

// ── Строка результата ──────────────────────────────────────

function Row({
  idx,
  item,
  terms,
  active,
  onHover,
  onChoose,
}: {
  idx: number
  item: Item
  terms: string[]
  active: boolean
  onHover: () => void
  onChoose: () => void
}) {
  let icon: ReactNode
  let title: ReactNode
  let subtitle: string
  let badge: ReactNode = null

  if (item.kind === 'calendar') {
    icon = (
      <IconBox color="#ffffff">
        <CalendarDays size={17} />
      </IconBox>
    )
    title = 'Открыть календарь'
    subtitle = 'Сроки задач и отметки дней'
  } else {
    const { r } = item
    const emoji = r.icon.trim()
    if (r.type === 'core') {
      icon = (
        <IconBox color="#ffffff">
          <Sparkles size={17} />
        </IconBox>
      )
    } else if (r.type === 'note') {
      icon = (
        <IconBox color={r.color || '#fbbf24'}>
          <StickyNote size={17} />
        </IconBox>
      )
    } else {
      icon = (
        <IconBox color={r.color || '#a78bfa'}>
          {r.type === 'space' && emoji ? <span className="text-[17px] leading-none">{emoji}</span> : TYPE_ICON[r.type](17)}
        </IconBox>
      )
    }
    title = highlight(r.title, terms)
    subtitle = r.subtitle
    if (r.type === 'task') badge = <span className="text-white/25">{TYPE_ICON.task(14)}</span>
  }

  return (
    <div
      data-idx={idx}
      role="option"
      aria-selected={active}
      onMouseMove={active ? undefined : onHover}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onChoose}
      className={
        'relative flex cursor-pointer items-center gap-3 rounded-2xl px-3 py-2 transition-colors duration-100 ' +
        (active ? 'bg-white/[0.075] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]' : 'hover:bg-white/[0.03]')
      }
    >
      {active && <span className="absolute inset-y-2.5 left-0 w-[2px] rounded-full bg-white/80" />}
      {icon}
      <div className="min-w-0 flex-1">
        <div className={'truncate text-[14px] ' + (active ? 'text-white' : 'text-white/85')}>{title}</div>
        {subtitle && <div className="truncate text-[12px] text-white/40">{subtitle}</div>}
      </div>
      {active ? (
        <span className="flex shrink-0 items-center gap-1 text-[11.5px] text-white/45 animate-[fade_.12s_ease-out]">
          открыть <CornerDownLeft size={12} />
        </span>
      ) : (
        badge
      )}
    </div>
  )
}

function IconBox({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.06]"
      style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}
    >
      {children}
    </span>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-white/10 bg-white/[0.05] px-1.5 font-sans text-[10.5px] font-medium text-white/50">
      {children}
    </kbd>
  )
}

/** Подсветить слова запроса в тексте (регистр не важен, кириллица тоже). */
function highlight(text: string, terms: string[]): ReactNode {
  if (!terms.length || !text) return text
  const l = low(text)
  if (l.length !== text.length) return text
  const marked = new Array<boolean>(text.length).fill(false)
  for (const term of terms) {
    let from = 0
    for (;;) {
      const at = l.indexOf(term, from)
      if (at < 0) break
      for (let k = at; k < at + term.length; k++) marked[k] = true
      from = at + term.length
    }
  }
  const parts: ReactNode[] = []
  let start = 0
  for (let k = 1; k <= text.length; k++) {
    if (k === text.length || marked[k] !== marked[start]) {
      const chunk = text.slice(start, k)
      parts.push(
        marked[start] ? (
          <mark key={start} className="rounded-[4px] bg-white/[0.16] px-px text-white">
            {chunk}
          </mark>
        ) : (
          chunk
        ),
      )
      start = k
    }
  }
  return parts
}
