/**
 * Раскладка ER-диаграммы: таблицы по слоям слева направо — те, на кого ссылаются, левее.
 * Таблицы без связей — сеткой ниже. Чистый модуль (без React/DOM).
 */
import type { SchemaModel, SchemaTable } from './parse'

export const TABLE_HEADER = 34
export const TABLE_ROW = 22
export const TABLE_PAD = 6
const GAP_X = 90
const GAP_Y = 36

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export function tableSize(t: SchemaTable): { w: number; h: number } {
  let chars = t.name.length + 4
  for (const c of t.columns) chars = Math.max(chars, c.name.length + Math.min(c.type.length, 28) + 6)
  const w = Math.max(190, Math.min(380, Math.round(chars * 7.2 + 40)))
  const h = TABLE_HEADER + Math.max(1, t.columns.length) * TABLE_ROW + TABLE_PAD * 2
  return { w, h }
}

export function layoutSchema(model: SchemaModel): Map<string, Box> {
  const sizes = new Map(model.tables.map((t) => [t.key, tableSize(t)]))
  const parents = new Map<string, Set<string>>()
  const linked = new Set<string>()
  for (const r of model.relations) {
    if (r.from === r.to) continue
    linked.add(r.from)
    linked.add(r.to)
    if (!parents.has(r.from)) parents.set(r.from, new Set())
    parents.get(r.from)!.add(r.to)
  }

  // ранг = длиннейший путь до «корня» (таблицы без внешних ключей); циклы разрываем
  const rank = new Map<string, number>()
  const visiting = new Set<string>()
  const rankOf = (k: string): number => {
    const known = rank.get(k)
    if (known !== undefined) return known
    if (visiting.has(k)) return 0
    visiting.add(k)
    let r = 0
    for (const p of parents.get(k) ?? []) r = Math.max(r, rankOf(p) + 1)
    visiting.delete(k)
    rank.set(k, r)
    return r
  }

  const boxes = new Map<string, Box>()
  const linkedTables = model.tables.filter((t) => linked.has(t.key))
  const columns: string[][] = []
  for (const t of linkedTables) {
    const r = rankOf(t.key)
    ;(columns[r] ??= []).push(t.key)
  }

  // упорядочить внутри слоя по среднему положению родителей (меньше пересечений)
  const order = new Map<string, number>()
  const totalArea = linkedTables.reduce((s, t) => {
    const z = sizes.get(t.key)!
    return s + (z.w + GAP_X) * (z.h + GAP_Y)
  }, 0)
  const maxColH = Math.max(1400, Math.sqrt(totalArea) * 1.1)
  let x = 0
  for (const col of columns) {
    if (!col) continue
    col.sort((a, b) => {
      const avg = (k: string) => {
        const ps = [...(parents.get(k) ?? [])].map((p) => order.get(p)).filter((v): v is number => v !== undefined)
        return ps.length ? ps.reduce((s, v) => s + v, 0) / ps.length : Number.MAX_SAFE_INTEGER / 2
      }
      return avg(a) - avg(b)
    })
    // слишком высокий слой переносим в несколько подколонок
    let y = 0
    let colW = 0
    for (const k of col) {
      const z = sizes.get(k)!
      if (y > 0 && y + z.h > maxColH) {
        x += colW + GAP_X
        y = 0
        colW = 0
      }
      boxes.set(k, { x, y, w: z.w, h: z.h })
      order.set(k, y + x * 0.001)
      y += z.h + GAP_Y
      colW = Math.max(colW, z.w)
    }
    x += colW + GAP_X
  }

  // вертикально центрировать подколонки относительно самой высокой
  const byX = new Map<number, string[]>()
  for (const [k, b] of boxes) (byX.get(b.x) ?? byX.set(b.x, []).get(b.x)!).push(k)
  let maxH = 0
  for (const ks of byX.values()) {
    const bottom = Math.max(...ks.map((k) => boxes.get(k)!.y + boxes.get(k)!.h))
    maxH = Math.max(maxH, bottom)
  }
  for (const ks of byX.values()) {
    const bottom = Math.max(...ks.map((k) => boxes.get(k)!.y + boxes.get(k)!.h))
    const shift = Math.round((maxH - bottom) / 2)
    for (const k of ks) boxes.get(k)!.y += shift
  }

  // таблицы без связей — сеткой под диаграммой
  const lonely = model.tables.filter((t) => !linked.has(t.key))
  if (lonely.length) {
    const width = Math.max(x - GAP_X, 900, Math.sqrt(lonely.length) * 300)
    let gx = 0
    let gy = boxes.size ? maxH + GAP_Y * 2.5 : 0
    let rowH = 0
    for (const t of lonely) {
      const z = sizes.get(t.key)!
      if (gx > 0 && gx + z.w > width) {
        gx = 0
        gy += rowH + GAP_Y
        rowH = 0
      }
      boxes.set(t.key, { x: gx, y: gy, w: z.w, h: z.h })
      gx += z.w + GAP_X * 0.5
      rowH = Math.max(rowH, z.h)
    }
  }
  return boxes
}

/** Общие границы раскладки. */
export function boundsOf(boxes: Map<string, Box>): Box {
  let x1 = Infinity
  let y1 = Infinity
  let x2 = -Infinity
  let y2 = -Infinity
  for (const b of boxes.values()) {
    x1 = Math.min(x1, b.x)
    y1 = Math.min(y1, b.y)
    x2 = Math.max(x2, b.x + b.w)
    y2 = Math.max(y2, b.y + b.h)
  }
  if (!Number.isFinite(x1)) return { x: 0, y: 0, w: 0, h: 0 }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}
