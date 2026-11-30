import { memo } from 'react'
import { useInternalNode, ViewportPortal } from '@xyflow/react'
import type { WebStyle } from '@shared/api'
import { useWebStyle } from '../lib/webStyle'
import { WEB_RADIUS, webGeometry } from './web'

/** Сама паутина: один SVG, геометрия строится один раз. Центр — (0,0). Вид — по настройкам (WebStyle). */
const op = (v: number) => Math.min(1, Math.max(0, v))
const WebArt = memo(function WebArt({ s }: { s: WebStyle }) {
  const g = webGeometry()
  const R = WEB_RADIUS
  return (
    <svg
      className="spider-web-svg"
      width={R * 2}
      height={R * 2}
      viewBox={`${-R} ${-R} ${R * 2} ${R * 2}`}
      style={{ left: -R, top: -R }}
      aria-hidden
    >
      <defs>
        <radialGradient id="web-fade" gradientUnits="userSpaceOnUse" cx="0" cy="0" r={R}>
          <stop offset="0" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.4" stopColor="#fff" stopOpacity="0.8" />
          <stop offset="0.75" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="web-glow" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="900">
          <stop offset="0" stopColor="#fff" stopOpacity={op(0.07 * s.glow)} />
          <stop offset="0.5" stopColor="#c4b5fd" stopOpacity={op(0.018 * s.glow)} />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      {s.glow > 0 && <circle r="900" fill="url(#web-glow)" />}
      <g fill="none" stroke="url(#web-fade)" strokeLinecap="round" strokeLinejoin="round">
        <path d={g.radials} strokeWidth={1.5 * s.thickness} strokeOpacity={op(0.22 * s.brightness)} />
        <path d={g.minorRings} strokeWidth={1.05 * s.thickness} strokeOpacity={op(0.13 * s.brightness)} />
        <path d={g.mainRings} strokeWidth={1.6 * s.thickness} strokeOpacity={op(0.2 * s.brightness)} />
      </g>
      {s.dew > 0 && (
        <g fill="#fff">
          {g.drops.map((d, i) => (
            <circle key={i} cx={d.x} cy={d.y} r={d.r * Math.sqrt(s.thickness)} opacity={op(d.o * s.dew)} />
          ))}
        </g>
      )}
    </svg>
  )
})

/**
 * Фон-паутина в координатах карты (двигается и масштабируется вместе с ней).
 * Рисуется в слое ViewportPortal, который CSS опускает под рёбра и узлы.
 * Центр — середина большого паука (центрального узла).
 */
export function SpiderWeb({ coreId }: { coreId?: string }) {
  const style = useWebStyle()
  const core = useInternalNode(coreId ?? '')
  const cx = core ? core.internals.positionAbsolute.x + (core.measured.width ?? 0) / 2 : 0
  const cy = core ? core.internals.positionAbsolute.y + (core.measured.height ?? 0) / 2 : 0
  return (
    <ViewportPortal>
      <div className="spider-web" style={{ transform: `translate(${cx}px, ${cy}px)` }}>
        <WebArt s={style} />
      </div>
    </ViewportPortal>
  )
}
