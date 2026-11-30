import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, CalendarDays, KanbanSquare, Lock, LockOpen, Network, NotebookPen, Paperclip, Pencil, X } from 'lucide-react'
import { AttachmentsPanel } from '../attachments/Attachments'
import type { MapNode, NodePatch, NodeRole } from '@shared/api'
import { ModuleCalendar } from '../calendar/ModuleCalendar'
import { LibraryPanel } from '../library/LibraryPanel'
import { rpc } from '../lib/api'
import { NodeEditor } from '../map/NodeEditor'
import { MentionChip } from '../mentions/MentionText'
import { MentionTextarea } from '../mentions/MentionTextarea'
import { parseMentions } from '../mentions/mentions'
import { useNavigate } from '../nav'
import { DockedViewer, KindIcon } from '../viewers/FilePreview'
import { kindOf } from '../viewers/formats'
import { activateTab, closeTab, setDockHost, useFileTabs } from '../viewers/store'
import { Board } from './Board'
import { SpaceIcon } from '../ui/SpaceIcon'

type Tab = 'board' | 'notes' | 'files' | 'library' | 'calendar'

/** Какие вкладки у паука каждого типа (первая — открывается по умолчанию). */
const TABS: Record<NodeRole, Tab[]> = {
  module: ['library', 'board', 'calendar'],
  database: ['library'],
  section: ['board', 'notes', 'files'],
  project: ['board', 'notes', 'files'],
}

const TAB_LABEL: Record<Tab, { label: string; icon: typeof BookOpen }> = {
  library: { label: 'Библиотека', icon: BookOpen },
  board: { label: 'Задачи', icon: KanbanSquare },
  calendar: { label: 'Календарь', icon: CalendarDays },
  notes: { label: 'Заметки', icon: NotebookPen },
  files: { label: 'Файлы', icon: Paperclip },
}

