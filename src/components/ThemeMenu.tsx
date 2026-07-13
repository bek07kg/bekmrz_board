import { useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { THEMES, useTheme } from '../theme'
import { fileToBackground } from '../imageUtils'
import { Field, Scrim } from './modalKit'
import { IconPalette, IconClose, IconCheck, IconImage } from './Icons'

/** Кнопка «Оформление» + модалка выбора темы и своего фона. Самодостаточна. */
export function ThemeMenu() {
  const { theme, setTheme, background, setBackground } = useTheme()
  const [open, setOpen] = useState(false)
  const [bgError, setBgError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const onPickBg = async (file: File | undefined) => {
    if (!file) return
    setBgError('')
    setBusy(true)
    try {
      const url = await fileToBackground(file)
      const saved = setBackground(url)
      if (!saved) {
        setBgError(
          'Фон применён, но слишком большой, чтобы сохранить — после перезагрузки сбросится. Возьмите изображение поменьше.',
        )
      }
    } catch {
      setBgError('Не удалось загрузить изображение')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        className="btn btn-ghost grid h-10 w-10 shrink-0 place-items-center rounded-xl2 p-0"
        onClick={() => setOpen(true)}
        title="Оформление (тема и фон)"
        aria-label="Оформление"
      >
        <IconPalette className="h-5 w-5" />
      </button>

      <AnimatePresence>
        {open && (
          <Scrim onClose={() => setOpen(false)}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold tracking-tight">Оформление</h2>
              <button
                className="btn btn-ghost grid h-8 w-8 place-items-center rounded-xl2 p-0"
                onClick={() => setOpen(false)}
                aria-label="Закрыть"
              >
                <IconClose className="h-[18px] w-[18px]" />
              </button>
            </div>

            {/* Темы */}
            <Field label="Тема">
              <div className="grid grid-cols-2 gap-2">
                {THEMES.map((t) => {
                  const active = theme === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTheme(t.id)}
                      className="flex items-center gap-2.5 rounded-xl2 border p-2.5 text-left transition"
                      style={{
                        borderColor: active ? t.accent : 'var(--glass-border)',
                        background: active
                          ? t.accent + '1f'
                          : 'rgb(var(--ink) / 0.03)',
                      }}
                    >
                      <span
                        className="relative grid h-9 w-9 shrink-0 place-items-center rounded-lg"
                        style={{
                          background: t.bg,
                          boxShadow: 'inset 0 0 0 1px rgba(128,128,128,0.35)',
                        }}
                      >
                        <span
                          className="text-[13px] font-bold"
                          style={{ color: t.ink }}
                        >
                          A
                        </span>
                        <span
                          className="absolute right-1 top-1 h-2 w-2 rounded-full"
                          style={{ background: t.accent }}
                        />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                        {t.name}
                      </span>
                      {active && <IconCheck className="h-4 w-4 shrink-0" />}
                    </button>
                  )
                })}
              </div>
            </Field>

            {/* Свой фон */}
            <Field label="Свой фон">
              {background && (
                <div
                  className="mb-2.5 h-20 w-full rounded-xl2 border border-ink/10 bg-cover bg-center"
                  style={{ backgroundImage: `url("${background}")` }}
                />
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => onPickBg(e.target.files?.[0])}
              />
              <div className="flex gap-2.5">
                <button
                  type="button"
                  className="btn flex-1 justify-center"
                  onClick={() => fileRef.current?.click()}
                  disabled={busy}
                >
                  <IconImage className="h-[17px] w-[17px]" />
                  {busy
                    ? 'Загрузка…'
                    : background
                      ? 'Заменить фон'
                      : 'Загрузить фон'}
                </button>
                {background && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setBackground(null)
                      setBgError('')
                    }}
                  >
                    Убрать
                  </button>
                )}
              </div>
              <p className="text-faint mt-2 text-[12px]">
                Карточки и панели станут «жидким стеклом» поверх фото. Тема и фон
                сохраняются на этом устройстве.
              </p>
              {bgError && (
                <div className="mt-2 text-[12px] text-amber-300">{bgError}</div>
              )}
            </Field>

            <button
              className="btn btn-primary mt-2 w-full justify-center"
              onClick={() => setOpen(false)}
            >
              Готово
            </button>
          </Scrim>
        )}
      </AnimatePresence>
    </>
  )
}
