import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

/** Открытые модалки по порядку — Esc закрывает только верхнюю. */
const modalStack: symbol[] = []

/**
 * Встать в стек модалок: пока open, Esc вызывает onClose — только если этот слой верхний.
 * Используют Modal и полноэкранный просмотр вложений.
 */
export function useModalLayer(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    const id = Symbol('modal')
    modalStack.push(id)
    const onKey = (e: KeyboardEvent) => {
      // открыто меню @-упоминаний — Esc закроет его, а не модалку
      if (e.key === 'Escape' && document.querySelector('.mention-menu')) return
      // Esc закрывает только верхнюю модалку
      if (e.key === 'Escape' && modalStack[modalStack.length - 1] === id) {
        e.stopPropagation()
        onCloseRef.current()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      modalStack.splice(modalStack.indexOf(id), 1)
    }
  }, [open])
}

/** Есть ли открытые модалки над данным слоем (для горячих клавиш нижних слоёв). */
export const modalDepth = () => modalStack.length

/**
 * Модалка. Рендерится порталом в body — чтобы не попасть под containing block
 * от предков с backdrop-filter/transform (урок старой версии).
 */
export function Modal({
  open,
  onClose,
  title,
  children,
  width = 520,
  footer,
}: {
  open: boolean
  onClose: () => void
  title?: ReactNode
  children: ReactNode
  width?: number
  footer?: ReactNode
}) {
  useModalLayer(open, onClose)

  if (!open) return null
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm animate-[fade_.15s_ease-out]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal-panel flex max-h-full w-full flex-col overflow-hidden rounded-3xl animate-[pop_.18s_cubic-bezier(.2,.9,.3,1.2)]"
        style={{ maxWidth: width }}
      >
        {title !== undefined && (
          <div className="flex items-center gap-3 px-6 pb-2 pt-5">
            <div className="min-w-0 flex-1 text-[17px] font-semibold tracking-tight">{title}</div>
            <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
              <X size={18} />
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">{children}</div>
        {footer && <div className="flex items-center gap-2 border-t border-white/[0.06] px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

// ── Подтверждение ──────────────────────────────────────────

interface ConfirmOptions {
  title: string
  text?: string
  okText?: string
  danger?: boolean
}

const ConfirmContext = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false)

export const useConfirm = () => useContext(ConfirmContext)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<(v: boolean) => void>(undefined)

  const confirm = useCallback((o: ConfirmOptions) => {
    setOpts(o)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const close = (v: boolean) => {
    resolver.current?.(v)
    setOpts(null)
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal open={!!opts} onClose={() => close(false)} width={420} title={opts?.title}>
        {opts?.text && <p className="text-sm leading-relaxed text-white/60">{opts.text}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn" onClick={() => close(false)}>
            Отмена
          </button>
          <button
            autoFocus
            className={opts?.danger ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={() => close(true)}
          >
            {opts?.okText ?? 'Да'}
          </button>
        </div>
      </Modal>
    </ConfirmContext.Provider>
  )
}
