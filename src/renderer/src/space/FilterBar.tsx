import { forwardRef, useState } from 'react'
import { Check, EyeOff, Flag, Hand, Search, Tag, X } from 'lucide-react'
import type { Priority, Task } from '@shared/api'
import { plural } from '../lib/format'
import { PRIORITIES, norm, sameTag, tagColor } from './taskMeta'
import './space.css'

// ── Модель фильтра (только в интерфейсе, не сохраняется) ──

export interface BoardFilter {
  query: string
  priorities: Priority[]
  tags: string[]
  hideDone: boolean
}

export const EMPTY_FILTER: BoardFilter = { query: '', priorities: [], tags: [], hideDone: false }

export const isFilterActive = (f: BoardFilter) =>
  f.query.trim() !== '' || f.priorities.length > 0 || f.tags.length > 0 || f.hideDone

/** Подходит ли задача под фильтр. done — задача в колонке «готово». */
export function matchTask(t: Task, f: BoardFilter, done: boolean): boolean {
  if (f.hideDone && done) return false
  if (f.priorities.length && !f.priorities.includes(t.priority ?? 0)) return false
  if (f.tags.length && !f.tags.some((x) => (t.tags ?? []).some((y) => sameTag(x, y)))) return false
  const q = norm(f.query.trim())
  if (q) {
    const hay = norm([t.title, t.description, ...(t.tags ?? [])].join('\n'))
    // все слова запроса должны встретиться
    if (!q.split(/\s+/).every((w) => hay.includes(w))) return false
  }
  return true
}

// ── Панель ──

export const FilterBar = forwardRef<
  HTMLInputElement,
  {
    filter: BoardFilter
    onChange: (f: BoardFilter) => void
    boardTags: string[]
    total: number
    done: number
    shown: number
    /** Кнопки справа (импорт / копирование задач) */
    actions?: React.ReactNode
  }
>(function FilterBar({ filter, onChange, boardTags, total, done, shown, actions }, searchRef) {
  const [tagsOpen, setTagsOpen] = useState(false)
  const active = isFilterActive(filter)
  const set = (p: Partial<BoardFilter>) => onChange({ ...filter, ...p })

  const togglePriority = (p: Priority) =>
    set({ priorities: filter.priorities.includes(p) ? filter.priorities.filter((x) => x !== p) : [...filter.priorities, p] })

  const toggleTag = (tag: string) =>
    set({
      tags: filter.tags.some((x) => sameTag(x, tag)) ? filter.tags.filter((x) => !sameTag(x, tag)) : [...filter.tags, tag],
    })

  // выбранные теги, которых уже нет на доске, тоже показываем — чтобы их можно было снять
  const tagOptions = [...boardTags, ...filter.tags.filter((t) => !boardTags.some((b) => sameTag(b, t)))]
  const pct = total ? Math.round((done / total) * 100) : 0

  return (
    <div className="relative z-20 px-6 pb-2 pt-1">
      <div className="flex flex-wrap items-center gap-2">
        <label className="filter-search" title="Ctrl+F">
          <Search size={14} className="ml-2.5 mr-2 shrink-0 text-white/35" />
          <input
            ref={searchRef}
            value={filter.query}
            placeholder="Поиск по задачам…"
            onChange={(e) => set({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && filter.query) {
                e.stopPropagation()
                set({ query: '' })
              }
            }}
          />
          {filter.query && (
            <button className="icon-btn !h-6 !w-6 mr-1" onClick={() => set({ query: '' })} aria-label="Очистить поиск">
              <X size={13} />
            </button>
          )}
        </label>

        <div className="flex items-center gap-1">
          {PRIORITIES.filter((p) => p.color)
            .slice()
            .reverse()
            .map((p) => {
              const on = filter.priorities.includes(p.value)
              return (
                <button
                  key={p.value}
                  className={`filter-chip ${on ? 'is-tinted' : ''}`}
                  style={{ '--c': p.color } as React.CSSProperties}
                  onClick={() => togglePriority(p.value)}
                  title={`Приоритет: ${p.label.toLowerCase()}`}
                >
                  <Flag size={13} style={{ color: p.color! }} fill={on ? 'currentColor' : 'none'} />
                  {p.label}
                </button>
              )
            })}
        </div>

        <div className="relative">
          <button
            className={`filter-chip ${filter.tags.length ? 'is-on' : ''}`}
            disabled={tagOptions.length === 0}
            onClick={() => setTagsOpen((o) => !o)}
            title={tagOptions.length ? 'Фильтр по тегам' : 'На доске пока нет тегов'}
          >
            <Tag size={13} /> Теги
            {filter.tags.length > 0 && <span className="filter-badge">{filter.tags.length}</span>}
          </button>
          {tagsOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setTagsOpen(false)} />
              <div className="popover absolute left-0 top-10 z-30 w-60 p-1.5">
                <div className="max-h-64 overflow-y-auto">
                  {tagOptions.map((t) => {
                    const on = filter.tags.some((x) => sameTag(x, t))
                    return (
                      <button key={t} className="menu-item flex items-center gap-2" onClick={() => toggleTag(t)}>
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tagColor(t) }} />
                        <span className="min-w-0 flex-1 truncate">{t}</span>
                        {on && <Check size={14} className="shrink-0 text-white" />}
                      </button>
                    )
                  })}
                </div>
                {filter.tags.length > 0 && (
                  <>
                    <div className="my-1 h-px bg-white/[0.06]" />
                    <button className="menu-item !text-white/50" onClick={() => set({ tags: [] })}>
                      Снять все теги
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        <button
          className={`filter-chip ${filter.hideDone ? 'is-on' : ''}`}
          onClick={() => set({ hideDone: !filter.hideDone })}
        >
          <EyeOff size={13} /> Скрыть выполненные
        </button>

        {active && (
          <button className="filter-chip !border-transparent !bg-transparent" onClick={() => onChange(EMPTY_FILTER)}>
            <X size={13} /> Сбросить
          </button>
        )}

        <div className="ml-auto flex items-center gap-3 pl-2">
          {actions && <div className="flex items-center gap-1">{actions}</div>}
          <span className="whitespace-nowrap text-[12px] tabular-nums text-white/45">
            {active && <span className="text-white/80">{shown} из </span>}
            {total} {plural(total, ['задача', 'задачи', 'задач'])} · {done} готово
          </span>
          <div className="h-1 w-24 overflow-hidden rounded-full bg-white/[0.07]" title={`${pct}% выполнено`}>
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${pct}%`, background: pct === 100 ? '#34d399' : 'rgba(255,255,255,.7)' }}
            />
          </div>
        </div>
      </div>

      {active && (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-white/35">
          <Hand size={12} /> Перетаскивание отключено, пока включён фильтр
        </div>
      )}
    </div>
  )
})
