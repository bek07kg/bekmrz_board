import { memo } from 'react'

/**
 * Ноги паука (вид сверху): 4 пары суставчатых ног + педипальпы.
 * Углы — в градусах от оси X (по часовой, -90° = вверх) для правой стороны,
 * левая — зеркально. Длины — в долях `unit`.
 */
const LEGS: { base: number; dirs: number[]; len: number[] }[] = [
  { base: -60, dirs: [-38, -78, -102], len: [0.74, 0.86, 0.7] }, // I — вперёд
  { base: -26, dirs: [-12, -36, -54], len: [0.7, 0.78, 0.62] }, // II
  { base: 12, dirs: [10, 34, 54], len: [0.62, 0.7, 0.58] }, // III
  { base: 44, dirs: [30, 66, 94], len: [0.76, 0.86, 0.7] }, // IV — назад
]
const PALPS = { base: -80, dirs: [-66, -96], len: [0.26, 0.24] }

type Pt = [number, number]

interface LegGeo {
  root: Pt
  pts: Pt[]
  side: 1 | -1
  index: number
  palp?: boolean
}

interface SpiderGeo {
  size: number
  legs: LegGeo[]
}

const rad = (d: number) => (d * Math.PI) / 180
const r1 = (n: number) => Math.round(n * 10) / 10

function build(body: number, unit: number): SpiderGeo {
  const raw: LegGeo[] = []
  const make = (def: { base: number; dirs: number[]; len: number[] }, side: 1 | -1, index: number, palp?: boolean) => {
    // левая сторона — зеркало: x → -x
    const ang = (d: number) => (side === 1 ? rad(d) : Math.PI - rad(d))
    const root: Pt = [Math.cos(ang(def.base)) * body * 0.9, Math.sin(ang(def.base)) * body * 0.9]
    const pts: Pt[] = [root]
    def.dirs.forEach((d, i) => {
      const [px, py] = pts[pts.length - 1]
      const l = def.len[i] * unit
      pts.push([px + Math.cos(ang(d)) * l, py + Math.sin(ang(d)) * l])
    })
    raw.push({ root, pts, side, index, palp })
  }
  for (const side of [1, -1] as const) {
    LEGS.forEach((l, i) => make(l, side, i))
    make(PALPS, side, 4, true)
  }
  let reach = 0
  for (const l of raw) for (const [x, y] of l.pts) reach = Math.max(reach, Math.abs(x), Math.abs(y))
  const size = Math.ceil(reach + 12) * 2
  const c = size / 2
  const shift = (p: Pt): Pt => [r1(p[0] + c), r1(p[1] + c)]
  return { size, legs: raw.map((l) => ({ ...l, root: shift(l.root), pts: l.pts.map(shift) })) }
}

/** Сегмент ноги: бедро прямое, дальше — лёгкая дуга, выгнутая наружу (как у живой ноги). */
function segment(a: Pt, b: Pt, i: number, c: number) {
  if (i === 0) return `M${a.join(' ')}L${b.join(' ')}`
  const mx = (a[0] + b[0]) / 2
  const my = (a[1] + b[1]) / 2
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  let nx = -dy * 0.12
  let ny = dx * 0.12
  // выгибаем от центра тела
  if (nx * (mx - c) + ny * (my - c) < 0) {
    nx = -nx
    ny = -ny
  }
  return `M${a.join(' ')}Q${r1(mx + nx)} ${r1(my + ny)} ${b.join(' ')}`
}

const cache = new Map<string, SpiderGeo>()
function geometry(body: number, unit: number) {
  const key = `${body}:${unit}`
  let g = cache.get(key)
  if (!g) cache.set(key, (g = build(body, unit)))
  return g
}

/**
 * SVG с ногами, центрированный на теле паука (абсолютно, поверх области узла,
 * без событий мыши). `body` — радиус тела, `unit` — базовая длина сегмента.
 */
export const SpiderLegs = memo(function SpiderLegs({
  body,
  unit,
  width,
  className = '',
}: {
  body: number
  unit: number
  /** Толщина бедра; дальше сегменты тоньше. */
  width: number
  className?: string
}) {
  const g = geometry(body, unit)
  const c = g.size / 2
  const widths = [width, width * 0.74, width * 0.5]
  return (
    <svg
      className={`spider-legs ${className}`}
      width={g.size}
      height={g.size}
      viewBox={`0 0 ${g.size} ${g.size}`}
      style={{ marginLeft: -g.size / 2, marginTop: -g.size / 2 }}
      aria-hidden
    >
      {g.legs.map((l) => {
        const k = l.palp ? 0.8 : 1
        const poly = `M${l.pts.map((p) => p.join(' ')).join('L')}`
        const sway = (l.index % 2 ? 1 : -1) * l.side * (l.palp ? 2.4 : 1.6)
        return (
          <g
            key={`${l.side}${l.index}`}
            className="leg"
            style={
              {
                transformOrigin: `${l.root[0]}px ${l.root[1]}px`,
                '--sway': `${sway}deg`,
                animationDelay: `${-(l.index * 0.9 + (l.side === 1 ? 0 : 0.45))}s`,
              } as React.CSSProperties
            }
          >
            <path d={poly} className="leg-glow" style={{ strokeWidth: width * 2.4 * k }} />
            {l.pts.slice(1).map((p, i) => (
              <path
                key={i}
                d={segment(l.pts[i], p, i, c)}
                className={`leg-seg s${i}`}
                style={{ strokeWidth: widths[i] * k }}
              />
            ))}
            {l.pts.slice(1, -1).map((p, i) => (
              <circle key={i} cx={p[0]} cy={p[1]} r={widths[i] * 0.62 * k} className="leg-joint" />
            ))}
          </g>
        )
      })}
    </svg>
  )
})
