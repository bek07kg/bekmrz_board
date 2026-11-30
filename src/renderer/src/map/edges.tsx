import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  BaseEdge,
  EdgeLabelRenderer,
  useInternalNode,
  useReactFlow,
  type ConnectionLineComponentProps,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react'
import { X } from 'lucide-react'
import type { FlowNode } from './nodes'

// ── Наведение на узел: крошечный внешний стор ─────────────
// Рёбра подписываются только на «касается ли наведение моих концов»,
// поэтому перерисовываются лишь соседние рёбра, а не вся карта.

let hoveredNode: string | null = null
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function setHoveredNode(id: string | null) {
  if (hoveredNode === id) return
  hoveredNode = id
  listeners.forEach((fn) => fn())
}

function useTouchesHovered(a: string, b: string) {
  return useSyncExternalStore(subscribe, () => hoveredNode === a || hoveredNode === b)
}

// ── Геометрия нити ────────────────────────────────────────

type XY = { x: number; y: number }

/** Пауки (центр и пространства) — круглые: нить крепится к краю тела, а не к порту. */
function bodyOf(n: InternalNode<FlowNode> | null | undefined) {
  if (!n || n.type === 'note') return null
  const w = n.measured.width ?? 0
  const h = n.measured.height ?? 0
  if (!w || !h) return null
  return { x: n.internals.positionAbsolute.x + w / 2, y: n.internals.positionAbsolute.y + h / 2, r: Math.min(w, h) / 2 }
}

/** Концы нити: для круглых узлов — точка на окружности тела в сторону другого конца. */
function endpoints(
  sNode: InternalNode<FlowNode> | null | undefined,
  tNode: InternalNode<FlowNode> | null | undefined,
  sHandle: XY,
  tHandle: XY,
): [XY, XY] {
  const sb = bodyOf(sNode)
  const tb = bodyOf(tNode)
  const sRef = sb ?? sHandle
  const tRef = tb ?? tHandle
  const dx = tRef.x - sRef.x
  const dy = tRef.y - sRef.y
  const d = Math.hypot(dx, dy) || 1
  const ux = dx / d
  const uy = dy / d
  const s = sb ? { x: sb.x + ux * (sb.r + 1), y: sb.y + uy * (sb.r + 1) } : sHandle
  const t = tb ? { x: tb.x - ux * (tb.r + 1), y: tb.y - uy * (tb.r + 1) } : tHandle
  return [s, t]
}

/** Шёлковая нить: квадратичная кривая, слегка провисающая под «весом». */
function silkPath(s: XY, t: XY): [path: string, labelX: number, labelY: number] {
  const dx = t.x - s.x
  const dy = t.y - s.y
  const d = Math.hypot(dx, dy) || 1
  // провисание сильнее у горизонтальных нитей, у вертикальных — почти нет
  const sag = Math.min(d * 0.09, 70) * (0.25 + 0.75 * Math.abs(dx / d))
  const cx = (s.x + t.x) / 2
  const cy = (s.y + t.y) / 2 + sag
  const path = `M${s.x},${s.y} Q${cx},${cy} ${t.x},${t.y}`
  // середина кривой (t = 0.5)
  return [path, (s.x + 2 * cx + t.x) / 4, (s.y + 2 * cy + t.y) / 4]
}

/** Стабильный псевдослучайный сдвиг анимации — чтобы блики не бежали в ногу. */
const phase = (id: string) => {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return -(Math.abs(h) % 9000) / 1000
}

// ── Ребро «шёлковая нить» ─────────────────────────────────

export const SilkEdge = memo(function SilkEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  selected,
  deletable,
}: EdgeProps) {
  const rf = useReactFlow()
  const src = useInternalNode<FlowNode>(source)
  const tgt = useInternalNode<FlowNode>(target)
  const nearHover = useTouchesHovered(source, target)
  const [hover, setHover] = useState(false)
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(leaveTimer.current), [])

  const enter = () => {
    clearTimeout(leaveTimer.current)
    setHover(true)
  }
  // небольшая задержка — чтобы успеть довести курсор до кнопки «×»
  const leave = () => {
    clearTimeout(leaveTimer.current)
    leaveTimer.current = setTimeout(() => setHover(false), 160)
  }

  const [s, t] = endpoints(src, tgt, { x: sourceX, y: sourceY }, { x: targetX, y: targetY })
  const [path, labelX, labelY] = silkPath(s, t)

  const active = !!selected || hover || nearHover || !!src?.selected || !!tgt?.selected

  return (
    <>
      <g className={`silk-edge ${active ? 'is-active' : ''} ${selected ? 'is-selected' : ''} ${deletable === false ? 'is-tree' : ''}`}>
        <path d={path} className="silk-halo" />
        <BaseEdge path={path} className="silk-line" interactionWidth={0} />
        <path d={path} pathLength={100} className="silk-shimmer" style={{ animationDelay: `${phase(id)}s` }} />
        <circle cx={s.x} cy={s.y} r={2.2} className="silk-knot" />
        <circle cx={t.x} cy={t.y} r={2.2} className="silk-knot" />
        <path
          d={path}
          className="react-flow__edge-interaction"
          fill="none"
          strokeOpacity={0}
          strokeWidth={22}
          onMouseEnter={enter}
          onMouseLeave={leave}
        />
      </g>
      {/* нить «паук → его дети» не удаляется: она показывает, что паук внутри */}
      {(selected || hover) && deletable !== false && (
        <EdgeLabelRenderer>
          <div
            className="edge-del nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            onMouseEnter={enter}
            onMouseLeave={leave}
          >
            <button
              title="Удалить нить"
              onClick={(e) => {
                e.stopPropagation()
                void rf.deleteElements({ edges: [{ id }] })
              }}
            >
              <X size={11} strokeWidth={2.6} />
            </button>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
})

/** Тип 'flow' оставлен для совместимости с уже созданными рёбрами. */
export const edgeTypes = { flow: SilkEdge }

// ── Нить во время протягивания связи ─────────────────────

export function SilkConnectionLine({
  fromX,
  fromY,
  toX,
  toY,
  fromNode,
  connectionStatus,
}: ConnectionLineComponentProps<FlowNode>) {
  const to = { x: toX, y: toY }
  const [s] = endpoints(fromNode, null, { x: fromX, y: fromY }, to)
  const [path] = silkPath(s, to)
  return (
    <g className={`silk-connection ${connectionStatus === 'valid' ? 'is-valid' : ''}`}>
      <path d={path} className="silk-halo" />
      <path d={path} className="react-flow__connection-path silk-connection-line" />
      <path d={path} pathLength={100} className="silk-shimmer" />
      <circle cx={s.x} cy={s.y} r={2.4} className="silk-knot" />
      <circle cx={toX} cy={toY} r={4.5} className="silk-connection-tip" />
    </g>
  )
}
