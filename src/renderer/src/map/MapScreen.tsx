import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useConnection,
  useReactFlow,
  type Connection,
  type Edge,
  type OnConnectEnd,
  type Viewport,
} from '@xyflow/react'
import { CalendarDays, Crosshair, Grid3x3, LayoutGrid, Orbit, PanelLeft, StickyNote } from 'lucide-react'
import type { MapEdge, MapNode, MapTree, NodePatch, SpaceStats } from '@shared/api'
import { childOffset, freeChildPos, outwardOf, sizeOfKind, type LayoutNode } from '@shared/treeLayout'
import { rpc } from '../lib/api'
import { LogoIcon } from '../components/Logo'
import { useNavigate } from '../nav'
import { RemindersButton } from '../reminders/RemindersButton'
import { SearchButton } from '../search/SearchPalette'
import { useConfirm } from '../ui/Modal'
import { McpDocsButton } from '../agents/McpDocs'
import { HomeDock } from '../home/HomeDock'
import { AddMenu, type AddKind } from './AddMenu'
import { SilkConnectionLine, edgeTypes, setHoveredNode } from './edges'
import { InfoButton } from './InfoButton'
import { radialLayout } from './layout'
import { NodeEditor } from './NodeEditor'
import { MapActionsContext, SPACE_BODY, nodeTypes, type FlowNode, type MapActions } from './nodes'
import { SpiderWeb } from './SpiderWeb'
import { WebStyleButton } from './WebStyleButton'
import { webRing } from './web'
import { contentsText } from '../lib/contents'
import './map.css'

/** Ребёнок раскрытого паука привязан к родителю: координаты относительно него, двигается вместе с ним. */
const toFlowNode = (n: MapNode): FlowNode => ({
  id: n.id,
  type: n.kind,
  position: { x: n.x, y: n.y },
  data: { node: n },
  deletable: n.kind !== 'core',
  ...(n.parentId ? { parentId: n.parentId } : {}),
})

/** Раздел и проект раскрываются на карте (внутри — пауки); модуль и база данных открывают свою страницу. */
const canExpand = (n: MapNode) => n.kind === 'space' && (n.role === 'section' || n.role === 'project')

/** Нить от раскрытого паука к его детям-паукам (рисуется, не хранится). */
const TREE_EDGE = 'tree:'
function treeEdgesOf(nodes: MapNode[], stored: MapEdge[]): Edge[] {
  const linked = new Set(stored.flatMap((e) => [`${e.source}>${e.target}`, `${e.target}>${e.source}`]))
  return nodes
    .filter((n) => n.parentId && n.kind === 'space' && !linked.has(`${n.parentId}>${n.id}`))
    .map((n) => ({
      id: TREE_EDGE + n.id,
      source: n.parentId!,
      target: n.id,
      type: 'flow',
      deletable: false,
      selectable: false,
      className: 'is-tree',
    }))
}

// ── Какие пауки раскрыты (запоминаем между запусками) ──
const EXPANDED_KEY = 'spider:expanded'
const readExpanded = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
const writeExpanded = (ids: Iterable<string>) => {
  try {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify([...ids]))
  } catch {
    /* ignore */
  }
}

const toFlowEdge = (e: MapEdge): Edge => ({
  id: e.id,
  source: e.source,
  target: e.target,
  sourceHandle: e.sourceHandle,
  targetHandle: e.targetHandle,
  type: 'flow',
})

const OPPOSITE: Record<string, string> = { t: 'b', b: 't', l: 'r', r: 'l' }
const SIZE: Record<AddKind, { w: number; h: number }> = {
  space: { w: SPACE_BODY, h: SPACE_BODY },
  note: { w: 220, h: 90 },
}
const GRID = 24
/** Отступы fitView: место под панели + ноги и подписи пауков (они вне габаритов узла). */
const FIT_PADDING = { top: '140px', bottom: '110px', left: '110px', right: '110px' } as const
const GRID_KEY = 'spider:map-snap'
/** Ключ до переименования проекта — читаем, если нового ещё нет. */
const LEGACY_GRID_KEY = 'bekmrz:map-snap'

