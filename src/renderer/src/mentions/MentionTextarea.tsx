import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { CheckSquare, LayoutGrid } from 'lucide-react'
import type { SearchResult } from '@shared/api'
import { rpc } from '../lib/api'
import { mentionToken } from './mentions'
import './mentions.css'
import { SpaceIcon } from '../ui/SpaceIcon'

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string
  onChange: (value: string) => void
}

interface Trigger {
  /** индекс символа @ */
  start: number
  query: string
  x: number
  y: number
}

/** Кэш пространств для пустого запроса «@». */
let spacesCache: { at: number; list: SearchResult[] } | null = null

async function suggestions(query: string): Promise<SearchResult[]> {
  const q = query.trim()
  if (q) {
    const res = await rpc('search.query', q)
    return res.filter((r) => r.type === 'space' || r.type === 'task').slice(0, 8)
  }
  if (!spacesCache || Date.now() - spacesCache.at > 30_000) {
    const data = await rpc('map.load')
    spacesCache = {
      at: Date.now(),
      list: data.nodes
        .filter((n) => n.kind === 'space')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 8)
        .map((n) => ({
          type: 'space' as const,
          id: n.id,
          nodeId: n.id,
          title: n.title,
          subtitle: 'Пространство',
          color: n.color,
          icon: n.icon,
        })),
    }
  }
  return spacesCache.list
}

/** Координаты каретки внутри textarea (через зеркальный div). */
function caretPoint(el: HTMLTextAreaElement, pos: number): { x: number; y: number } {
  const style = getComputedStyle(el)
  const mirror = document.createElement('div')
  for (const p of [
    'boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'wordSpacing', 'tabSize',
  ] as const) {
    mirror.style[p] = style[p]
  }
  mirror.style.position = 'absolute'
  mirror.style.visibility = 'hidden'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.style.overflowWrap = 'break-word'
  mirror.textContent = el.value.slice(0, pos)
  const marker = document.createElement('span')
  marker.textContent = '​'
  mirror.appendChild(marker)
  document.body.appendChild(mirror)
  const rect = el.getBoundingClientRect()
  const x = rect.left + marker.offsetLeft - el.scrollLeft
  const y = rect.top + marker.offsetTop - el.scrollTop + parseFloat(style.lineHeight || '20')
  mirror.remove()
  return { x, y }
}

/** Textarea с автодополнением @-упоминаний (пространства и задачи). */
export const MentionTextarea = forwardRef<HTMLTextAreaElement, Props>(function MentionTextarea(
  { value, onChange, onKeyDown, onBlur, ...rest },
  ref,
) {
  const inner = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => inner.current!)
  const [trigger, setTrigger] = useState<Trigger | null>(null)
  const [items, setItems] = useState<SearchResult[]>([])
  const [active, setActive] = useState(0)
  const reqId = useRef(0)

  // найти «@запрос» перед кареткой
  const detect = (el: HTMLTextAreaElement) => {
    const pos = el.selectionStart
    const before = el.value.slice(0, pos)
    const at = before.lastIndexOf('@')
    if (at < 0) return setTrigger(null)
    const query = before.slice(at + 1)
    const prev = at === 0 ? ' ' : before[at - 1]
    if (!/\s/.test(prev) || query.includes('\n') || query.startsWith('[') || query.length > 40) {
      return setTrigger(null)
    }
    const { x, y } = caretPoint(el, at)
    setTrigger({ start: at, query, x, y })
  }

  useEffect(() => {
    if (!trigger) return
    const id = ++reqId.current
    const t = setTimeout(async () => {
      const res = await suggestions(trigger.query)
      if (id === reqId.current) {
        setItems(res)
        setActive(0)
      }
    }, 100)
    return () => clearTimeout(t)
  }, [trigger?.query, trigger])

  const pick = (r: SearchResult) => {
    const el = inner.current
    if (!el || !trigger) return
    const token =
      r.type === 'task'
        ? mentionToken(r.title, { kind: 'task', nodeId: r.nodeId, taskId: r.id })
        : mentionToken(r.title, { kind: 'space', nodeId: r.nodeId })
    const end = trigger.start + 1 + trigger.query.length
    const next = value.slice(0, trigger.start) + token + ' ' + value.slice(end)
    onChange(next)
    setTrigger(null)
    const caret = trigger.start + token.length + 1
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  }

  const open = !!trigger && items.length > 0

  return (
    <>
      <textarea
        {...rest}
        ref={inner}
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          detect(e.target)
        }}
        onClick={(e) => detect(e.currentTarget)}
        onKeyDown={(e) => {
          if (open) {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              return setActive((a) => (a + 1) % items.length)
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              return setActive((a) => (a - 1 + items.length) % items.length)
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              return pick(items[active])
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              e.nativeEvent.stopImmediatePropagation()
              return setTrigger(null)
            }
          }
          onKeyDown?.(e)
        }}
        onBlur={(e) => {
          setTimeout(() => setTrigger(null), 150)
          onBlur?.(e)
        }}
      />
      {open &&
        createPortal(
          <div
            className="mention-menu"
            style={{
              left: Math.min(trigger.x, window.innerWidth - 300),
              top: Math.min(trigger.y + 6, window.innerHeight - 320),
            }}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="mention-menu-caption">Упомянуть</div>
            {items.map((r, i) => (
              <button
                key={r.type + r.id}
                className={i === active ? 'is-active' : ''}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(r)}
              >
                <span className="mention-menu-icon" style={{ background: `${r.color}22`, color: r.color }}>
                  {r.type === 'space' ? r.icon ? <SpaceIcon icon={r.icon} size={14} /> : <LayoutGrid size={14} /> : <CheckSquare size={14} />}
                </span>
                <span className="min-w-0 flex-1">
                  <b>{r.title || 'Без названия'}</b>
                  <small>{r.type === 'space' ? 'Пространство' : r.subtitle}</small>
                </span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
})