/** Паук изнутри. Модуль: библиотека, задачи, календарь. База данных: библиотека. Раздел/проект: доска, заметки, файлы. */
export function SpaceScreen({ nodeId, taskId }: { nodeId: string; taskId?: string }) {
  const navigate = useNavigate()
  const [node, setNode] = useState<MapNode | null>(null)
  const [tab, setTab] = useState<Tab | null>(taskId ? 'board' : null)
  const [editing, setEditing] = useState(false)
  // открытые файлы — вкладками в этом же окне
  const fileTabs = useFileTabs(nodeId)
  const activeFile = fileTabs.files.find((f) => f.attachmentId === fileTabs.active) ?? null

  useEffect(() => {
    void rpc('nodes.get', nodeId).then(setNode)
  }, [nodeId])

  useEffect(() => {
    setDockHost(nodeId)
    return () => setDockHost(null)
  }, [nodeId])

  const update = async (patch: NodePatch) => setNode(await rpc('nodes.update', nodeId, patch))

  if (!node) return null
  const tabs = TABS[node.role] ?? TABS.section
  const current: Tab = tab && tabs.includes(tab) ? tab : tabs[0]
  const isDb = node.role === 'database'
  // назад — на карту, к этому пауку (его предки раскроются)
  const onBack = () => navigate({ screen: 'map', focusNodeId: node.id })

  return (
    <div className="flex h-full flex-col" style={{ '--c': node.color } as React.CSSProperties}>
      <div className="space-header-glow" />
      <header className="relative z-10 flex items-center gap-4 px-6 pb-3 pt-5">
        <button className="btn" onClick={onBack}>
          <ArrowLeft size={16} /> Паутина
        </button>
        <div className="space-icon !h-11 !w-11 overflow-hidden !text-[22px]">
          {node.image ? <img src={node.image} alt="" className="h-full w-full object-cover" /> : <SpaceIcon icon={node.icon} size={22} />}
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight">{node.title || 'Без названия'}</h1>
          {node.body && <p className="truncate text-[13px] text-white/45">{node.body}</p>}
        </div>
        <button className="icon-btn" onClick={() => setEditing(true)} title="Изменить">
          <Pencil size={15} />
        </button>

        <div className="ml-auto flex items-center gap-2">
          {isDb && (
            <button
              className={`btn h-9 ${node.agentHidden ? '!border-amber-400/40 !bg-amber-400/10 !text-amber-200' : ''}`}
              onClick={() => void update({ agentHidden: !node.agentHidden })}
              title={node.agentHidden ? 'Агенты не видят эту базу. Нажмите, чтобы открыть им доступ' : 'Агенты видят эту базу (кроме секретов). Нажмите, чтобы закрыть'}
            >
              {node.agentHidden ? <Lock size={15} /> : <LockOpen size={15} />}
              {node.agentHidden ? 'Приватная' : 'Открыта агентам'}
            </button>
          )}
          {(node.role === 'section' || node.role === 'project') && (
            <button className="btn h-9" onClick={() => navigate({ screen: 'map', expandId: node.id })} title="Показать на карте вместе с пауками внутри">
              <Network size={15} /> На карте
            </button>
          )}
          {tabs.length > 1 || activeFile ? (
            <div className="flex rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1">
              {tabs.map((t) => {
                const { label, icon: Icon } = TAB_LABEL[t]
                return (
                  <TabButton
                    key={t}
                    active={!activeFile && current === t}
                    onClick={() => {
                      activateTab(nodeId, null)
                      setTab(t)
                    }}
                  >
                    <Icon size={15} /> {label}
                  </TabButton>
                )
              })}
            </div>
          ) : null}
        </div>
      </header>

      {fileTabs.files.length > 0 && (
        <div className="file-tabs relative z-10" role="tablist">
          {fileTabs.files.map((f) => {
            const on = f.attachmentId === fileTabs.active
            return (
              <div
                key={f.attachmentId}
                role="tab"
                aria-selected={on}
                className={`file-tab m-pop ${on ? 'is-active' : ''}`}
                title={f.name}
                onClick={() => activateTab(nodeId, f.attachmentId)}
                onAuxClick={(e) => e.button === 1 && closeTab(nodeId, f.attachmentId)}
              >
                <KindIcon kind={kindOf(f.name, f.mime)} size={14} className="shrink-0 opacity-70" />
                <span className="min-w-0 truncate">{f.name}</span>
                <button
                  className="file-tab-x"
                  title="Закрыть вкладку"
                  onClick={(e) => {
                    e.stopPropagation()
                    closeTab(nodeId, f.attachmentId)
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {activeFile && (
        <main key={activeFile.attachmentId} className="m-tab relative z-10 min-h-0 flex-1">
          <DockedViewer file={activeFile} onClose={() => closeTab(nodeId, activeFile.attachmentId)} />
        </main>
      )}
      {/* раздел не размонтируется, пока открыт файл — прокрутка и правки на месте */}
      <main className={`relative z-10 min-h-0 flex-1 ${activeFile ? 'hidden' : ''}`}>
        {/* смена вкладки — содержимое плавно поднимается */}
        <div key={current} className="m-tab h-full">
        {current === 'board' ? (
          <Board nodeId={nodeId} initialTaskId={taskId} />
        ) : current === 'notes' ? (
          <Notes node={node} onSave={(body) => void update({ body })} />
        ) : current === 'library' ? (
          <LibraryPanel nodeId={nodeId} database={isDb} />
        ) : current === 'calendar' ? (
          <ModuleCalendar nodeId={nodeId} />
        ) : (
          <div className="h-full overflow-y-auto px-6 pb-8 pt-2">
            <AttachmentsPanel owner={{ nodeId }} variant="full" />
          </div>
        )}
        </div>
      </main>

      <NodeEditor node={editing ? node : null} onClose={() => setEditing(false)} onSave={(_, p) => void update(p)} />
    </div>
  )
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[13px] font-medium transition ${
        active ? 'bg-white text-black' : 'text-white/55 hover:text-white'
      }`}
    >
      {children}
    </button>
  )
}

/** Заметки пространства — сохраняются автоматически. */
function Notes({ node, onSave }: { node: MapNode; onSave: (body: string) => void }) {
  const navigate = useNavigate()
  const [text, setText] = useState(node.body)
  const mentions = parseMentions(text).flatMap((s) => (s.type === 'mention' ? [s] : []))
  const [saved, setSaved] = useState(true)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const change = (v: string) => {
    setText(v)
    setSaved(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      onSave(v)
      setSaved(true)
    }, 600)
  }

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col px-6 pb-6 pt-2">
      <div className="mb-2 flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-[11.5px] text-white/35">
          {mentions.length > 0 && <span>Упоминания:</span>}
          {mentions.map((m, i) => (
            <MentionChip
              key={i}
              title={m.title}
              kind={m.target.kind}
              onClick={() =>
                navigate(
                  m.target.kind === 'task'
                    ? { screen: 'space', nodeId: m.target.nodeId, taskId: m.target.taskId }
                    : { screen: 'space', nodeId: m.target.nodeId },
                )
              }
            />
          ))}
        </div>
        <div className="shrink-0 text-[11px] text-white/30">{saved ? 'Сохранено' : 'Сохраняю…'}</div>
      </div>
      <MentionTextarea
        autoFocus
        value={text}
        onChange={change}
        placeholder="Пишите здесь всё, что касается этого пространства… Наберите @, чтобы упомянуть пространство или задачу"
        className="selectable min-h-0 flex-1 resize-none rounded-3xl border border-white/[0.07] bg-white/[0.025] p-6 text-[15px] leading-relaxed text-white/90 outline-none placeholder:text-white/25 focus:border-white/15"
      />
    </div>
  )
}
