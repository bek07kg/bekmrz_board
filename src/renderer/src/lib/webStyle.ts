import { useSyncExternalStore } from 'react'
import type { WebStyle } from '@shared/api'
import { rpc } from './api'

/** Настройки фона-паутины (яркость, толщина, роса, свечение). Хранятся в локальной базе. */
export const DEFAULT_WEB: WebStyle = { brightness: 1, thickness: 1, dew: 1, glow: 1 }

let value: WebStyle = DEFAULT_WEB
let loaded = false
let saveTimer: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()

const emit = () => subs.forEach((f) => f())

function subscribe(cb: () => void) {
  subs.add(cb)
  if (!loaded) {
    loaded = true
    void rpc('appearance.getWeb').then((v) => {
      if (v) {
        value = v
        emit()
      }
    })
  }
  return () => subs.delete(cb)
}

export const useWebStyle = () => useSyncExternalStore(subscribe, () => value)

const isDefault = (s: WebStyle) =>
  (Object.keys(DEFAULT_WEB) as (keyof WebStyle)[]).every((k) => Math.abs(s[k] - DEFAULT_WEB[k]) < 0.001)

/** Поменять настройки: на экране — сразу, в базу — через 300 мс после последнего движения ползунка. */
export function setWebStyle(patch: Partial<WebStyle> | null): void {
  value = patch ? { ...value, ...patch } : DEFAULT_WEB
  emit()
  clearTimeout(saveTimer)
  const snapshot = value
  saveTimer = setTimeout(() => void rpc('appearance.setWeb', isDefault(snapshot) ? null : snapshot), 300)
}
