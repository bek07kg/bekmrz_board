/**
 * Дерево пауков как проводник с папками: раздел › проект › модуль, со сворачиванием, отступами и линиями вложенности.
 * Используется везде, где выбирают паука (импорт/копирование, календарь, свои дела, регулярные дела) и в сводке задач.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react'
import type { NodeRole } from '@shared/api'
import { SpaceIcon } from './SpaceIcon'
import './tree.css'

export interface TreeItem {
  id: string
  parentId: string | null
  title: string
  icon: string
  color: string
  role: NodeRole
}

export const ROLE_SHORT: Record<NodeRole, string> = {
  section: 'раздел',
  project: 'проект',
  module: 'модуль',
  database: 'база',
}

const ROLE_ORDER: Record<NodeRole, number> = { section: 0, project: 1, module: 2, database: 3 }
const low = (s: string) => s.toLocaleLowerCase('ru')

// ── Свёрнутые ветки (запоминаем между открытиями) ──
const collapsedKey = (k: string) => `spider:tree-collapsed:${k}`
function readCollapsed(k?: string): Set<string> {
  if (!k) return new Set()
  try {
    const v: unknown = JSON.parse(localStorage.getItem(collapsedKey(k)) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}
function writeCollapsed(k: string | undefined, s: Set<string>): void {
  if (!k) return
  try {
    localStorage.setItem(collapsedKey(k), JSON.stringify([...s]))
  } catch {
    /* ignore */
  }
}

/** Путь «IT › Проекты › Elite Grand» (с самим пауком). */
export function treePath(items: TreeItem[], id: string | null | undefined): string {
  if (!id) return ''
  const byId = new Map(items.map((i) => [i.id, i]))
  const parts: string[] = []
  for (let cur = byId.get(id), g = 0; cur && g < 50; g++) {
    parts.unshift(cur.title || 'Без названия')
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  }
  return parts.join(' › ')
}

export function SpaceTree<T extends TreeItem>({
  items,
  selectedId,
  onSelect,
  canSelect,
  query = '',
  badge,
  extra,
  hasExtra,
  storageKey,
  emptyText = 'Пусто',
  showRole = true,
}: {
  items: T[]
  selectedId?: string | null
  onSelect?: (id: string) => void
  /** Можно ли выбрать паука. Остальные показываются только как папки, если внутри есть подходящие. */
  canSelect?: (item: T) => boolean
  query?: string
  /** Справа в строке — счётчик и т. п. */
  badge?: (item: T) => ReactNode
  /** Содержимое под пауком (после его детей) — например, задачи в сводке. */
  extra?: (item: T) => ReactNode
  /** Есть ли у паука extra (чтобы показать стрелку раскрытия у паука без детей). */
  hasExtra?: (item: T) => boolean
  /** Ключ, под которым запоминать свёрнутые ветки */
  storageKey?: string
  emptyText?: string
  showRole?: boolean
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => readCollapsed(storageKey))

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])

  // какие пауки видны: подходящие (и совпавшие с поиском) + все их предки
  const kids = useMemo(() => {
    const q = low(query.trim())
    const ok = (i: T) => (!canSelect || canSelect(i)) && (!q || low(i.title).includes(q))
    const visible = new Set<string>()
    for (const i of items) {
      if (!ok(i)) continue
      for (let cur: T | undefined = i, g = 0; cur && g < 50 && !visible.has(cur.id); g++) {
        visible.add(cur.id)
        cur = cur.parentId ? byId.get(cur.parentId) : undefined
      }
    }
    const kids = new Map<string | null, T[]>()
    for (const i of items) {
      if (!visible.has(i.id)) continue
      const pid = i.parentId && byId.has(i.parentId) ? i.parentId : null
      kids.set(pid, [...(kids.get(pid) ?? []), i])
    }
    // папки (с детьми) — выше, дальше по роли и названию
    for (const list of kids.values()) {
      list.sort(
        (a, b) =>
          Number(kids.has(b.id)) - Number(kids.has(a.id)) ||
          ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
          a.title.localeCompare(b.title, 'ru'),
      )
    }
    return kids
  }, [items, byId, canSelect, query])

  // выбранный паук виден: его предки раскрыты
  const revealed = useRef(false)
  useEffect(() => {
    if (revealed.current || !selectedId || !byId.has(selectedId)) return
    revealed.current = true
    setCollapsed((cur) => {
      const next = new Set(cur)
      let changed = false
      for (let p = byId.get(selectedId)?.parentId, g = 0; p && g < 50; g++) {
        if (next.delete(p)) changed = true
        p = byId.get(p)?.parentId
      }
      return changed ? next : cur
    })
  }, [selectedId, byId])

  const toggle = (id: string) =>
    setCollapsed((cur) => {
      const next = new Set(cur)
      if (!next.delete(id)) next.add(id)
      writeCollapsed(storageKey, next)
      return next
    })

  const searching = query.trim().length > 0
  const roots = kids.get(null) ?? []
  if (!roots.length) return <div className="stree-empty">{emptyText}</div>

  const render = (item: T, depth: number): ReactNode => {
    const children = kids.get(item.id) ?? []
    const withExtra = !!hasExtra?.(item)
    const expandable = children.length > 0 || withExtra
    const open = expandable && (searching || !collapsed.has(item.id))
    const selectable = !canSelect || canSelect(item)
    const on = item.id === selectedId
    const top = depth === 0 && children.length > 0
    return (
      <div key={item.id} className={`stree-node ${top ? 'is-top' : ''}`}>
        <div
          role="treeitem"
          aria-expanded={expandable ? open : undefined}
          aria-selected={on}
          tabIndex={-1}
          className={`stree-row ${on ? 'is-on' : ''} ${selectable && onSelect ? 'is-pick' : ''} ${
            !selectable ? 'is-folder-only' : ''
          }`}
          style={{ '--c': item.color } as CSSProperties}
          onClick={() => {
            if (selectable && onSelect) onSelect(item.id)
            else if (expandable) toggle(item.id)
          }}
          title={treePath(items, item.id)}
        >
          <button
            type="button"
            className={`stree-chev ${expandable ? '' : 'is-none'}`}
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation()
              if (expandable) toggle(item.id)
            }}
          >
            {expandable ? open ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : null}
          </button>
          <span className="stree-icon">
            <SpaceIcon icon={item.icon} size={14} />
          </span>
          <span className="stree-title">{item.title || 'Без названия'}</span>
          {showRole && <span className={`stree-role is-${item.role}`}>{ROLE_SHORT[item.role]}</span>}
          {badge?.(item)}
        </div>
        {open && (
          <div className="stree-children">
            {children.map((c) => render(c, depth + 1))}
            {withExtra && extra?.(item)}
          </div>
        )}
      </div>
    )
  }

  return (
    <div role="tree" className="stree">
      {roots.map((r) => render(r, 0))}
    </div>
  )
}

