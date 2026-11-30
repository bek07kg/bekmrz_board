/** Миниатюра ER-диаграммы для превью: статичный SVG по той же раскладке, без @xyflow. */
import { useMemo } from 'react'
import type { SchemaModel } from './parse'
import { boundsOf, layoutSchema, TABLE_HEADER, TABLE_PAD, TABLE_ROW } from './layout'

export function SchemaMini({ model }: { model: SchemaModel }) {
  const { boxes, view } = useMemo(() => {
    const boxes = layoutSchema(model)
    const b = boundsOf(boxes)
    const pad = 30
    return { boxes, view: `${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}` }
  }, [model])
  const withText = model.tables.length <= 16

  return (
    <svg className="er-mini" viewBox={view} preserveAspectRatio="xMidYMid meet" aria-hidden>
      {model.relations.map((r, i) => {
        const a = boxes.get(r.to)
        const c = boxes.get(r.from)
        if (!a || !c) return null
        const ai = model.tables.find((t) => t.key === r.to)?.columns.findIndex((x) => x.name === r.toColumns[0]) ?? -1
        const ci = model.tables.find((t) => t.key === r.from)?.columns.findIndex((x) => x.name === r.fromColumns[0]) ?? -1
        const rowY = (b: typeof a, idx: number) =>
          b.y + (idx >= 0 ? TABLE_HEADER + TABLE_PAD + idx * TABLE_ROW + TABLE_ROW / 2 : TABLE_HEADER / 2)
        const right = a.x + a.w / 2 <= c.x + c.w / 2
        const x1 = right ? a.x + a.w : a.x
        const x2 = right ? c.x : c.x + c.w
        const y1 = rowY(a, ai)
        const y2 = rowY(c, ci)
        const mx = (x1 + x2) / 2
        return <path key={i} d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`} className="er-mini-edge" />
      })}
      {model.tables.map((t) => {
        const b = boxes.get(t.key)
        if (!b) return null
        return (
          <g key={t.key}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={10} className="er-mini-table" />
            <path
              d={`M ${b.x} ${b.y + TABLE_HEADER} V ${b.y + 10} Q ${b.x} ${b.y} ${b.x + 10} ${b.y} H ${b.x + b.w - 10} Q ${b.x + b.w} ${b.y} ${b.x + b.w} ${b.y + 10} V ${b.y + TABLE_HEADER} Z`}
              className="er-mini-head"
            />
            {withText && (
              <text x={b.x + 12} y={b.y + TABLE_HEADER / 2 + 6} className="er-mini-title">
                {t.name.length > 28 ? `${t.name.slice(0, 27)}…` : t.name}
              </text>
            )}
            {t.columns.map((c, i) => {
              const y = b.y + TABLE_HEADER + TABLE_PAD + i * TABLE_ROW
              return withText ? (
                <text key={i} x={b.x + 12} y={y + 15} className={c.pk ? 'er-mini-pk' : c.fk ? 'er-mini-fk' : 'er-mini-col'}>
                  {c.name.length > 30 ? `${c.name.slice(0, 29)}…` : c.name}
                </text>
              ) : (
                <rect
                  key={i}
                  x={b.x + 12}
                  y={y + 7}
                  width={Math.min(b.w - 24, 40 + c.name.length * 6)}
                  height={7}
                  rx={3}
                  className={c.pk ? 'er-mini-pkbar' : c.fk ? 'er-mini-fkbar' : 'er-mini-bar'}
                />
              )
            })}
          </g>
        )
      })}
    </svg>
  )
}