const readSnap = () => {
  try {
    return (localStorage.getItem(GRID_KEY) ?? localStorage.getItem(LEGACY_GRID_KEY)) === '1'
  } catch {
    return false
  }
}
const writeSnap = (v: boolean) => {
  try {
    localStorage.setItem(GRID_KEY, v ? '1' : '0')
  } catch {
    /* ignore */
  }
}

// Панель «задачи / цели / регулярные» под логотипом: показана по умолчанию
const DOCK_KEY = 'spider:dock'
const readDock = () => {
  try {
    return localStorage.getItem(DOCK_KEY) !== '0'
  } catch {
    return true
  }
}
const writeDock = (v: boolean) => {
  try {
    localStorage.setItem(DOCK_KEY, v ? '1' : '0')
  } catch {
    /* ignore */
  }
}

/** Сколько пауки втягиваются в родителя при «Закрыть» (как node-out в map.css). */
const LEAVE_MS = 240

const easeInOut =(t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')

export function MapScreen({
  focusNodeId,
  expandId,
  routineId,
}: {
  focusNodeId?: string
  expandId?: string
  routineId?: string
}) {
  const [data, setData] = useState<MapTree | null>(null)

  useEffect(() => {
    const want = readExpanded()
    if (expandId && !want.includes(expandId)) want.push(expandId)
    void rpc('map.tree', want, focusNodeId ?? null).then((d) => {
      writeExpanded(d.expanded)
      setData(d)
    })
  }, [focusNodeId, expandId])

  if (!data) return <div className="h-full" />
  return (
    <ReactFlowProvider>
      <Flow initial={data} focusNodeId={focusNodeId ?? expandId} routineId={routineId} />
    </ReactFlowProvider>
  )
}

function Flow({ initial, focusNodeId, routineId }: { initial: MapTree; focusNodeId?: string; routineId?: string }) {
  const navigate = useNavigate()
  const rf = useReactFlow<FlowNode, Edge>()
  const confirm = useConfirm()
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(initial.nodes.map(toFlowNode))
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([
    ...initial.edges.map(toFlowEdge),
    ...treeEdgesOf(initial.nodes, initial.edges),
  ])
  const [stats, setStats] = useState<Record<string, SpaceStats>>(initial.stats)
  const [childCount, setChildCount] = useState<Record<string, number>>(initial.childCount)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(initial.expanded))
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded
  const [editing, setEditing] = useState<MapNode | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; from?: { id: string; handle: string } } | null>(null)
  const [snap, setSnap] = useState(readSnap)
  const [dock, setDock] = useState(readDock)
  const toggleDock = () =>
    setDock((v) => {
      writeDock(!v)
      return !v
    })
  const [arranging, setArranging] = useState(false)
  const snapRef = useRef(snap)
  snapRef.current = snap
  const arrangingRef = useRef(arranging)
  arrangingRef.current = arranging
  const saveVpTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wrapRef = useRef<HTMLDivElement>(null)
  const connecting = useConnection((c) => c.inProgress)

  const coreId = useMemo(() => initial.nodes.find((n) => n.kind === 'core' && !n.parentId)?.id, [initial])
  const alone = nodes.length <= 1

  // ── Перечитать карту: после раскрытия/сворачивания и при изменениях снаружи (агент через MCP) ──
  const refreshReq = useRef(0)
  const retryTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const refresh = useCallback(
    async (want: ReadonlySet<string> = expandedRef.current) => {
      clearTimeout(retryTimer.current)
      const id = ++refreshReq.current
      const fresh = await rpc('map.tree', [...want], null)
      if (id !== refreshReq.current) return
      // пользователь тащит узел или идёт «Упорядочить» — не мешаем, попробуем чуть позже
      if (arrangingRef.current || rf.getNodes().some((n) => n.dragging)) {
        retryTimer.current = setTimeout(() => void refreshRef.current(want), 800)
        return
      }
      writeExpanded(fresh.expanded)
      const nextExpanded = new Set(fresh.expanded)
      expandedRef.current = nextExpanded
      setExpanded(nextExpanded)
      setStats(fresh.stats)
      setChildCount(fresh.childCount)
      setNodes((ns) => {
        const cur = new Map(ns.map((n) => [n.id, n]))
        // порядок — как пришёл с сервера: родитель всегда раньше детей
        return fresh.nodes.map((f) => {
          const n = cur.get(f.id)
          if (!n) return toFlowNode(f)
          const old = n.data.node
          const samePos = Math.abs(f.x - n.position.x) < 0.5 && Math.abs(f.y - n.position.y) < 0.5
          const sameParent = (n.parentId ?? null) === (f.parentId ?? null)
          if (samePos && sameParent && !n.className && f.updatedAt === old.updatedAt && f.image === old.image) return n // без перерисовки
          // выделение, размеры и прочее состояние React Flow сохраняем
          // className — снять is-leaving, если паука открыли снова, пока он втягивался
          const next: FlowNode = { ...n, className: undefined, position: samePos ? n.position : { x: f.x, y: f.y }, data: { node: f } }
          if (f.parentId) next.parentId = f.parentId
          else delete next.parentId
          return next
        })
      })
      setEdges((es) => {
        const selected = new Set(es.filter((e) => e.selected).map((e) => e.id))
        return [
          ...fresh.edges.map((e) => ({ ...toFlowEdge(e), selected: selected.has(e.id) })),
          ...treeEdgesOf(fresh.nodes, fresh.edges),
        ]
      })
      // редактор узла, которого больше нет, — закрыть
      const alive = new Set(fresh.nodes.map((n) => n.id))
      setEditing((c) => (c && !alive.has(c.id) ? null : c))
    },
    [rf, setNodes, setEdges],
  )

  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  // ── Действия с узлами ──
  const updateNode = useCallback(
    async (id: string, patch: NodePatch) => {
      const updated = await rpc('nodes.update', id, patch)
      setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, node: updated } } : n)))
    },
    [setNodes],
  )

  // ── Раскрыть / свернуть паука на карте ──
  /** Раскрытые пауки ушли за край экрана — плавно сдвинуть карту (приближать не будем, только отдалить при нужде). */
  const reveal = useCallback(
    (id: string) => {
      const ids = [id, ...rf.getNodes().filter((n) => n.parentId === id).map((n) => n.id)]
      const box = wrapRef.current?.getBoundingClientRect()
      if (!box || ids.length < 2) return
      const out = ids.some((nid) => {
        const n = rf.getInternalNode(nid)
        if (!n) return false
        const a = rf.flowToScreenPosition(n.internals.positionAbsolute)
        const b = rf.flowToScreenPosition({
          x: n.internals.positionAbsolute.x + (n.measured.width ?? 0),
          y: n.internals.positionAbsolute.y + (n.measured.height ?? 0),
        })
        // запас под панели сверху и подписи снизу
        return a.x < box.left + 40 || a.y < box.top + 110 || b.x > box.right - 40 || b.y > box.bottom - 90
      })
      if (out) void rf.fitView({ nodes: ids.map((nid) => ({ id: nid })), duration: 500, padding: FIT_PADDING, maxZoom: rf.getZoom() })
    },
    [rf],
  )

  const toggle = useCallback(
    (id: string) => {
      const next = new Set(expandedRef.current)
      const closing = next.has(id)
      if (closing) next.delete(id)
      else next.add(id)
      expandedRef.current = next
      setExpanded(next)
      if (!closing) {
        void refresh(next).then(() => requestAnimationFrame(() => reveal(id)))
        return
      }
      // «Закрыть»: пауки внутри (на всю глубину) втягиваются в родителя, потом исчезают
      const all = rf.getNodes()
      const leaving = new Set<string>()
      for (let grew = true; grew; ) {
        grew = false
        for (const n of all) {
          if (n.parentId && (n.parentId === id || leaving.has(n.parentId)) && !leaving.has(n.id)) {
            leaving.add(n.id)
            grew = true
          }
        }
      }
      if (!leaving.size || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        void refresh(next)
        return
      }
      setNodes((ns) => ns.map((n) => (leaving.has(n.id) ? { ...n, className: 'is-leaving', selected: false } : n)))
      setEdges((es) =>
        es.map((e) =>
          leaving.has(e.source) || leaving.has(e.target) ? { ...e, className: `${e.className ?? ''} is-leaving` } : e,
        ),
      )
      // набор берём на момент срабатывания: за это время паука могли снова открыть
      setTimeout(() => void refresh(expandedRef.current), LEAVE_MS)
    },
    [refresh, reveal, rf, setNodes, setEdges],
  )

  const openPage = useCallback((id: string) => navigate({ screen: 'space', nodeId: id }), [navigate])

  /** «Открыть»: раздел/проект с пауками внутри — раскрыть/закрыть на карте; иначе — страница паука. */
  const onOpenSpace = useCallback(
    (id: string) => {
      const n = rf.getNode(id)?.data.node
      if (!n) return
      if (canExpand(n) && (childCount[id] ?? 0) > 0) toggle(id)
      else openPage(id)
    },
    [rf, childCount, toggle, openPage],
  )

  /** Узел карты для расчёта раскладки (позиции детей — относительно родителя). */
  const layoutGet = useCallback(
    (id: string): LayoutNode | undefined => {
      const n = rf.getNode(id)
      return n ? { id, kind: n.type ?? 'note', x: n.position.x, y: n.position.y, parentId: n.parentId ?? null } : undefined
    },
    [rf],
  )

  /** Новый паук внутри раздела/проекта: веером снаружи, родитель раскрывается. */
  const addChild = useCallback(
    async (parentId: string) => {
      const parent = layoutGet(parentId)
      if (!parent) return
      const ps = sizeOfKind(parent.kind)
      // уже стоящие дети (и свёрнутые тоже — их позиции знает сервер, поэтому сначала раскрываем)
      const next = new Set(expandedRef.current).add(parentId)
      expandedRef.current = next
      if (!expanded.has(parentId)) await refresh(next)
      const taken = rf
        .getNodes()
        .filter((n) => n.parentId === parentId)
        .map((n) => childOffset(n.position, ps, sizeOfKind(n.type ?? 'note')))
      const core = coreId ? layoutGet(coreId) : undefined
      const pos = freeChildPos(outwardOf(parent, layoutGet, core), taken, ps, sizeOfKind('space'))
      const node = await rpc('nodes.create', { kind: 'space', x: pos.x, y: pos.y, parentId })
      await refresh(next)
      setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === node.id })))
      requestAnimationFrame(() => reveal(parentId))
      setEditing(node)
    },
    [rf, coreId, expanded, layoutGet, refresh, reveal, setNodes],
  )

  const actions: MapActions = useMemo(
    () => ({
      stats,
      childCount,
      expanded,
      open: onOpenSpace,
      toggle,
      page: openPage,
      addChild: (id) => void addChild(id),
      edit: (id) => {
        const n = rf.getNode(id)
        if (n) setEditing(n.data.node)
      },
      remove: (id) => void rf.deleteElements({ nodes: [{ id }] }),
      update: (id, patch) => void updateNode(id, patch),
      alone,
    }),
    [stats, childCount, expanded, onOpenSpace, toggle, openPage, addChild, rf, updateNode, alone],
  )

  // ── Создание ──
  const createAt = useCallback(
    async (kind: AddKind, screen: { x: number; y: number }, from?: { id: string; handle: string }) => {
      const abs = rf.screenToFlowPosition(screen)
      // от раздела/проекта — новый узел внутри него; от его ребёнка — рядом (тот же родитель); иначе — на главной
      const fromNode = from ? rf.getNode(from.id) : undefined
      const inside = !!fromNode && canExpand(fromNode.data.node)
      const parentId = inside ? fromNode!.id : (fromNode?.parentId ?? null)
      const origin = parentId ? rf.getInternalNode(parentId)?.internals.positionAbsolute : undefined
      const p = origin ? { x: abs.x - origin.x, y: abs.y - origin.y } : abs
      const size = SIZE[kind]
      // если тянули от правой/левой точки — ставим узел краем к курсору
      let x = p.x - size.w / 2
      let y = p.y - size.h / 2
      if (from?.handle === 'r') x = p.x
      if (from?.handle === 'l') x = p.x - size.w
      if (from?.handle === 'b') y = p.y
      if (from?.handle === 't') y = p.y - size.h
      if (snapRef.current) {
        x = Math.round(x / GRID) * GRID
        y = Math.round(y / GRID) * GRID
      }

      const node = await rpc('nodes.create', { kind, x, y, parentId })
      if (parentId) {
        // нить от родителя рисуется сама; родитель раскрывается
        const next = new Set(expandedRef.current).add(parentId)
        expandedRef.current = next
        await refresh(next)
        setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === node.id })))
      } else {
        setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...toFlowNode(node), selected: true }])
      }
      if (from && !inside) {
        const edge = await rpc('edges.create', {
          source: from.id,
          sourceHandle: from.handle,
          target: node.id,
          targetHandle: OPPOSITE[from.handle] ?? null,
        })
        setEdges((es) => [...es, toFlowEdge(edge)])
      }
      if (kind === 'space') setEditing(node)
    },
    [rf, setNodes, setEdges, refresh],
  )

  const createInCenter = useCallback(
    (kind: AddKind) => {
      const r = wrapRef.current?.getBoundingClientRect()
      const cx = r ? r.left + r.width / 2 : window.innerWidth / 2
      const cy = r ? r.top + r.height / 2 : window.innerHeight / 2
      const jitter = () => (Math.random() - 0.5) * 80
      // если в центре экрана — большой паук, сажаем новый узел на кольцо паутины,
      // в самое свободное место, а не поверх центра
      const core = coreId ? rf.getInternalNode(coreId) : undefined
      if (core) {
        const c = {
          x: core.internals.positionAbsolute.x + (core.measured.width ?? 0) / 2,
          y: core.internals.positionAbsolute.y + (core.measured.height ?? 0) / 2,
        }
        const p = rf.screenToFlowPosition({ x: cx, y: cy })
        const ringR = webRing(0)
        if (Math.hypot(p.x - c.x, p.y - c.y) < ringR - 120) {
          const others = rf
            .getNodes()
            .filter((n) => n.id !== coreId && !n.parentId)
            .map((n) => {
              const i = rf.getInternalNode(n.id)
              return {
                x: n.position.x + (i?.measured.width ?? 0) / 2,
                y: n.position.y + (i?.measured.height ?? 0) / 2,
              }
            })
          // видимые на экране точки кольца — в приоритете
          const visible = (q: { x: number; y: number }) => {
            if (!r) return true
            const sp = rf.flowToScreenPosition(q)
            return sp.x > r.left + 90 && sp.x < r.right - 90 && sp.y > r.top + 110 && sp.y < r.bottom - 90
          }
          let best = { x: c.x, y: c.y - ringR }
          let bestD = -Infinity
          for (let k = 0; k < 36; k++) {
            const a = -Math.PI / 2 + (k * Math.PI * 2) / 36
            const q = { x: c.x + Math.cos(a) * ringR, y: c.y + Math.sin(a) * ringR }
            let d = others.length ? Math.min(...others.map((o) => Math.hypot(o.x - q.x, o.y - q.y))) : 1e4
            if (!visible(q)) d -= 1e5
            if (d > bestD + 1) {
              bestD = d
              best = q
            }
          }
          return void createAt(kind, rf.flowToScreenPosition(best))
        }
      }
      void createAt(kind, { x: cx + jitter(), y: cy + jitter() })
    },
    [createAt, coreId, rf],
  )

  useEffect(() => {
    const off = window.api.on('data-changed', () => void refreshRef.current(expandedRef.current))
    return () => {
      off()
      clearTimeout(retryTimer.current)
    }
  }, [])

  // ── Горячие клавиши: Ctrl+Shift+S — пространство, Ctrl+Shift+N — заметка ──
  const blocked = !!editing || !!menu
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.repeat) return
      if (blocked || isTyping(e.target)) return
      const kind: AddKind | null = e.code === 'KeyS' ? 'space' : e.code === 'KeyN' ? 'note' : null
      if (!kind) return
      e.preventDefault()
      createInCenter(kind)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [blocked, createInCenter])

  // ── Упорядочить: радиальная раскладка с анимацией ──
  const arrange = useCallback(() => {
    if (arranging) return
    // реальные размеры узлов — из внутреннего стора React Flow
    // раскладываются главные пауки; раскрытые дети едут вместе со своим родителем
    const current = rf
      .getNodes()
      .filter((n) => !n.parentId)
      .map((n) => ({ ...n, measured: rf.getInternalNode(n.id)?.measured ?? n.measured }))
    const top = new Set(current.map((n) => n.id))
    const targets = radialLayout(
      current,
      rf.getEdges().filter((e) => top.has(e.source) && top.has(e.target)),
      snapRef.current ? GRID : undefined,
    )
    const from = new Map(current.map((n) => [n.id, n.position]))
    const moved = [...targets].filter(([id, p]) => {
      const f = from.get(id)
      return f && (Math.abs(f.x - p.x) > 0.5 || Math.abs(f.y - p.y) > 0.5)
    })
    const fit = () => void rf.fitView({ duration: 600, padding: FIT_PADDING, maxZoom: 1 })
    if (!moved.length) return fit()

    setArranging(true)
    const t0 = performance.now()
    const D = 650
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / D)
      const e = easeInOut(k)
      setNodes((ns) =>
        ns.map((n) => {
          const to = targets.get(n.id)
          const f = from.get(n.id)
          if (!to || !f) return n
          return { ...n, position: { x: f.x + (to.x - f.x) * e, y: f.y + (to.y - f.y) * e } }
        }),
      )
      if (k < 1) return void requestAnimationFrame(step)
      setArranging(false)
      void rpc(
        'nodes.move',
        moved.map(([id, p]) => ({ id, x: p.x, y: p.y })),
      )
      setTimeout(fit, 40) // дождаться, пока новые позиции попадут в стор
    }
    requestAnimationFrame(step)
  }, [arranging, rf, setNodes])

  const toggleSnap = () =>
    setSnap((v) => {
      writeSnap(!v)
      return !v
    })

  // ── Связи ──
  const onConnect = useCallback(
    async (c: Connection) => {
      if (c.source === c.target) return
      const dup = rf
        .getEdges()
        .some(
          (e) =>
            (e.source === c.source && e.target === c.target) || (e.source === c.target && e.target === c.source),
        )
      if (dup) return
      const edge = await rpc('edges.create', {
        source: c.source,
        target: c.target,
        sourceHandle: c.sourceHandle,
        targetHandle: c.targetHandle,
      })
      setEdges((es) => [...es, toFlowEdge(edge)])
    },
    [rf, setEdges],
  )

  /** Отпустили линию на пустом месте → предложить создать узел, уже связанный. */
  const onConnectEnd: OnConnectEnd = useCallback((event, state) => {
    if (state.isValid || !state.fromNode) return
    const { clientX, clientY } = 'changedTouches' in event ? event.changedTouches[0] : event
    setMenu({ x: clientX, y: clientY, from: { id: state.fromNode.id, handle: state.fromHandle?.id ?? 'r' } })
  }, [])

  // ── Удаление ──
  const onBeforeDelete = useCallback(
    async ({ nodes: ns, edges: es }: { nodes: FlowNode[]; edges: Edge[] }) => {
      const removable = ns.filter((n) => n.type !== 'core')
      // дети удаляемого паука уходят вместе с ним — в вопросе называем только верхних
      const ids = new Set(removable.map((n) => n.id))
      const spaces = removable.filter((n) => n.type === 'space' && !(n.parentId && ids.has(n.parentId)))
      // паука с данными внутри (задачи, библиотека, файлы, дела) удалить нельзя
      const blocked = spaces.length ? await rpc('nodes.contents', spaces.map((s) => s.id)) : []
      if (blocked.length) {
        await confirm({
          title: blocked.length > 1 ? 'Эти пространства нельзя удалить' : 'Это пространство нельзя удалить',
          text: `${blocked.map((b) => `«${b.title}» — внутри ${contentsText(b)}`).join('; ')}. Сначала перенесите (например, «Копировать в…») или удалите содержимое — потом удалите пространство.`,
          okText: 'Понятно',
          info: true,
        })
        return false
      }
      if (spaces.length) {
        const names = spaces.map((s) => `«${s.data.node.title}»`).join(', ')
        const ok = await confirm({
          title: spaces.length > 1 ? 'Удалить пространства?' : 'Удалить пространство?',
          text: `${names} — внутри пусто, удалятся и пустые вложенные пауки. Это нельзя отменить.`,
          okText: 'Удалить',
          danger: true,
        })
        if (!ok) return false
      }
      return { nodes: removable, edges: es.filter((e) => !e.id.startsWith(TREE_EDGE)) }
    },
    [confirm],
  )

  // ── Окно просмотра ──
  const onMoveEnd = useCallback((_: unknown, vp: Viewport) => {
    clearTimeout(saveVpTimer.current)
    saveVpTimer.current = setTimeout(() => void rpc('map.saveViewport', vp, null), 400)
  }, [])

  // переход к узлу (например, из поиска)
  useEffect(() => {
    if (!focusNodeId) return
    const t = setTimeout(() => {
      void rf.fitView({ nodes: [{ id: focusNodeId }], maxZoom: 1.1, duration: 600, padding: 0.8 })
      setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === focusNodeId })))
    }, 80)
    return () => clearTimeout(t)
  }, [focusNodeId, rf, setNodes])

  const focusCore = () => {
    if (coreId) void rf.fitView({ nodes: [{ id: coreId }], maxZoom: 1, duration: 500, padding: 0.6 })
  }

  return (
    <MapActionsContext.Provider value={actions}>
      <div
        ref={wrapRef}
        className={`map-canvas h-full w-full ${connecting ? 'is-connecting' : ''} ${snap ? 'is-snap' : ''}`}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).classList.contains('react-flow__pane')) setMenu({ x: e.clientX, y: e.clientY })
        }}
      >
        <ReactFlow<FlowNode, Edge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          connectionLineComponent={SilkConnectionLine}
          onNodeMouseEnter={(_, n) => setHoveredNode(n.id)}
          onNodeMouseLeave={() => setHoveredNode(null)}
          snapToGrid={snap}
          snapGrid={[GRID, GRID]}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          onBeforeDelete={onBeforeDelete}
          onNodesDelete={(ns) => void rpc('nodes.remove', ns.map((n) => n.id))}
          onEdgesDelete={(es) => {
            const ids = es.map((e) => e.id).filter((id) => !id.startsWith(TREE_EDGE))
            if (ids.length) void rpc('edges.remove', ids)
          }}
          onNodeDragStop={(_, __, dragged) =>
            void rpc(
              'nodes.move',
              dragged.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y })),
            )
          }
          onPaneContextMenu={(e) => {
            e.preventDefault()
            setMenu({ x: e.clientX, y: e.clientY })
          }}
          onMoveEnd={onMoveEnd}
          connectionMode={ConnectionMode.Loose}
          defaultViewport={initial.viewport ?? undefined}
          fitView={!initial.viewport}
          fitViewOptions={{ maxZoom: 1, padding: FIT_PADDING }}
          minZoom={0.15}
          maxZoom={2.5}
          zoomOnDoubleClick={false}
          deleteKeyCode={['Delete', 'Backspace']}
          defaultEdgeOptions={{ type: 'flow' }}
          className="dark"
        >
          <SpiderWeb coreId={coreId} />
          {/* точки сетки — только когда включена привязка */}
          {snap && <Background variant={BackgroundVariant.Dots} gap={GRID} size={1.3} color="rgba(255,255,255,0.13)" />}

          <Panel position="top-left" className="!m-4 flex flex-col items-start gap-2.5">
            <div className="glass-bar m-bar flex max-w-[52vw] items-center gap-3 py-2 pl-2 pr-2">
              <button className="shrink-0" onClick={() => navigate({ screen: 'map' })} title="Моя паутина">
                <LogoIcon size={34} />
              </button>
              <div className="pr-2 leading-tight">
                <div className="text-[14px] font-semibold tracking-tight">Spider</div>
                <div className="text-[11px] text-white/40">Моя паутина</div>
              </div>
              <button
                className={`bar-btn icon ${dock ? 'is-on' : ''}`}
                onClick={toggleDock}
                title={dock ? 'Скрыть панель: задачи, цели, регулярные' : 'Показать панель: задачи, цели, регулярные'}
                aria-pressed={dock}
              >
                <PanelLeft size={16} />
              </button>
            </div>
            {dock && <HomeDock routineId={routineId} />}
          </Panel>

          <Panel position="top-right" className="!m-4">
            <div className="glass-bar m-bar flex items-center gap-1 p-1.5" style={{ animationDelay: '60ms' }}>
              <button className="bar-btn" onClick={() => createInCenter('space')}>
                <LayoutGrid size={16} /> Раздел
              </button>
              <button className="bar-btn" onClick={() => createInCenter('note')}>
                <StickyNote size={16} /> Заметка
              </button>
              <div className="bar-sep" />
              <button className="bar-btn" onClick={() => navigate({ screen: 'calendar' })}>
                <CalendarDays size={16} /> Календарь
              </button>
              <McpDocsButton />
              <RemindersButton />
              <SearchButton />
              <div className="bar-sep" />
              <button
                className={`bar-btn icon xl:w-auto xl:px-3 ${arranging ? 'is-on' : ''}`}
                onClick={arrange}
                title="Упорядочить — разложить по кольцам паутины вокруг центра"
              >
                <Orbit size={16} />
                <span className="hidden xl:inline">Упорядочить</span>
              </button>
              <button
                className={`bar-btn icon ${snap ? 'is-on' : ''}`}
                onClick={toggleSnap}
                title={snap ? 'Сетка: включена' : 'Сетка: выключена'}
                aria-pressed={snap}
              >
                <Grid3x3 size={16} />
              </button>
              <WebStyleButton />
              <button className="bar-btn icon" onClick={focusCore} title="К центру">
                <Crosshair size={16} />
              </button>
              <InfoButton />
            </div>
          </Panel>

          <Panel position="bottom-center" className="!mb-5">
            <div className="pointer-events-none select-none text-[11.5px] text-white/30">
              Двойной клик по пауку — открыть / закрыть · по паутине — добавить · Тяните нить от порта — связать · Delete — удалить
            </div>
          </Panel>

          <Controls showInteractive={false} position="bottom-left" className="!m-4" />
        </ReactFlow>
      </div>

      <AddMenu
        at={menu}
        linked={!!menu?.from}
        onClose={() => setMenu(null)}
        onPick={(kind) => {
          if (menu) void createAt(kind, menu, menu.from)
          setMenu(null)
        }}
      />
      <NodeEditor node={editing} onClose={() => setEditing(null)} onSave={(id, patch) => void updateNode(id, patch)} />
    </MapActionsContext.Provider>
  )
}