/** Поле поиска над деревом. */
export function TreeSearch({
  value,
  onChange,
  placeholder = 'Найти паука…',
  autoFocus,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  autoFocus?: boolean
}) {
  return (
    <label className="stree-search">
      <Search size={14} className="shrink-0 text-white/35" />
      <input autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      {value && (
        <button type="button" className="text-white/40 hover:text-white" onClick={() => onChange('')} title="Очистить">
          <X size={13} />
        </button>
      )}
    </label>
  )
}

/**
 * Выбор паука: кнопка с путём «IT › Проекты › Модуль», по клику под ней раскрывается дерево с поиском.
 * noneLabel — можно выбрать «ничего» (null).
 */
export function SpacePicker<T extends TreeItem>({
  items,
  value,
  onChange,
  canSelect,
  noneLabel,
  placeholder = 'Выберите паука',
  storageKey = 'picker',
}: {
  items: T[]
  value: string | null
  onChange: (id: string | null) => void
  canSelect?: (item: T) => boolean
  noneLabel?: string
  placeholder?: string
  storageKey?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const cur = value ? items.find((i) => i.id === value) : undefined
  const path = cur ? treePath(items, cur.parentId) : ''
  const pick = (id: string | null) => {
    onChange(id)
    setOpen(false)
    setQuery('')
  }
  return (
    <div className={`stree-picker ${open ? 'is-open' : ''}`}>
      <button
        type="button"
        className="stree-picker-btn"
        style={cur ? ({ '--c': cur.color } as CSSProperties) : undefined}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {cur ? (
          <>
            <span className="stree-icon">
              <SpaceIcon icon={cur.icon} size={14} />
            </span>
            <span className="min-w-0 flex-1 truncate text-left">
              {path && <span className="text-white/40">{path} › </span>}
              <span className="text-white">{cur.title || 'Без названия'}</span>
            </span>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate text-left text-white/50">{noneLabel ?? placeholder}</span>
        )}
        <ChevronDown size={15} className="stree-picker-chev shrink-0 text-white/40" />
      </button>
      {open && (
        <div className="stree-picker-panel m-rise">
          <TreeSearch value={query} onChange={setQuery} autoFocus />
          <div className="stree-picker-scroll">
            {noneLabel && !query && (
              <div className={`stree-row is-pick ${value === null ? 'is-on' : ''}`} onClick={() => pick(null)}>
                <span className="stree-chev is-none" />
                <span className="stree-title text-white/60">{noneLabel}</span>
              </div>
            )}
            <SpaceTree
              items={items}
              selectedId={value}
              onSelect={pick}
              canSelect={canSelect}
              query={query}
              storageKey={storageKey}
              emptyText={query ? 'Ничего не нашлось' : 'Пауков пока нет'}
            />
          </div>
        </div>
      )}
    </div>
  )
}
