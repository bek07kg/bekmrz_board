/**
 * Раскладка детей раскрытого паука на одной карте (общая для программы, MCP и переноса старых данных).
 *
 * Координаты ребёнка хранятся относительно левого верхнего угла родителя — так ребёнок
 * двигается вместе с родителем. Дети стоят «веером» снаружи: в сторону от центра паутины.
 */

export type XY = { x: number; y: number }
export type Size = { w: number; h: number }

/** Размеры тел узлов на карте (как в renderer/map). */
export const NODE_SIZE: Record<'core' | 'space' | 'note', Size> = {
  core: { w: 190, h: 190 },
  space: { w: 76, h: 76 },
  note: { w: 220, h: 90 },
}

/** Расстояние от центра родителя до центра ребёнка. */
export const CHILD_RADIUS = 270
/** Шаг между соседями в веере (радианы). */
const STEP = Math.PI / 6

export const sizeOfKind = (kind: string): Size => NODE_SIZE[kind as keyof typeof NODE_SIZE] ?? NODE_SIZE.note

/**
 * Углы веера для n детей вокруг направления `outward`: по одному в каждую сторону от него.
 * Больше 11 — по кругу целиком.
 */
export function fanAngles(outward: number, n: number): number[] {
  if (n <= 0) return []
  if (n > 11) return Array.from({ length: n }, (_, i) => outward + (i * Math.PI * 2) / n)
  return Array.from({ length: n }, (_, i) => outward + (i - (n - 1) / 2) * STEP)
}

/** Позиция ребёнка (левый верхний угол, относительно родителя) по углу от центра родителя. */
export function childPos(angle: number, parent: Size, child: Size, radius = CHILD_RADIUS): XY {
  const cx = parent.w / 2 + Math.cos(angle) * radius
  const cy = parent.h / 2 + Math.sin(angle) * radius
  return { x: Math.round(cx - child.w / 2), y: Math.round(cy - child.h / 2) }
}

/** Центр ребёнка относительно центра родителя (по сохранённой позиции). */
export function childOffset(pos: XY, parent: Size, child: Size): XY {
  return { x: pos.x + child.w / 2 - parent.w / 2, y: pos.y + child.h / 2 - parent.h / 2 }
}

/**
 * Свободное место для нового ребёнка: ближе к направлению «наружу» и подальше от уже стоящих детей.
 * `taken` — центры существующих детей относительно центра родителя.
 */
export function freeChildPos(outward: number, taken: XY[], parent: Size, child: Size): XY {
  let best = outward
  let bestR = CHILD_RADIUS
  let bestScore = -Infinity
  for (let ring = 0; ring < 3; ring++) {
    const r = CHILD_RADIUS + ring * 130
    for (let k = 0; k < 24; k++) {
      // по очереди в обе стороны от «наружу»: 0, +15°, −15°, +30°…
      const a = outward + Math.ceil(k / 2) * (k % 2 ? 1 : -1) * (Math.PI / 12)
      const p = { x: Math.cos(a) * r, y: Math.sin(a) * r }
      const room = taken.length ? Math.min(...taken.map((t) => Math.hypot(t.x - p.x, t.y - p.y))) : 1e4
      const score = Math.min(room, 260) - k * 4 - ring * 60
      if (score > bestScore) {
        bestScore = score
        best = a
        bestR = r
        if (room >= 200 && ring === 0) return childPos(a, parent, child, r)
      }
    }
    if (bestScore >= 150) break
  }
  return childPos(best, parent, child, bestR)
}

/** Узел для расчётов: позиция (у детей — относительно родителя), тип и родитель. */
export interface LayoutNode {
  id: string
  kind: string
  x: number
  y: number
  parentId: string | null
}

/**
 * Направление «наружу» от паука (радианы): куда раскрывать его детей.
 * Главный паук — от центра паутины (core); ребёнок — продолжая линию от своего родителя.
 */
export function outwardOf(node: LayoutNode, get: (id: string) => LayoutNode | undefined, core?: LayoutNode): number {
  const s = sizeOfKind(node.kind)
  if (node.parentId) {
    const parent = get(node.parentId)
    if (!parent) return -Math.PI / 2
    const o = childOffset(node, sizeOfKind(parent.kind), s)
    return Math.hypot(o.x, o.y) < 1 ? -Math.PI / 2 : Math.atan2(o.y, o.x)
  }
  if (!core || core.id === node.id) return -Math.PI / 2
  const cs = sizeOfKind(core.kind)
  const dx = node.x + s.w / 2 - (core.x + cs.w / 2)
  const dy = node.y + s.h / 2 - (core.y + cs.h / 2)
  return Math.hypot(dx, dy) < 1 ? -Math.PI / 2 : Math.atan2(dy, dx)
}

/**
 * Разложить всех детей каждого паука веером (перенос со старых вложенных паутин,
 * где координаты были вокруг большого центра). Возвращает новые позиции.
 */
export function relayoutChildren(nodes: LayoutNode[]): Map<string, XY> {
  const byId = new Map(nodes.map((n) => [n.id, { ...n }]))
  const core = nodes.find((n) => n.kind === 'core' && !n.parentId)
  const kids = new Map<string, LayoutNode[]>()
  for (const n of byId.values()) if (n.parentId && byId.has(n.parentId)) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n])
  const out = new Map<string, XY>()
  // сверху вниз: направление ребёнка зависит от уже разложенного родителя
  const queue = nodes.filter((n) => !n.parentId || !byId.has(n.parentId)).map((n) => n.id)
  const seen = new Set<string>()
  while (queue.length) {
    const id = queue.shift()!
    if (seen.has(id)) continue
    seen.add(id)
    const p = byId.get(id)!
    const list = kids.get(id) ?? []
    if (!list.length) continue
    const angles = fanAngles(outwardOf(p, (k) => byId.get(k), core), list.length)
    list.forEach((c, i) => {
      const pos = childPos(angles[i], sizeOfKind(p.kind), sizeOfKind(c.kind))
      c.x = pos.x
      c.y = pos.y
      out.set(c.id, pos)
      queue.push(c.id)
    })
  }
  return out
}
