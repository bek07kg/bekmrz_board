import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import type { WebStyle } from '@shared/api'
import { DEFAULT_WEB, setWebStyle, useWebStyle } from '../lib/webStyle'

const POPOVER_W = 300

const SLIDERS: { key: keyof WebStyle; label: string; min: number; max: number }[] = [
  { key: 'brightness', label: 'Яркость нитей', min: 0, max: 3 },
  { key: 'thickness', label: 'Толщина нитей', min: 0.5, max: 3 },
  { key: 'dew', label: 'Капельки росы', min: 0, max: 3 },
  { key: 'glow', label: 'Свечение в центре', min: 0, max: 3 },
]

/** Кнопка «Паутина»: ручная настройка фона-паутины. Меняется сразу, сохраняется в базе. */
export function WebStyleButton() {
  const style = useWebStyle()
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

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

  const changed = SLIDERS.some(({ key }) => Math.abs(style[key] - DEFAULT_WEB[key]) > 0.001)

  return (
    <>
      <button
        ref={btnRef}
        className={`bar-btn icon ${open ? 'is-on' : ''}`}
        onClick={() => setOpen((v) => !v)}
        title="Паутина — яркость, толщина, роса, свечение"
      >
        <SlidersHorizontal size={16} />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={popRef}
            className="popover fixed z-50 animate-[pop_.15s_ease-out] p-4"
            style={{ top: pos.top, right: pos.right, width: POPOVER_W }}
          >
            <div className="mb-3 flex items-center gap-2">
              <SlidersHorizontal size={15} className="text-white/60" />
              <span className="text-[13.5px] font-semibold">Паутина</span>
              <button
                className="btn ml-auto h-7 px-2.5 text-[12px]"
                disabled={!changed}
                onClick={() => setWebStyle(null)}
                title="Вернуть как было по умолчанию"
              >
                <RotateCcw size={13} /> Сбросить
              </button>
            </div>
            <div className="space-y-3.5">
              {SLIDERS.map(({ key, label, min, max }) => (
                <label key={key} className="block">
                  <div className="mb-1.5 flex items-baseline justify-between text-[12.5px]">
                    <span className="text-white/75">{label}</span>
                    <span className="tabular-nums text-white/45">
                      {style[key] === 0 ? 'выкл' : `${Math.round(style[key] * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="web-range"
                    min={min}
                    max={max}
                    step={0.05}
                    value={style[key]}
                    onChange={(e) => setWebStyle({ [key]: Number(e.target.value) })}
                    onDoubleClick={() => setWebStyle({ [key]: DEFAULT_WEB[key] })}
                  />
                </label>
              ))}
            </div>
            <div className="mt-3.5 text-[11.5px] leading-snug text-white/35">
              100% — стандартный вид. Двойной клик по ползунку — вернуть 100%.
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
