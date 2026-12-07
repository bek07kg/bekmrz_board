import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CheckCircle2, MoreHorizontal, Plus } from 'lucide-react'
import type { Column, ColumnPatch, Task } from '@shared/api'
import { rpc } from '../lib/api'
import { useConfirm } from '../ui/Modal'
import { ColorPicker } from '../ui/pickers'
import { EMPTY_FILTER, FilterBar, isFilterActive, matchTask, type BoardFilter } from './FilterBar'
import { TaskCard } from './TaskCard'
import { CopyButtons } from '../copy/CopyDialog'
import { TaskModal } from './TaskModal'
import { collectTags } from './taskMeta'
import './space.css'

type Order = Record<string, string[]>

function buildOrder(columns: Column[], tasks: Task[]): Order {
  const order: Order = Object.fromEntries(columns.map((c) => [c.id, []]))
  for (const t of [...tasks].sort((a, b) => a.position - b.position)) order[t.columnId]?.push(t.id)
  return order
}

export function Board({ nodeId, initialTaskId }: { nodeId: string; initialTaskId?: string }) {
  const confirm = useConfirm()
  const [columns, setColumns] = useState<Column[]>([])
  const [tasks, setTasks] = useState<Record<string, Task>>({})
  const [order, setOrder] = useState<Order>({})
  const [activeId, setActiveId] = useState<string | null>(null)
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const [filter, setFilter] = useState<BoardFilter>(EMPTY_FILTER)
  const searchRef = useRef<HTMLInputElement>(null)
  const orderRef = useRef(order)
  orderRef.current = order

  // Ctrl+F — к поиску по доске (если не открыта модалка)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyF') {
        if (document.querySelector('.modal-panel')) return
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    void rpc('board.load', nodeId).then(({ columns, tasks }) => {
      setColumns(columns)
      setTasks(Object.fromEntries(tasks.map((t) => [t.id, t])))
      setOrder(buildOrder(columns, tasks))
      if (initialTaskId && tasks.some((t) => t.id === initialTaskId)) setOpenTaskId(initialTaskId)
    })
  }, [nodeId, initialTaskId])

  // ── Изменения снаружи (агент через MCP): тихо перечитать доску, не сбивая перетаскивание и открытую карточку ──
  const activeRef = useRef(activeId)
  activeRef.current = activeId
  const openRef = useRef(openTaskId)
  openRef.current = openTaskId
  /** Есть неприменённые внешние изменения (пришли во время перетаскивания / при открытой карточке). */
  const stale = useRef(false)
  const refreshId = useRef(0)
  /**
   * Открытая карточка держит черновики названия/описания/тегов и при закрытии сохраняет те, что отличаются
   * от задачи. Если задачу поменяли снаружи, пока карточка открыта, показываем ей прежние значения этих полей —
   * иначе при закрытии она сочла бы их правкой пользователя и затёрла чужие изменения. После закрытия — перечитываем.
   */
  const held = useRef<Pick<Task, 'id' | 'title' | 'description' | 'tags'> | null>(null)
  const withHeld = (t: Task): Task =>
    held.current?.id === t.id
      ? { ...t, title: held.current.title, description: held.current.description, tags: held.current.tags }
      : t

  const refresh = useCallback(async () => {
    const id = ++refreshId.current
    const { columns, tasks: list } = await rpc('board.load', nodeId)
    if (id !== refreshId.current) return
    if (activeRef.current) {
      stale.current = true // идёт перетаскивание — перечитаем после него
      return
    }
    stale.current = false
    const open = openRef.current
    setColumns(columns)
    setTasks((prev) => {
      const next: Record<string, Task> = Object.fromEntries(list.map((t) => [t.id, t]))
      const was = open ? prev[open] : undefined
      const now = open ? next[open] : undefined
      if (open && was && now) {
        const differs =
          now.title !== was.title || now.description !== was.description || now.tags.join() !== was.tags.join()
        if (differs && held.current?.id !== open) {
          held.current = { id: open, title: was.title, description: was.description, tags: was.tags }
        }
        if (held.current?.id === open) stale.current = true
        next[open] = withHeld(now)
      }
      return next
    })
    setOrder(buildOrder(columns, list))
    if (open && !list.some((t) => t.id === open)) setOpenTaskId(null) // задачу удалили снаружи
  }, [nodeId])

  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => window.api.on('data-changed', () => void refreshRef.current()), [])

  // перетаскивание закончилось / карточку закрыли — применить отложенное
  useEffect(() => {
    if (held.current && held.current.id !== openTaskId) held.current = null
    if (!activeId && !openTaskId && stale.current) void refresh()
  }, [activeId, openTaskId, refresh])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  const findColumn = (id: string): string | undefined =>
    id in orderRef.current ? id : Object.keys(orderRef.current).find((c) => orderRef.current[c].includes(id))

  // ── Перемещение задач ──
  const persistMove = useCallback((taskId: string, columnId: string, ids: string[]) => {
    setTasks((ts) => ({ ...ts, [taskId]: { ...ts[taskId], columnId } }))
    void rpc('tasks.move', taskId, columnId, ids)
  }, [])

  /** Переместить задачу в конец колонки (из карточки задачи / авто-готово). */
  const moveToColumn = useCallback(
    (taskId: string, columnId: string) => {
      const from = findColumn(taskId)
      if (!from || from === columnId) return
      const next = {
        ...orderRef.current,
        [from]: orderRef.current[from].filter((x) => x !== taskId),
        [columnId]: [...orderRef.current[columnId], taskId],
      }
      setOrder(next)
      persistMove(taskId, columnId, next[columnId])
    },
    [persistMove],
  )

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id))

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return
    const a = String(active.id)
    const o = String(over.id)
    const from = findColumn(a)
    const to = findColumn(o)
    if (!from || !to || from === to) return
    setOrder((prev) => {
      const target = [...prev[to]]
      const overIndex = target.indexOf(o)
      const below =
        active.rect.current.translated && active.rect.current.translated.top > over.rect.top + over.rect.height / 2
      const index = overIndex >= 0 ? overIndex + (below ? 1 : 0) : target.length
      target.splice(index, 0, a)
      return { ...prev, [from]: prev[from].filter((x) => x !== a), [to]: target }
    })
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null)
    const a = String(active.id)
    const col = findColumn(a)
    if (!col) return
    let ids = orderRef.current[col]
    if (over) {
      const o = String(over.id)
      const oldI = ids.indexOf(a)
      const newI = ids.indexOf(o)
      if (newI >= 0 && oldI !== newI) {
        ids = arrayMove(ids, oldI, newI)
        setOrder((prev) => ({ ...prev, [col]: ids }))
      }
    }
    persistMove(a, col, ids)
  }

  // ── Задачи ──
  const addTask = async (columnId: string, title: string) => {
    const t = await rpc('tasks.create', { nodeId, columnId, title })
    setTasks((ts) => ({ ...ts, [t.id]: t }))
    setOrder((o) => ({ ...o, [columnId]: [...o[columnId], t.id] }))
  }

  const removeTask = (id: string) => {
    const col = findColumn(id)
    setTasks(({ [id]: _, ...rest }) => rest)
    if (col) setOrder((o) => ({ ...o, [col]: o[col].filter((x) => x !== id) }))
    setOpenTaskId(null)
    void rpc('tasks.remove', id)
  }

  // ── Колонки ──
  const addColumn = async () => {
    const c = await rpc('columns.create', nodeId, 'Новая колонка')
    setColumns((cs) => [...cs, c])
    setOrder((o) => ({ ...o, [c.id]: [] }))
  }

  const updateColumn = async (id: string, patch: ColumnPatch) => {
    const c = await rpc('columns.update', id, patch)
    setColumns((cs) => cs.map((x) => (x.id === id ? c : x)))
  }

  const removeColumn = async (col: Column) => {
    const count = order[col.id]?.length ?? 0
    const ok = await confirm({
      title: `Удалить колонку «${col.title}»?`,
      text: count ? `Вместе с ней удалятся ${count} задач(и). Это нельзя отменить.` : undefined,
      okText: 'Удалить',
      danger: true,
    })
    if (!ok) return
    setColumns((cs) => cs.filter((x) => x.id !== col.id))
    setOrder(({ [col.id]: _, ...rest }) => rest)
    void rpc('columns.remove', col.id)
  }

  const moveColumn = (id: string, dir: -1 | 1) => {
    const i = columns.findIndex((c) => c.id === id)
    const j = i + dir
    if (j < 0 || j >= columns.length) return
    const next = arrayMove(columns, i, j)
    setColumns(next)
    void rpc('columns.reorder', nodeId, next.map((c) => c.id))
  }

  const activeTask = activeId ? tasks[activeId] : null
  const openTask = openTaskId ? tasks[openTaskId] : null
  const doneColumn = columns.find((c) => c.isDone)

  // ── Фильтры ──
  const filtering = isFilterActive(filter)
  const allTags = useMemo(() => collectTags(Object.values(tasks)), [tasks])
  const doneIds = useMemo(() => new Set(columns.filter((c) => c.isDone).map((c) => c.id)), [columns])
  const visible = useMemo<Order>(() => {
    if (!filtering) return order
    return Object.fromEntries(
      Object.entries(order).map(([cid, ids]) => [
        cid,
        ids.filter((id) => tasks[id] && matchTask(tasks[id], filter, doneIds.has(cid))),
      ]),
    )
  }, [filtering, order, tasks, filter, doneIds])

  const counts = useMemo(() => {
    let total = 0
    let done = 0
    let shown = 0
    for (const col of columns) {
      const n = order[col.id]?.length ?? 0
      total += n
      if (col.isDone) done += n
      shown += visible[col.id]?.length ?? 0
    }
    return { total, done, shown }
  }, [columns, order, visible])

  return (
    <div className="flex h-full flex-col">
      <FilterBar
        ref={searchRef}
        filter={filter}
        onChange={setFilter}
        boardTags={allTags}
        total={counts.total}
        done={counts.done}
        shown={counts.shown}
        actions={<CopyButtons kind="tasks" nodeId={nodeId} onChanged={() => void refresh()} />}
      />
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div className="m-stagger flex min-h-0 flex-1 gap-4 overflow-x-auto px-6 pb-6 pt-2">
          {columns.map((col, i) => (
            <BoardColumn
              key={col.id}
              column={col}
              taskIds={visible[col.id] ?? []}
              totalCount={order[col.id]?.length ?? 0}
              filtering={filtering}
              hideDone={filter.hideDone}
              tasks={tasks}
              isFirst={i === 0}
              isLast={i === columns.length - 1}
              onOpenTask={setOpenTaskId}
              onAddTask={(title) => void addTask(col.id, title)}
              onUpdate={(p) => void updateColumn(col.id, p)}
              onRemove={() => void removeColumn(col)}
              onMove={(d) => moveColumn(col.id, d)}
            />
          ))}
          <button
            onClick={() => void addColumn()}
            className="flex h-12 w-72 shrink-0 items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 text-sm text-white/40 transition hover:border-white/25 hover:text-white/70"
          >
            <Plus size={16} /> Колонка
          </button>
        </div>

        <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(.2,.9,.3,1)' }}>
          {activeTask && (
            <TaskCard task={activeTask} done={!!columns.find((c) => c.id === activeTask.columnId)?.isDone} dragging />
          )}
        </DragOverlay>
      </DndContext>

      <TaskModal
        task={openTask}
        columns={columns}
        allTags={allTags}
        onClose={() => setOpenTaskId(null)}
        onChange={(t) => setTasks((ts) => ({ ...ts, [t.id]: withHeld(t) }))}
        onMove={(columnId) => openTask && moveToColumn(openTask.id, columnId)}
        onAllStepsDone={() => openTask && doneColumn && moveToColumn(openTask.id, doneColumn.id)}
        onDelete={() => openTask && removeTask(openTask.id)}
      />
    </div>
  )
}

