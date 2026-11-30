/** Глобальное состояние полноэкранного просмотрщика: открыть можно откуда угодно, показывает <ViewerHost/>. */
import { useSyncExternalStore } from 'react'
import type { ViewKind } from './formats'

export interface ViewerFile {
  attachmentId: string
  name: string
  mime: string
  url: string
}

/** Что получает каждый вид просмотра. */
export interface ViewProps {
  file: ViewerFile
  kind: ViewKind
}

export interface ViewerState {
  files: ViewerFile[]
  startId: string
  /** Номер открытия — чтобы повторное открытие сбрасывало состояние. */
  seq: number
}

let state: ViewerState | null = null
let seq = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

// ── Вкладки файлов внутри экрана паука (как в редакторе кода) ──

export interface FileTabs {
  files: ViewerFile[]
  /** Открытая вкладка-файл; null — показан обычный раздел (библиотека, задачи…). */
  active: string | null
  /** Растёт при каждом открытии файла — чтобы закрыть карточку задачи поверх. */
  seq: number
}

const EMPTY_TABS: FileTabs = { files: [], active: null, seq: 0 }
/** Паук, на экране которого сейчас открываются файлы (null — экрана паука нет, тогда — поверх всего). */
let dockHost: string | null = null
const tabsBySpace = new Map<string, FileTabs>()

export function setDockHost(spaceId: string | null): void {
  dockHost = spaceId
}

const putTabs = (spaceId: string, t: FileTabs) => {
  tabsBySpace.set(spaceId, t)
  emit()
}

export function activateTab(spaceId: string, attachmentId: string | null): void {
  const t = tabsBySpace.get(spaceId) ?? EMPTY_TABS
  if (t.active === attachmentId) return
  putTabs(spaceId, { ...t, active: attachmentId })
}

export function closeTab(spaceId: string, attachmentId: string): void {
  const t = tabsBySpace.get(spaceId)
  if (!t) return
  const i = t.files.findIndex((f) => f.attachmentId === attachmentId)
  if (i < 0) return
  const files = t.files.filter((f) => f.attachmentId !== attachmentId)
  // закрыли открытую — переходим на соседнюю, последнюю — обратно в раздел
  const active = t.active !== attachmentId ? t.active : (files[Math.min(i, files.length - 1)]?.attachmentId ?? null)
  putTabs(spaceId, { ...t, files, active })
}

export const useFileTabs = (spaceId: string) => useSyncExternalStore(subscribe, () => tabsBySpace.get(spaceId) ?? EMPTY_TABS)

export function setViewer(files: ViewerFile[], startId: string): void {
  const list = files.filter((f) => f && f.url)
  if (!list.length) return
  const start = list.find((f) => f.attachmentId === startId) ?? list[0]
  if (dockHost) {
    const t = tabsBySpace.get(dockHost) ?? EMPTY_TABS
    const i = t.files.findIndex((f) => f.attachmentId === start.attachmentId)
    // уже открыт — обновляем (могли переименовать) и показываем
    const files = i < 0 ? [...t.files, start] : t.files.map((f, k) => (k === i ? start : f))
    putTabs(dockHost, { files, active: start.attachmentId, seq: t.seq + 1 })
    return
  }
  state = { files: list, startId: start.attachmentId, seq: ++seq }
  emit()
}

export function closeViewer(): void {
  if (!state) return
  state = null
  emit()
}

const subscribe = (f: () => void) => {
  subs.add(f)
  return () => subs.delete(f)
}

export const useViewerState = () => useSyncExternalStore(subscribe, () => state)
