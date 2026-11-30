/** ER-диаграмма схемы базы данных на @xyflow/react: карточки таблиц, связи между колонками, зум и перетаскивание. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  Handle,
  Position,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { KeyRound, LayoutGrid, Link2, Search, TriangleAlert } from 'lucide-react'
import type { Cardinality, SchemaModel, SchemaTable } from './parse'
import { layoutSchema } from './layout'
import { plural } from '../formats'

type TableData = { table: SchemaTable; w: number }
type TableNode = Node<TableData, 'table'>

const FORMAT_LABEL: Record<SchemaModel['format'], string> = {
  sql: 'SQL',
  dbml: 'DBML',
  prisma: 'Prisma',
  json: 'JSON',
}

function TableNodeView({ data }: NodeProps<TableNode>) {
  const t = data.table
  return (
    <div className="er-table" style={{ width: data.w }}>
      <div className="er-head" title={t.note || t.name}>
        <Handle type="target" position={Position.Left} id="hL" className="er-h" isConnectable={false} />
        <Handle type="source" position={Position.Left} id="hLs" className="er-h" isConnectable={false} />
        <span className="truncate">{t.name}</span>
        <span className="er-count">{t.columns.length}</span>
        <Handle type="target" position={Position.Right} id="hR" className="er-h" isConnectable={false} />
        <Handle type="source" position={Position.Right} id="hRs" className="er-h" isConnectable={false} />
      </div>
      <div className="er-cols">
        {t.columns.length === 0 && <div className="er-col er-empty">нет колонок</div>}
        {t.columns.map((c, i) => (
          <div
            key={i}
            className={`er-col ${c.pk ? 'is-pk' : ''} ${c.fk ? 'is-fk' : ''}`}
            title={[
              `${c.name}: ${c.type || '—'}`,
              c.pk && 'первичный ключ',
              c.fk && 'внешний ключ',
              c.unique && !c.pk && 'уникальное',
              c.notNull && !c.pk && 'NOT NULL',
              c.note,
            ]
              .filter(Boolean)
              .join('\n')}
          >
            <Handle type="target" position={Position.Left} id={`c${i}L`} className="er-h" isConnectable={false} />
            <Handle type="source" position={Position.Left} id={`c${i}Ls`} className="er-h" isConnectable={false} />
            <span className="er-icon">
              {c.pk ? <KeyRound size={11} /> : c.fk ? <Link2 size={11} /> : null}
            </span>
            <span className="er-name">
              {c.name}
              {c.unique && !c.pk && <sup>U</sup>}
            </span>
            <span className="er-type">{c.type}</span>
            <Handle type="target" position={Position.Right} id={`c${i}R`} className="er-h" isConnectable={false} />
            <Handle type="source" position={Position.Right} id={`c${i}Rs`} className="er-h" isConnectable={false} />
          </div>
        ))}
      </div>
    </div>
  )
}

const nodeTypes = { table: TableNodeView }

/** Маркеры концов связи: «один» — черта, «многие» — «воронья лапка». */
function Markers() {
  const common = {
    viewBox: '0 0 16 16',
    markerWidth: 16,
    markerHeight: 16,
    refX: 15,
    refY: 8,
    orient: 'auto-start-reverse',
    markerUnits: 'userSpaceOnUse' as const,
  }
  return (
    <svg className="er-markers" aria-hidden>
      <defs>
        {(['', '-hl'] as const).map((s) => (
          <g key={s}>
            <marker id={`er-one${s}`} {...common}>
              <path d="M 9 2 L 9 14 M 0 8 L 15 8" className={`er-mk${s}`} />
            </marker>
            <marker id={`er-many${s}`} {...common}>
              <path d="M 15 1 L 5 8 L 15 15 M 0 8 L 15 8 M 4 2 L 4 14" className={`er-mk${s}`} />
            </marker>
          </g>
        ))}
      </defs>
    </svg>
  )
}

const sideOf = (kind: Cardinality, end: 'from' | 'to'): 'one' | 'many' => {
  if (kind === 'many-to-many') return 'many'
  if (kind === 'one-to-one') return 'one'
  if (kind === 'many-to-one') return end === 'from' ? 'many' : 'one'
  return end === 'from' ? 'one' : 'many'
}