// ── Колонка ──────────────────────────────────────────────

function BoardColumn({
  column,
  taskIds,
  totalCount,
  filtering,
  hideDone,
  tasks,
  isFirst,
  isLast,
  onOpenTask,
  onAddTask,
  onUpdate,
  onRemove,
  onMove,
}: {
  column: Column
  /** Видимые (после фильтра) задачи по порядку */
  taskIds: string[]
  totalCount: number
  /** Фильтр включён — перетаскивание отключено */
  filtering: boolean
  hideDone: boolean
  tasks: Record<string, Task>
  isFirst: boolean
  isLast: boolean
  onOpenTask: (id: string) => void
  onAddTask: (title: string) => void
  onUpdate: (p: ColumnPatch) => void
  onRemove: () => void
  onMove: (dir: -1 | 1) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id, disabled: filtering })
  const [renaming, setRenaming] = useState(false)
  const [menu, setMenu] = useState(false)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')

  const submit = () => {
    const t = draft.trim()
    if (t) onAddTask(t)
    setDraft('')
  }

  return (
    <section
      className={`board-column ${isOver ? 'is-over' : ''}`}
      style={{ '--col': column.color } as React.CSSProperties}
    >
      <header className="relative flex items-center gap-2 px-3 pb-2 pt-3">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: column.color, boxShadow: `0 0 10px ${column.color}` }} />
        {renaming ? (
          <input
            autoFocus
            defaultValue={column.title}
            className="input !h-7 !rounded-lg !px-2 !text-[13px]"
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v && v !== column.title) onUpdate({ title: v })
              setRenaming(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setRenaming(false)
            }}
          />
        ) : (
          <h3
            className="min-w-0 flex-1 truncate text-[13.5px] font-semibold"
            onDoubleClick={() => setRenaming(true)}
            title="Двойной клик — переименовать"
          >
            {column.title}
          </h3>
        )}
        {column.isDone && <CheckCircle2 size={14} className="shrink-0 text-emerald-400/80" />}
        <span
          className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[11px] tabular-nums text-white/45"
          title={filtering ? `Показано ${taskIds.length} из ${totalCount}` : undefined}
        >
          {filtering && taskIds.length !== totalCount ? (
            <>
              <span className="text-white/80">{taskIds.length}</span>/{totalCount}
            </>
          ) : (
            totalCount
          )}
        </span>
        <button className="icon-btn !h-7 !w-7" onClick={() => setMenu((m) => !m)}>
          <MoreHorizontal size={16} />
        </button>

        {menu && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setMenu(false)} />
            <div className="popover absolute right-2 top-11 z-30 w-60 p-2">
              <button className="menu-item" onClick={() => { setRenaming(true); setMenu(false) }}>
                Переименовать
              </button>
              <div className="flex gap-1">
                <button className="menu-item flex-1" disabled={isFirst} onClick={() => onMove(-1)}>
                  ← Левее
                </button>
                <button className="menu-item flex-1" disabled={isLast} onClick={() => onMove(1)}>
                  Правее →
                </button>
              </div>
              <label className="menu-item flex cursor-pointer items-center justify-between">
                Колонка «готово»
                <input
                  type="checkbox"
                  className="accent-emerald-400"
                  checked={column.isDone}
                  onChange={(e) => onUpdate({ isDone: e.target.checked })}
                />
              </label>
              <div className="px-2 pb-2 pt-1.5">
                <ColorPicker value={column.color} onChange={(color) => onUpdate({ color })} />
              </div>
              <div className="my-1 h-px bg-white/[0.06]" />
              <button className="menu-item !text-rose-400" onClick={() => { setMenu(false); onRemove() }}>
                Удалить колонку
              </button>
            </div>
          </>
        )}
      </header>

      <div ref={setNodeRef} className="flex min-h-[60px] flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        <SortableContext items={taskIds} strategy={verticalListSortingStrategy} disabled={filtering}>
          {taskIds.map((id) =>
            tasks[id] ? (
              <SortableTask
                key={id}
                task={tasks[id]}
                done={column.isDone}
                disabled={filtering}
                onOpen={() => onOpenTask(id)}
              />
            ) : null,
          )}
        </SortableContext>

        {filtering && taskIds.length === 0 && totalCount > 0 && (
          <div className="rounded-xl border border-dashed border-white/[0.07] px-3 py-3 text-center text-[12px] text-white/30">
            {hideDone && column.isDone
              ? `Выполненные скрыты · ${totalCount}`
              : 'Нет совпадений'}
          </div>
        )}

        {adding ? (
          <textarea
            autoFocus
            value={draft}
            rows={2}
            placeholder="Название задачи… (Enter — добавить)"
            className="input shrink-0 resize-none !rounded-xl !py-2 text-[13.5px]"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              submit()
              setAdding(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
              if (e.key === 'Escape') {
                setDraft('')
                setAdding(false)
              }
            }}
          />
        ) : (
          <button
            onClick={() => setAdding(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-2 text-[13px] text-white/35 transition hover:bg-white/[0.04] hover:text-white/70"
          >
            <Plus size={15} /> Задача
          </button>
        )}
      </div>
    </section>
  )
}

function SortableTask({
  task,
  done,
  disabled,
  onOpen,
}: {
  task: Task
  done: boolean
  disabled: boolean
  onOpen: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled })
  return (
    <div
      ref={setNodeRef}
      className={disabled ? 'no-drag' : undefined}
      style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.3 : 1 }}
      {...attributes}
      {...listeners}
      onClick={onOpen}
    >
      <TaskCard task={task} done={done} />
    </div>
  )
}
