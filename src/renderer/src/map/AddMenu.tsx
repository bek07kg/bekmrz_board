import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CornerDownLeft, LayoutGrid, Link2, Search, StickyNote, type LucideIcon } from 'lucide-react'

export type AddKind = 'space' | 'note'

interface Item {
  kind: AddKind
  title: string
  text: string
  hotkey: string
  icon: LucideIcon
  tone: string
  keywords: string
}

const ITEMS: Item[] = [
  {
    kind: 'space',
    title: 'Пространство',
    text: 'Доска задач с колонками и прогрессом',
    hotkey: 'Ctrl Shift S',
    icon: LayoutGrid,
    tone: 'violet',
    keywords: 'пространство доска проект задачи канбан space board project',
  },
  {
    kind: 'note',
    title: 'Заметка',
    text: 'Мысль, идея, напоминание',
    hotkey: 'Ctrl Shift N',
    icon: StickyNote,
    tone: 'amber',
    keywords: 'заметка мысль идея текст стикер note sticky idea',
  },
]

/** Всплывающее меню «что добавить» в точке экрана — в духе n8n: поиск + список, ↑/↓/Enter. */
export function AddMenu({
  at,
  linked,
  onPick,
  onClose,
}: {
  at: { x: number; y: number } | null
  /** Новый узел будет сразу связан с тем, от которого тянули линию. */
  linked?: boolean
  onPick: (kind: AddKind) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!at) return
    setQ('')
    setActive(0)
    const t = setTimeout(() => inputRef.current?.focus(), 0)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(t)
      window.removeEventListener('keydown', onKey)
    }
  }, [at, onClose])

  const items = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return ITEMS
    return ITEMS.filter((i) => `${i.title} ${i.text} ${i.keywords}`.toLowerCase().includes(s))
  }, [q])

  useEffect(() => setActive((a) => Math.min(a, Math.max(items.length - 1, 0))), [items.length])

  if (!at) return null
  const x = Math.max(8, Math.min(at.x, window.innerWidth - 300))
  const y = Math.max(8, Math.min(at.y, window.innerHeight - 250))

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (items.length) setActive((a) => (a + 1) % items.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (items.length) setActive((a) => (a - 1 + items.length) % items.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const it = items[active]
      if (it) onPick(it.kind)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-40" onMouseDown={onClose} onContextMenu={(e) => e.preventDefault()}>
      <div
        className="add-menu absolute w-[288px] animate-[pop_.14s_ease-out]"
        style={{ left: x, top: y }}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="add-menu-search">
          <Search size={14} className="shrink-0 text-white/35" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={linked ? 'Что подключить…' : 'Что добавить…'}
            spellCheck={false}
          />
        </div>

        <div className="add-menu-caption">
          {linked ? (
            <>
              <Link2 size={11} /> Новый узел будет связан
            </>
          ) : (
            'Добавить на карту'
          )}
        </div>

        <div className="add-menu-list">
          {items.map((it, i) => {
            const Icon = it.icon
            return (
              <button
                key={it.kind}
                className={`add-menu-item ${i === active ? 'is-active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => onPick(it.kind)}
              >
                <span className={`add-menu-icon tone-${it.tone}`}>
                  <Icon size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <b>{it.title}</b>
                  <small>{it.text}</small>
                </span>
                {i === active ? (
                  <CornerDownLeft size={13} className="shrink-0 text-white/40" />
                ) : (
                  <kbd>{it.hotkey}</kbd>
                )}
              </button>
            )
          })}
          {!items.length && <div className="px-3 py-4 text-center text-[12.5px] text-white/35">Ничего не найдено</div>}
        </div>

        <div className="add-menu-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> выбрать
          </span>
          <span>
            <kbd>Enter</kbd> добавить
          </span>
          <span>
            <kbd>Esc</kbd> закрыть
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
