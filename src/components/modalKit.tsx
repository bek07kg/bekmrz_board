import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import type { ReactNode } from 'react'

/** Затемнённый фон + стеклянная панель с spring-анимацией появления.
 *  Рендерится порталом в <body>: иначе, если модалку открыть из-под элемента
 *  с backdrop-filter (напр. шапка .glass), position:fixed привязывается к нему,
 *  и затемнение перестаёт покрывать весь экран. */
export function Scrim({
  children,
  onClose,
}: {
  children: ReactNode
  onClose: () => void
}) {
  // Esc закрывает окно
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <motion.div
      className="modal-scrim safe-t safe-b fixed inset-0 z-50 grid place-items-center p-3 sm:p-5"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        className="modal scroll-thin max-h-[88vh] max-h-[88dvh] w-full max-w-[460px] overflow-y-auto rounded-xl3 p-5 sm:p-6"
        initial={{ opacity: 0, scale: 0.94, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </motion.div>
    </motion.div>,
    document.body,
  )
}

export function Field({
  label,
  children,
  className = '',
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={`mb-4 ${className}`}>
      <label className="text-dim mb-1.5 block text-xs font-semibold">
        {label}
      </label>
      {children}
    </div>
  )
}