function Diagram({ model }: { model: SchemaModel }) {
  const rf = useReactFlow()
  const initial = useMemo<TableNode[]>(() => {
    const boxes = layoutSchema(model)
    return model.tables.map((t) => {
      const b = boxes.get(t.key)!
      return { id: t.key, type: 'table', position: { x: b.x, y: b.y }, data: { table: t, w: b.w } }
    })
  }, [model])
  const [nodes, setNodes, onNodesChange] = useNodesState<TableNode>(initial)
  const [hover, setHover] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  useEffect(() => setNodes(initial), [initial, setNodes])

  const active = hover ?? focus
  const pos = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])

  const neighbors = useMemo(() => {
    if (!active) return null
    const s = new Set([active])
    for (const r of model.relations) {
      if (r.from === active) s.add(r.to)
      if (r.to === active) s.add(r.from)
    }
    return s
  }, [active, model])

  const edges = useMemo<Edge[]>(() => {
    return model.relations.map((r, i) => {
      const parent = pos.get(r.to)
      const child = pos.get(r.from)
      const pw = parent?.data.w ?? 0
      const cw = child?.data.w ?? 0
      const pcx = (parent?.position.x ?? 0) + pw / 2
      const ccx = (child?.position.x ?? 0) + cw / 2
      const pIdx = parent ? parent.data.table.columns.findIndex((c) => c.name === r.toColumns[0]) : -1
      const cIdx = child ? child.data.table.columns.findIndex((c) => c.name === r.fromColumns[0]) : -1
      const pBase = pIdx >= 0 ? `c${pIdx}` : 'h'
      const cBase = cIdx >= 0 ? `c${cIdx}` : 'h'
      let sourceHandle: string
      let targetHandle: string
      if (r.from === r.to) {
        sourceHandle = `${pBase}Rs`
        targetHandle = `${cBase}R`
      } else if (pcx <= ccx) {
        sourceHandle = `${pBase}Rs`
        targetHandle = `${cBase}L`
      } else {
        sourceHandle = `${pBase}Ls`
        targetHandle = `${cBase}R`
      }
      const on = !!active && (r.from === active || r.to === active)
      const dim = !!active && !on
      const s = on ? '-hl' : ''
      return {
        id: `r${i}`,
        source: r.to,
        target: r.from,
        sourceHandle,
        targetHandle,
        type: 'smoothstep',
        pathOptions: { borderRadius: 10, offset: 22 },
        markerStart: `er-${sideOf(r.kind, 'to')}${s}`,
        markerEnd: `er-${sideOf(r.kind, 'from')}${s}`,
        className: `er-edge ${on ? 'is-hl' : ''} ${dim ? 'is-dim' : ''}`,
        zIndex: on ? 5 : 0,
        label: on ? `${r.fromColumns.join(', ') || r.from} → ${r.to}${r.toColumns.length ? `.${r.toColumns.join(', ')}` : ''}` : undefined,
        labelStyle: { fill: '#ede9fe', fontSize: 11 },
        labelBgStyle: { fill: '#221d33' },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 6,
      }
    })
  }, [model, pos, active])

  const shown = useMemo(
    () =>
      nodes.map((n) => ({
        ...n,
        className: neighbors ? (neighbors.has(n.id) ? (n.id === active ? 'er-node is-active' : 'er-node is-near') : 'er-node is-dim') : 'er-node',
      })),
    [nodes, neighbors, active],
  )

  const goTo = useCallback(
    (name: string) => {
      const q = name.trim().toLowerCase()
      if (!q) return setFocus(null)
      const t =
        model.tables.find((x) => x.name.toLowerCase() === q) ??
        model.tables.find((x) => x.name.toLowerCase().includes(q)) ??
        model.tables.find((x) => x.columns.some((c) => c.name.toLowerCase().includes(q)))
      if (!t) return
      setFocus(t.key)
      void rf.fitView({ nodes: [{ id: t.key }], duration: 450, maxZoom: 1.1, padding: 0.6 })
    },
    [model, rf],
  )

  const relayout = () => {
    setNodes(initial.map((n) => ({ ...n, position: { ...n.position } })))
    window.setTimeout(() => void rf.fitView({ duration: 400, padding: 0.12, maxZoom: 1 }), 30)
  }

  return (
    <>
      <div className="er-toolbar">
        <div className="er-search">
          <Search size={13} className="text-white/35" />
          <input
            className="selectable"
            list="er-tables"
            value={query}
            placeholder="Найти таблицу или колонку"
            onChange={(e) => {
              setQuery(e.target.value)
              if (model.tables.some((t) => t.name === e.target.value)) goTo(e.target.value)
              if (!e.target.value) setFocus(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') goTo(query)
              if (e.key === 'Escape' && query) {
                e.stopPropagation()
                setQuery('')
                setFocus(null)
              }
            }}
          />
          <datalist id="er-tables">
            {model.tables.map((t) => (
              <option key={t.key} value={t.name} />
            ))}
          </datalist>
        </div>
        <button className="fv-tool" onClick={relayout} title="Разложить заново">
          <LayoutGrid size={14} />
        </button>
      </div>
      <ReactFlow<TableNode, Edge>
        nodes={shown}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeMouseEnter={(_, n) => setHover(n.id)}
        onNodeMouseLeave={() => setHover(null)}
        onNodeClick={(_, n) => setFocus((f) => (f === n.id ? null : n.id))}
        onPaneClick={() => setFocus(null)}
        nodesConnectable={false}
        elementsSelectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
        minZoom={0.04}
        maxZoom={2.5}
        className="dark er-flow"
      >
        <Markers />
        <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="rgba(255,255,255,0.07)" />
        <Controls showInteractive={false} position="bottom-left" />
        {model.tables.length > 6 && (
          <MiniMap
            pannable
            zoomable
            position="top-right"
            nodeColor="#2a2540"
            nodeStrokeColor="#6d5bd0"
            maskColor="rgba(0,0,0,0.55)"
            className="er-minimap"
          />
        )}
      </ReactFlow>
    </>
  )
}

export function SchemaDiagram({ model }: { model: SchemaModel }) {
  return (
    <div className="er-wrap">
      <ReactFlowProvider>
        <Diagram model={model} />
      </ReactFlowProvider>
    </div>
  )
}

/** Подпись: «7 таблиц · 6 связей · SQL». */
export function schemaSummary(model: SchemaModel): string {
  return `${plural(model.tables.length, 'таблица', 'таблицы', 'таблиц')} · ${plural(model.relations.length, 'связь', 'связи', 'связей')} · ${FORMAT_LABEL[model.format]}`
}

export function SchemaWarnings({ model }: { model: SchemaModel }) {
  if (!model.warnings.length) return null
  return (
    <span className="fv-tool-note text-amber-300/80" title={model.warnings.join('\n')}>
      <TriangleAlert size={13} /> {model.warnings.length}
    </span>
  )
}
