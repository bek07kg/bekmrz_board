import type { Edge } from '@xyflow/react'
import type { FlowNode } from './nodes'
import { webRing } from './web'

type XY = { x: number; y: number }

const FALLBACK: Record<string, { w: number; h: number }> = {
  core: { w: 190, h: 190 },
  space: { w: 76, h: 76 },
  note: { w: 220, h: 90 },
}

const TAU = Math.PI * 2
const START = -Math.PI / 2 // первый элемент — сверху

const sizeOf = (n: FlowNode) => {
  const f = FALLBACK[n.type ?? 'note'] ?? FALLBACK.note
  return { w: n.measured?.width ?? n.width ?? f.w, h: n.measured?.height ?? n.height ?? f.h }
}
const centerOf = (n: FlowNode): XY => {
  const s = sizeOf(n)
  return { x: n.position.x + s.w / 2, y: n.position.y + s.h / 2 }
}
const norm = (a: number) => ((a % TAU) + TAU) % TAU

/** Развести углы (по кругу) так, чтобы соседние отличались не меньше чем на minSep. */
function spreadAngles(angles: number[], minSep: number): number[] {
  const n = angles.length
  if (n < 2) return angles
  const a = angles.map(norm)
  const order = a.map((_, i) => i).sort((i, j) => a[i] - a[j])
  const s = order.map((i) => a[i])
  for (let iter = 0; iter < 80; iter++) {
    let moved = false
    for (let k = 0; k < n; k++) {
      const next = k === n - 1 ? s[0] + TAU : s[k + 1]
      const gap = next - s[k]
      if (gap < minSep - 1e-4) {
        const d = (minSep - gap) / 2
        s[k] -= d
        if (k === n - 1) s[0] += d
        else s[k + 1] += d
        moved = true
      }
    }
    if (!moved) break
  }
  const out = new Array<number>(n)
  order.forEach((i, k) => (out[i] = s[k]))
  return out
}

/**
 * Раскладка «паутиной»: центр остаётся на месте, пространства — равномерно на
 * первом главном кольце паутины (если не помещаются — «ёлочкой» на кольцах 1–2–…),
 * заметки — на следующем свободном кольце рядом со «своим» пространством
 * (с которым связаны), остальные — равномерно между пространствами.
 * Радиусы колец — общие с фоном (web.ts), поэтому узлы ложатся ровно на нити.
 * Возвращает новые позиции (левый верхний угол) для узлов, которые нужно сдвинуть.
 */
export function radialLayout(nodes: FlowNode[], edges: Edge[], grid?: number): Map<string, XY> {
  const result = new Map<string, XY>()
  if (!nodes.length) return result

  const core = nodes.find((n) => n.type === 'core')
  const c: XY = core
    ? centerOf(core)
    : {
        x: nodes.reduce((s, n) => s + centerOf(n).x, 0) / nodes.length,
        y: nodes.reduce((s, n) => s + centerOf(n).y, 0) / nodes.length,
      }

  const angleOf = (n: FlowNode) => {
    const p = centerOf(n)
    return norm(Math.atan2(p.y - c.y, p.x - c.x) - START)
  }

  const place = (n: FlowNode, angle: number, r: number) => {
    const s = sizeOf(n)
    let x = c.x + Math.cos(angle) * r - s.w / 2
    let y = c.y + Math.sin(angle) * r - s.h / 2
    if (grid) {
      x = Math.round(x / grid) * grid
      y = Math.round(y / grid) * grid
    }
    result.set(n.id, { x, y })
  }

  // ── Пространства: сохраняем их текущий порядок по кругу ──
  const spaces = nodes.filter((n) => n.type === 'space').sort((a, b) => angleOf(a) - angleOf(b))
  const SPACE_ARC = 270 // минимальное расстояние по дуге между пауками на одном кольце
  // сколько колец нужно: соседи на одном кольце стоят через k шагов
  let spaceRings = 0
  if (spaces.length) {
    spaceRings = 1
    while ((spaceRings * TAU * webRing(0)) / spaces.length < SPACE_ARC && spaceRings < 6) spaceRings++
  }
  const spaceAngle = new Map<string, number>()
  spaces.forEach((s, i) => {
    const a = START + (i * TAU) / spaces.length
    spaceAngle.set(s.id, a)
    place(s, a, webRing(i % spaceRings))
  })

  // ── Заметки: следующее кольцо, где они помещаются ──
  const notes = nodes.filter((n) => n.type === 'note')
  if (!notes.length) return result

  const neighbours = new Map<string, string[]>()
  for (const e of edges) {
    if (!neighbours.has(e.source)) neighbours.set(e.source, [])
    if (!neighbours.has(e.target)) neighbours.set(e.target, [])
    neighbours.get(e.source)!.push(e.target)
    neighbours.get(e.target)!.push(e.source)
  }

  const groups = new Map<string, FlowNode[]>() // spaceId → заметки
  const loose: FlowNode[] = []
  for (const n of notes) {
    const owner = (neighbours.get(n.id) ?? []).find((id) => spaceAngle.has(id))
    if (owner) {
      if (!groups.has(owner)) groups.set(owner, [])
      groups.get(owner)!.push(n)
    } else loose.push(n)
  }

  const NOTE_ARC = 260
  let ring = spaceRings
  while ((TAU * webRing(ring)) / notes.length < NOTE_ARC && ring < 12) ring++
  const r2 = webRing(ring)
  const minSep = NOTE_ARC / r2

  const desired: { node: FlowNode; angle: number }[] = []
  for (const [spaceId, list] of groups) {
    const base = spaceAngle.get(spaceId)!
    list
      .sort((a, b) => angleOf(a) - angleOf(b))
      .forEach((n, i) => desired.push({ node: n, angle: base + (i - (list.length - 1) / 2) * minSep }))
  }
  const looseStep = TAU / Math.max(loose.length, 1)
  const looseOffset = spaces.length ? TAU / spaces.length / 2 : 0
  loose
    .sort((a, b) => angleOf(a) - angleOf(b))
    .forEach((n, i) => desired.push({ node: n, angle: START + looseOffset + i * looseStep }))

  const spread = spreadAngles(
    desired.map((d) => d.angle),
    minSep,
  )
  desired.forEach((d, i) => place(d.node, spread[i], r2))

  return result
}
