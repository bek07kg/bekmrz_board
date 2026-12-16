/** Пауки-пространства для календаря: все уровни вложенных паутин, с путём «Проект › Модуль». */
import type { MapNode } from '@shared/api'
import { rpc } from '../lib/api'

export interface SpaceInfo {
  id: string
  title: string
  icon: string
  color: string
  role: MapNode['role']
  /** Предки через « › » (пусто — главная паутина). */
  path: string
  /** Родитель (для дерева выбора) */
  parentId: string | null
}

/** Цвет своих дел без модуля. */
export const GENERAL_COLOR = '#e4e4e7'
/** Защита от слишком больших/зацикленных деревьев. */
const MAX_NODES = 1000

export const toSpaceInfo = (n: MapNode, path = ''): SpaceInfo => ({
  id: n.id,
  title: n.title || 'Без названия',
  icon: n.icon,
  color: n.color,
  role: n.role,
  path,
  parentId: n.parentId,
})

/** Полное имя: «Проект › Модуль». */
export const fullName = (s: SpaceInfo) => (s.path ? `${s.path} › ${s.title}` : s.title)

/** Обойти все паутины (главную и вложенные) и собрать пространства. */
export async function loadAllSpaces(): Promise<SpaceInfo[]> {
  const out: SpaceInfo[] = []
  const seen = new Set<string>()
  let level: { parentId: string | null; path: string }[] = [{ parentId: null, path: '' }]
  while (level.length > 0 && seen.size < MAX_NODES) {
    const maps = await Promise.all(level.map((l) => rpc('map.load', l.parentId).then((m) => ({ ...l, m }))))
    const next: typeof level = []
    for (const { m, path } of maps) {
      for (const n of m.nodes) {
        if (n.kind !== 'space' || seen.has(n.id)) continue
        seen.add(n.id)
        const info = toSpaceInfo(n, path)
        out.push(info)
        next.push({ parentId: n.id, path: fullName(info) })
      }
    }
    level = next
  }
  return out.sort((a, b) => fullName(a).localeCompare(fullName(b), 'ru'))
}
