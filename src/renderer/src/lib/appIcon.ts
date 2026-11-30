import { useSyncExternalStore } from 'react'
import { rpc } from './api'

/** Свой значок программы (PNG data URL) или null — стандартный паук. Общий для всех компонентов. */
let value: string | null = null
let loaded = false
const subs = new Set<() => void>()

const set = (v: string | null) => {
  value = v
  subs.forEach((f) => f())
}

function subscribe(cb: () => void) {
  subs.add(cb)
  if (!loaded) {
    loaded = true
    void rpc('appearance.getIcon').then(set)
  }
  return () => subs.delete(cb)
}

export const useAppIcon = () => useSyncExternalStore(subscribe, () => value)

/** Выбрать картинку на диске. Возвращает true, если значок поменялся. */
export async function pickAppIcon(): Promise<boolean> {
  const url = await rpc('appearance.pickIcon')
  if (url) set(url)
  return !!url
}

export async function resetAppIcon(): Promise<void> {
  await rpc('appearance.resetIcon')
  set(null)
}
