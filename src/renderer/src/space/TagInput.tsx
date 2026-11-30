import { useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { norm, normalizeTag, sameTag, tagColor } from './taskMeta'
import './space.css'

/** Чип тега (без кнопки удаления — на карточке, с ней — в редакторе). */
export function TagChip({ tag, onRemove, large }: { tag: string; onRemove?: () => void; large?: boolean }) {
  return (
    <span className={`tag-chip ${large ? 'lg' : ''}`} style={{ '--tag': tagColor(tag) } as React.CSSProperties}>
      <span>{tag}</span>
      {onRemove && (
        <button
          type="button"
          className="tag-chip-x"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onRemove}
          aria-label={`Убрать тег ${tag}`}
        >
          <X size={11} strokeWidth={2.5} />
        </button>
      )}
    </span>
  )
}

/**
 * Ввод тегов: Enter или запятая — добавить, Backspace на пустом поле — убрать последний,
 * подсказки из тегов этой доски (↑/↓ — выбрать).
 */
export function TagInput({
  value,
  onChange,
  suggestions,
}: {
  value: string[]
  onChange: (tags: string[]) => void
  suggestions: string[]
}) {
  const [draft, setDraft] = useState('')
  const [focused, setFocused] = useState(false)
  const [hi, setHi] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const options = useMemo(() => {
    const q = norm(draft.trim())
    return suggestions
      .filter((s) => !value.some((v) => sameTag(v, s)))
      .filter((s) => !q || norm(s).includes(q))
      .sort((a, b) => Number(!norm(a).startsWith(q)) - Number(!norm(b).startsWith(q)))
      .slice(0, 8)
  }, [draft, suggestions, value])

  /** Добавить один или несколько тегов (дубликаты без учёта регистра пропускаются). */
  const add = (...raws: string[]) => {
    setDraft('')
    setHi(0)
    const next = [...value]
    for (const raw of raws) {
      const tag = normalizeTag(raw)
      if (!tag || next.some((v) => sameTag(v, tag))) continue
      // написание берём из уже существующего тега доски, если совпадает без учёта регистра
      next.push(suggestions.find((s) => sameTag(s, tag)) ?? tag)
    }
    if (next.length !== value.length) onChange(next)
  }

  const remove = (tag: string) => onChange(value.filter((v) => v !== tag))

  const open = focused && options.length > 0
  const highlighted = open ? options[Math.min(hi, options.length - 1)] : undefined

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      if (draft.trim()) add(draft)
      else if (highlighted && hi > 0) add(highlighted)
    } else if (e.key === ',') {
      e.preventDefault()
      add(draft)
    } else if (e.key === 'Tab' && draft.trim()) {
      e.preventDefault()
      add(highlighted && hi > 0 ? highlighted : draft)
    } else if (e.key === 'Backspace' && !draft && value.length) {
      e.preventDefault()
      onChange(value.slice(0, -1))
    } else if (e.key === 'ArrowDown' && open) {
      e.preventDefault()
      setHi((h) => Math.min(h + 1, options.length))
    } else if (e.key === 'ArrowUp' && open) {
      e.preventDefault()
      setHi((h) => Math.max(h - 1, 0))
    }
  }

  // hi: 0 — ничего не выбрано (Enter добавит набранный текст), 1..n — подсказка
  const pick = (h: number) => (hi === h + 1 ? 'bg-white/[0.08] text-white' : '')

  return (
    <div className="relative">
      <div className="tag-input" onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault()
          inputRef.current?.focus()
        }
      }}>
        {value.map((t) => (
          <TagChip key={t} tag={t} large onRemove={() => remove(t)} />
        ))}
        <input
          ref={inputRef}
          value={draft}
          placeholder={value.length ? '' : 'Добавить тег… (Enter или запятая)'}
          className="h-6 min-w-[7rem] flex-1 bg-transparent px-1 text-[13.5px] outline-none placeholder:text-white/25"
          onChange={(e) => {
            const v = e.target.value
            if (v.includes(',')) {
              const parts = v.split(',')
              const rest = parts.pop() ?? ''
              add(...parts)
              setDraft(rest)
            } else {
              setDraft(v)
              setHi(0)
            }
          }}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false)
            if (draft.trim()) add(draft)
          }}
        />
      </div>

      {open && (
        <div className="popover absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-56 overflow-y-auto p-1.5">
          {options.map((s, i) => (
            <button
              key={s}
              type="button"
              className={`menu-item flex items-center gap-2 ${pick(i)}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setHi(i + 1)}
              onClick={() => add(s)}
            >
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tagColor(s) }} />
              <span className="truncate">{s}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
