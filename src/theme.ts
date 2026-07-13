import { useEffect, useState } from 'react'

export interface ThemeDef {
  id: string
  name: string
  /** цвета для превью-свотча в меню */
  bg: string
  accent: string
  ink: string
}

/** Доступные темы (порядок = порядок в меню). */
export const THEMES: ThemeDef[] = [
  { id: 'dark', name: 'Тёмная', bg: '#0a0a0c', accent: '#e6e6ea', ink: '#f5f5f7' },
  { id: 'light', name: 'Светлая', bg: '#eef0f5', accent: '#24262f', ink: '#181a21' },
  { id: 'midnight', name: 'Полночь', bg: '#0a1226', accent: '#38bdf8', ink: '#e0e8f8' },
  { id: 'neon-dark', name: 'Неон тёмный', bg: '#0b0a1e', accent: '#8b5cf6', ink: '#eceefa' },
  { id: 'neon-light', name: 'Неон светлый', bg: '#f4f2ff', accent: '#7c3aed', ink: '#1e1832' },
]

const THEME_KEY = 'bekmrz-theme'
const BG_KEY = 'bekmrz-bg'

/** Применить тему к <html> (dark = дефолт, без атрибута). */
export function applyTheme(id: string) {
  const root = document.documentElement
  if (id && id !== 'dark') root.setAttribute('data-theme', id)
  else root.removeAttribute('data-theme')
}

/** Применить/убрать свой фон (data URL) на <body>. */
export function applyBackground(dataUrl: string | null) {
  const body = document.body
  if (dataUrl) {
    body.style.setProperty('--custom-bg', `url("${dataUrl}")`)
    body.classList.add('has-bg')
  } else {
    body.style.removeProperty('--custom-bg')
    body.classList.remove('has-bg')
  }
}

/** Ранняя инициализация из localStorage (вызывать до рендера — без мигания). */
export function initTheme() {
  try {
    applyTheme(localStorage.getItem(THEME_KEY) || 'dark')
    applyBackground(localStorage.getItem(BG_KEY))
  } catch {
    /* localStorage недоступен — тема по умолчанию */
  }
}

/** Хук оформления: текущая тема + свой фон, сохраняются на устройстве. */
export function useTheme() {
  const [theme, setThemeState] = useState<string>(() => {
    try {
      return localStorage.getItem(THEME_KEY) || 'dark'
    } catch {
      return 'dark'
    }
  })
  const [background, setBgState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(BG_KEY)
    } catch {
      return null
    }
  })

  useEffect(() => {
    applyTheme(theme)
  }, [theme])
  useEffect(() => {
    applyBackground(background)
  }, [background])

  const setTheme = (id: string) => {
    setThemeState(id)
    try {
      localStorage.setItem(THEME_KEY, id)
    } catch {
      /* игнорируем */
    }
  }

  const setBackground = (dataUrl: string | null): boolean => {
    setBgState(dataUrl)
    try {
      if (dataUrl) localStorage.setItem(BG_KEY, dataUrl)
      else localStorage.removeItem(BG_KEY)
      return true
    } catch {
      // переполнение хранилища (слишком большой фон) — применили, но не сохранили
      return false
    }
  }

  return { theme, setTheme, background, setBackground }
}
