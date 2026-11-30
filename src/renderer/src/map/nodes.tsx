import { createContext, memo, useContext, useEffect, useRef, useState } from 'react'
import { Handle, NodeToolbar, Position, type Node, type NodeProps } from '@xyflow/react'
import { ArrowUpRight, ChevronsDownUp, ChevronsUpDown, ImagePlus, Lock, MousePointerClick, Pencil, Plus, Trash2 } from 'lucide-react'
import type { MapNode, NodePatch, SpaceStats } from '@shared/api'
import { plural } from '../lib/format'
import { SpiderLegs } from './spider'
import { SpaceIcon } from '../ui/SpaceIcon'

// ── Типы и контекст ────────────────────────────────────────

export type FlowNodeData = { node: MapNode }
export type FlowNode = Node<FlowNodeData, MapNode['kind']>

export interface MapActions {
  /** Двойной клик / «Открыть»: раздел и проект — раскрыть/закрыть на карте, остальные — страница. */
  open: (id: string) => void
  /** Раскрыть / закрыть паука на карте. */
  toggle: (id: string) => void
  /** Страница паука (задачи, заметки, файлы / библиотека). */
  page: (id: string) => void
  /** Новый паук внутри раздела/проекта. */
  addChild: (id: string) => void
  /** Сколько пауков внутри (прямых детей). */
  childCount: Record<string, number>
  expanded: ReadonlySet<string>
  edit: (id: string) => void
  remove: (id: string) => void
  update: (id: string, patch: NodePatch) => void
  stats: Record<string, SpaceStats>
  /** На карте нет ничего, кроме центральной карточки — показать подсказку. */
  alone: boolean
}

export const MapActionsContext = createContext<MapActions>(null!)
const useActions = () => useContext(MapActionsContext)

/**
 * Цвет узла + откуда он вылетает при появлении: у ребёнка — из центра родителя
 * (x, y ребёнка — от левого верхнего угла родителя; родитель — паук SPACE_BODY).
 */
const cssVars = (node: MapNode, w: number, h: number) => {
  const v: Record<string, string> = { '--c': node.color }
  if (node.parentId) {
    v['--fx'] = `${Math.round(SPACE_BODY / 2 - (node.x + w / 2))}px`
    v['--fy'] = `${Math.round(SPACE_BODY / 2 - (node.y + h / 2))}px`
  }
  return v as React.CSSProperties
}

// ── Общие части ───────────────────────────────────────────

/** Четыре порта. ConnectionMode.Loose — любой можно соединить с любым. */
function Handles() {
  return (
    <>
      <Handle id="t" type="source" position={Position.Top} className="port" />
      <Handle id="r" type="source" position={Position.Right} className="port" />
      <Handle id="b" type="source" position={Position.Bottom} className="port" />
      <Handle id="l" type="source" position={Position.Left} className="port" />
    </>
  )
}

/** Раздел и проект раскрываются на карте; модуль и база данных открывают свою страницу. */
const expandable = (n: MapNode) => n.kind === 'space' && (n.role === 'section' || n.role === 'project')

