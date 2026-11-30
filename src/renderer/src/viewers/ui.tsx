/** Общие кусочки интерфейса просмотрщика: загрузка, ошибки, переключатели, код, таблица, картинка с зумом. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react'
import { Expand, Loader2, Minus, Plus, TriangleAlert } from 'lucide-react'
import { highlightLines, type Tok } from './highlight'

// ── Асинхронная загрузка ───────────────────────────────────

export type Async<T> = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ok'; data: T }

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], enabled = true): Async<T> {
  const [st, setSt] = useState<Async<T>>({ status: 'loading' })
  useEffect(() => {
    if (!enabled) return
    let alive = true
    setSt({ status: 'loading' })
    fn().then(
      (data) => alive && setSt({ status: 'ok', data }),
      (e: unknown) => alive && setSt({ status: 'error', error: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled])
  return st
}

/** Стал ли элемент видимым (один раз). */
export function useInView<T extends Element>(margin = '300px'): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setSeen(true)
          io.disconnect()
        }
      },
      { rootMargin: margin },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [seen, margin])
  return [ref, seen]
}

/**
 * Клики по ссылкам в показанном документе (Markdown, Word): внешние — в браузере,
 * якоря — прокрутка внутри; само окно программы никуда не уходит.
 */
export function handleDocLinks(e: ReactMouseEvent<HTMLElement>): void {
  const a = (e.target as HTMLElement).closest('a')
  if (!a) return
  const href = a.getAttribute('href') ?? ''
  e.preventDefault()
  if (href.startsWith('#')) {
    const id = decodeURIComponent(href.slice(1))
    e.currentTarget.querySelector(`[id="${CSS.escape(id)}"], a[name="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth' })
    return
  }
  if (/^(https?:|mailto:)/i.test(href)) window.open(href, '_blank')
}

// ── Состояния ──────────────────────────────────────────────

export function Loading({ text = 'Открываю…' }: { text?: string }) {
  return (
    <div className="fv-center">
      <Loader2 size={22} className="animate-spin text-white/40" />
      <div className="text-[13px] text-white/45">{text}</div>
    </div>
  )
}

export function ErrorNote({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="fv-center">
      <TriangleAlert size={26} className="text-amber-300/70" />
      <div className="max-w-[440px] text-center text-[13.5px] leading-relaxed text-white/70">{text}</div>
      {children}
    </div>
  )
}

// ── Панель с инструментами ─────────────────────────────────

export function Pane({ tools, children, className = '' }: { tools?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`fv-pane ${className}`}>
      {tools && <div className="fv-tools">{tools}</div>}
      <div className="fv-pane-body">{children}</div>
    </div>
  )
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="fv-seg" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? 'is-on' : ''}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const ToolBtn = ({
  onClick,
  title,
  children,
  active,
  disabled,
}: {
  onClick: () => void
  title: string
  children: ReactNode
  active?: boolean
  disabled?: boolean
}) => (
  <button className={`fv-tool ${active ? 'is-on' : ''}`} onClick={onClick} title={title} disabled={disabled}>
    {children}
  </button>
)

export const ToolNote = ({ children }: { children: ReactNode }) => <span className="fv-tool-note">{children}</span>

// ── Код с номерами строк ───────────────────────────────────

const MAX_LINES = 30_000

export function TokLine({ toks }: { toks: Tok[] }) {
  return (
    <>
      {toks.map((t, i) =>
        t.c ? (
          <span key={i} className={`tk-${t.c}`}>
            {t.v}
          </span>
        ) : (
          t.v
        ),
      )}
    </>
  )
}

export function CodeView({ text, lang, wrap = false }: { text: string; lang: string; wrap?: boolean }) {
  const lines = useMemo(() => highlightLines(text, lang), [text, lang])
  const shown = lines.length > MAX_LINES ? lines.slice(0, MAX_LINES) : lines
  const digits = String(shown.length).length
  return (
    <div className={`fv-code selectable ${wrap ? 'is-wrap' : ''}`} style={{ ['--fv-digits' as string]: digits }}>
      {shown.map((toks, i) => (
        <div key={i} className="fv-ln">
          <span className="fv-no">{i + 1}</span>
          <span className="fv-lc">
            <TokLine toks={toks} />
            {'\n'}
          </span>
        </div>
      ))}
      {lines.length > MAX_LINES && (
        <div className="fv-more">
          Показаны первые {MAX_LINES.toLocaleString('ru')} строк из {lines.length.toLocaleString('ru')}.
        </div>
      )}
    </div>
  )
}

// ── Таблица ────────────────────────────────────────────────

export const colName = (i: number) => {
  let s = ''
  let n = i + 1
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

export function TableGrid({ rows, header = false, letters = true }: { rows: string[][]; header?: boolean; letters?: boolean }) {
  const cols = rows.reduce((m, r) => Math.max(m, r.length), 0)
  const head = header ? rows[0] : null
  const body = header ? rows.slice(1) : rows
  return (
    <div className="fv-grid selectable">
      <table>
        <thead>
          {letters && (
            <tr className="fv-grid-letters">
              <th />
              {Array.from({ length: cols }, (_, i) => (
                <th key={i}>{colName(i)}</th>
              ))}
            </tr>
          )}
          {head && (
            <tr className="fv-grid-head">
              <th>{letters ? '' : '#'}</th>
              {Array.from({ length: cols }, (_, i) => (
                <th key={i}>{head[i] ?? ''}</th>
              ))}
            </tr>
          )}
        </thead>
        <tbody>
          {body.map((r, ri) => (
            <tr key={ri}>
              <th>{ri + 1 + (header ? 1 : 0)}</th>
              {Array.from({ length: cols }, (_, i) => (
                <td key={i} className={/^-?[\d\s.,]+%?$/.test(r[i] ?? '') ? 'is-num' : ''}>
                  {r[i] ?? ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Картинка с масштабом и перетаскиванием ─────────────────

interface View {
  s: number
  x: number
  y: number
}

export function ZoomImage({
  src,
  alt,
  onError,
  extraTools,
  checker = true,
}: {
  src: string
  alt: string
  onError?: () => void
  extraTools?: ReactNode
  checker?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  const [view, setView] = useState<View | null>(null)
  const fitMode = useRef(true)
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)

  const fitView = useCallback((n: { w: number; h: number }): View | null => {
    const el = box.current
    if (!el) return null
    const cw = el.clientWidth
    const ch = el.clientHeight
    const s = Math.min(1, (cw - 24) / n.w, (ch - 24) / n.h)
    return { s, x: (cw - n.w * s) / 2, y: (ch - n.h * s) / 2 }
  }, [])

  const fit = useCallback(() => {
    if (!nat) return
    fitMode.current = true
    setView(fitView(nat))
  }, [nat, fitView])

  const zoomAt = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      const el = box.current
      if (!el || !nat) return
      fitMode.current = false
      setView((v) => {
        if (!v) return v
        const px = cx ?? el.clientWidth / 2
        const py = cy ?? el.clientHeight / 2
        const s = Math.min(32, Math.max(0.02, v.s * factor))
        const k = s / v.s
        return { s, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
      })
    },
    [nat],
  )

  const actual = useCallback(
    (cx?: number, cy?: number) => {
      const el = box.current
      if (!el || !nat) return
      fitMode.current = false
      setView((v) => {
        if (!v) return v
        const px = cx ?? el.clientWidth / 2
        const py = cy ?? el.clientHeight / 2
        const k = 1 / v.s
        return { s: 1, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
      })
    },
    [nat],
  )

  // колесо — масштаб вокруг курсора (не пассивный обработчик, чтобы не прокручивать страницу)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  // окно поменяло размер — в режиме «вписать» пересчитать
  useEffect(() => {
    const el = box.current
    if (!el || !nat) return
    const ro = new ResizeObserver(() => fitMode.current && setView(fitView(nat)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [nat, fitView])

  useLayoutEffect(() => {
    setNat(null)
    setView(null)
    fitMode.current = true
  }, [src])

  const pct = view ? Math.round(view.s * 100) : 100

  return (
    <Pane
      className="fv-pane-img"
      tools={
        <>
          {extraTools}
          <div className="ml-auto flex items-center gap-1">
            <ToolBtn onClick={() => zoomAt(1 / 1.25)} title="Уменьшить">
              <Minus size={15} />
            </ToolBtn>
            <button className="fv-tool fv-tool-pct" onClick={() => actual()} title="Реальный размер (100%)">
              {pct}%
            </button>
            <ToolBtn onClick={() => zoomAt(1.25)} title="Увеличить">
              <Plus size={15} />
            </ToolBtn>
            <ToolBtn onClick={fit} title="Вписать в окно" active={fitMode.current}>
              <Expand size={14} />
            </ToolBtn>
            {nat && (
              <ToolNote>
                {nat.w} × {nat.h}
              </ToolNote>
            )}
          </div>
        </>
      }
    >
      <div
        ref={box}
        className="fv-zoom"
        onPointerDown={(e) => {
          if (e.button !== 0 || !view) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          fitMode.current = false
          setView((v) => (v ? { ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y } : v))
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          if (fitMode.current && view && view.s < 1) actual(e.clientX - r.left, e.clientY - r.top)
          else fit()
        }}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className={checker ? 'fv-checker' : ''}
          onLoad={(e) => {
            const img = e.currentTarget
            const el = box.current
            const n = {
              w: img.naturalWidth || el?.clientWidth || 800,
              h: img.naturalHeight || el?.clientHeight || 600,
            }
            setNat(n)
            setView(fitView(n))
          }}
          onError={onError}
          style={
            view && nat
              ? {
                  width: nat.w,
                  height: nat.h,
                  transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`,
                  imageRendering: view.s >= 3 ? 'pixelated' : undefined,
                }
              : { opacity: 0 }
          }
        />
      </div>
    </Pane>
  )
}