function Toolbar({ node, selected, offset = 12 }: { node: MapNode; selected: boolean; offset?: number }) {
  const a = useActions()
  const kids = a.childCount[node.id] ?? 0
  const tree = expandable(node)
  const open = a.expanded.has(node.id)
  return (
    <NodeToolbar isVisible={selected} position={Position.Top} offset={offset}>
      <div className="node-toolbar">
        {tree && kids > 0 && (
          <button onClick={() => a.toggle(node.id)} title={open ? 'Свернуть пауков внутри' : 'Показать пауков внутри'}>
            {open ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
            {open ? 'Закрыть' : `Открыть · ${kids}`}
          </button>
        )}
        {tree && (
          <button onClick={() => a.addChild(node.id)} title="Добавить паука внутрь">
            <Plus size={15} /> {node.role === 'project' ? 'Модуль' : 'Паук'}
          </button>
        )}
        {node.kind === 'space' && (
          <button onClick={() => a.page(node.id)} title={tree ? 'Задачи, заметки, файлы' : 'Открыть страницу'}>
            <ArrowUpRight size={15} /> {tree ? 'Страница' : 'Открыть'}
          </button>
        )}
        <button onClick={() => a.edit(node.id)}>
          <Pencil size={14} /> Изменить
        </button>
        {node.kind !== 'core' && (
          <button className="danger" onClick={() => a.remove(node.id)} title="Удалить">
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </NodeToolbar>
  )
}

// ── Большой паук — это вы ─────────────────────────────────

/** Размеры тел (корневой блок узла = тело, ноги и подпись — снаружи). */
export const CORE_BODY = 190
export const SPACE_BODY = 76

export const CoreNode = memo(function CoreNode({ data, selected }: NodeProps<FlowNode>) {
  const { node } = data
  const a = useActions()
  return (
    <div className={`core-spider ${selected ? 'is-selected' : ''}`}>
      <Toolbar node={node} selected={!!selected} offset={20} />
      <div className="core-aura" aria-hidden />
      <SpiderLegs body={CORE_BODY / 2} unit={90} width={3.6} className="is-core" />
      <div className="core-body">
        {node.image ? (
          <img src={node.image} alt="" draggable={false} className="block h-full w-full object-cover" />
        ) : (
          <button
            className="nodrag flex h-full w-full flex-col items-center justify-center gap-1.5 text-white/40 transition hover:bg-white/[0.04] hover:text-white/75"
            onClick={() => a.edit(node.id)}
          >
            <ImagePlus size={28} strokeWidth={1.5} />
            <span className="text-[12.5px]">Добавить фото</span>
          </button>
        )}
      </div>
      <Handles />

      <div className="spider-caption core-caption">
        <div className="text-[19px] font-semibold leading-tight tracking-tight">{node.title || 'Без названия'}</div>
        {node.body && (
          <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-[13px] leading-relaxed text-white/55">{node.body}</p>
        )}
        {a.alone && (
          <div className="core-hint" aria-hidden>
            <MousePointerClick size={15} className="shrink-0 text-white/45" />
            <span>
              Нажмите <b>+ Пространство</b> или дважды кликните по паутине
            </span>
          </div>
        )}
      </div>
    </div>
  )
})

const ROLE_LABEL: Record<MapNode['role'], string> = {
  section: 'раздел',
  project: 'проект',
  module: 'модуль',
  database: 'база данных',
}

// ── Пространство — паук поменьше ──────────────────────────

export const SpaceNode = memo(function SpaceNode({ data, selected }: NodeProps<FlowNode>) {
  const { node } = data
  const a = useActions()
  const s = a.stats[node.id] ?? { total: 0, done: 0 }
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0
  // пауки внутри раздела/проекта — значок «раскрыть / закрыть»
  const kids = expandable(node) ? (a.childCount[node.id] ?? 0) : 0
  const open = a.expanded.has(node.id)
  return (
    <div
      className={`space-spider ${selected ? 'is-selected' : ''}`}
      style={cssVars(node, SPACE_BODY, SPACE_BODY)}
      onDoubleClick={() => a.open(node.id)}
    >
      <Toolbar node={node} selected={!!selected} offset={18} />
      <SpiderLegs body={SPACE_BODY / 2 - 3} unit={54} width={2.5} className="is-space" />
      <svg className="space-ring" viewBox="0 0 76 76" aria-hidden>
        <circle cx="38" cy="38" r="35" className="space-ring-track" />
        {pct > 0 && (
          <circle cx="38" cy="38" r="35" pathLength={100} strokeDasharray={`${pct} 100`} className="space-ring-bar" />
        )}
      </svg>
      <div className="space-body">
        {node.image ? (
          <img src={node.image} alt="" draggable={false} className="h-full w-full rounded-full object-cover" />
        ) : (
          <SpaceIcon icon={node.icon} size={30} />
        )}
      </div>
      <Handles />
      {kids > 0 && (
        <button
          className={`spider-kids nodrag ${open ? 'is-open' : ''}`}
          onClick={(e) => {
            e.stopPropagation()
            a.toggle(node.id)
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          title={open ? 'Закрыть — спрятать пауков внутри' : `Открыть — показать пауков внутри (${kids})`}
        >
          {open ? '−' : kids}
        </button>
      )}

      <div className="spider-caption space-caption">
        <div className="line-clamp-2 text-[13.5px] font-semibold leading-snug tracking-tight">
          {node.agentHidden && (
            <Lock size={11} className="-mt-0.5 mr-1 inline text-amber-300/90" aria-label="Скрыто от агентов" />
          )}
          {node.title || 'Без названия'}
        </div>
        <div className="mt-0.5 text-[11px] tabular-nums text-white/40">
          {s.total ? (
            <>
              {s.total} {plural(s.total, ['задача', 'задачи', 'задач'])} · {pct}%
            </>
          ) : node.role === 'module' ? (
            'пусто'
          ) : (
            ROLE_LABEL[node.role]
          )}
        </div>
      </div>
    </div>
  )
})

// ── Заметка — кокон, подвешенный на нити ───────────────────────────────────────────────

export const NoteNode = memo(function NoteNode({ data, selected }: NodeProps<FlowNode>) {
  const { node } = data
  const a = useActions()
  const [text, setText] = useState(node.body)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => setText(node.body), [node.body])

  // авто-высота
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [text])

  const save = () => {
    if (text !== node.body) a.update(node.id, { body: text })
  }

  return (
    <div className={`note-node ${selected ? 'is-selected' : ''}`} style={cssVars(node, 220, 90)}>
      <Toolbar node={node} selected={!!selected} offset={40} />
      <Handles />
      <div className="note-thread" aria-hidden />
      <div className="note-label">
        <i /> Заметка
        {node.agentHidden && <Lock size={10} className="ml-1 text-amber-300/90" aria-label="Скрыто от агентов" />}
      </div>
      <textarea
        ref={ref}
        value={text}
        placeholder="Заметка…"
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        className="nodrag nowheel block w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-white/85 outline-none placeholder:text-white/25"
        rows={2}
      />
    </div>
  )
})

export const nodeTypes = { core: CoreNode, space: SpaceNode, note: NoteNode }
