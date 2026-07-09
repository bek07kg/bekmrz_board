import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import type { Status, Task } from '../types'
import { TaskCard } from './TaskCard'
import { IconPlus } from './Icons'

const NONE = '__none__'

interface Props {
  statuses: Status[]
  statusById: Record<string, Status>
  tasks: Task[]
  onOpenTask: (task: Task) => void
  onAddTask: (presetStatusId: string | null) => void
  /** Перетащили задачу в колонку → единственный статус меняется. */
  onSetStatus: (taskId: string, statusId: string | null) => void
}

/** Воронки задач по статусам с перетаскиванием (drag меняет статус на один). */
export function StatusBoard({
  statuses,
  statusById,
  tasks,
  onOpenTask,
  onAddTask,
  onSetStatus,
}: Props) {
  const [activeId, setActiveId] = useState<string | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  )

  const { map, none } = useMemo(() => {
    const m: Record<string, Task[]> = {}
    for (const s of statuses) m[s.id] = []
    const n: Task[] = []
    for (const t of tasks) {
      if (t.statusIds.length === 0) n.push(t)
      else for (const sid of t.statusIds) (m[sid] ??= []).push(t)
    }
    return { map: m, none: n }
  }, [statuses, tasks])

  const activeTask = activeId ? tasks.find((t) => t.id === activeId) : null

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id))
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    const { active, over } = e
    if (!over) return
    const overId = String(over.id)
    const taskId = String(active.id)
    const task = tasks.find((t) => t.id === taskId)
    const target = overId === NONE ? null : overId
    // меняем статус только если колонка другая
    if (task && (task.statusIds[0] ?? null) !== target) {
      onSetStatus(taskId, target)
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <div className="scroll-thin flex min-h-0 flex-1 gap-3 overflow-x-auto px-3 pb-5 pt-1 sm:gap-4 sm:px-4">
        {none.length > 0 && (
          <StatusColumn
            id={NONE}
            title="Без статуса"
            color="#8a8a90"
            tasks={none}
            statusById={statusById}
            onOpenTask={onOpenTask}
            onAddTask={() => onAddTask(null)}
          />
        )}
        {statuses.map((st) => (
          <StatusColumn
            key={st.id}
            id={st.id}
            title={st.title}
            color={st.color}
            tasks={map[st.id] ?? []}
            statusById={statusById}
            onOpenTask={onOpenTask}
            onAddTask={() => onAddTask(st.id)}
          />
        ))}
      </div>

      <DragOverlay dropAnimation={{ duration: 200, easing: 'cubic-bezier(0.2,0,0,1)' }}>
        {activeTask ? (
          <div className="w-72 rotate-2">
            <TaskCard
              task={activeTask}
              statusById={statusById}
              accent={
                (activeTask.statusIds[0] &&
                  statusById[activeTask.statusIds[0]]?.color) ||
                '#8a8a90'
              }
              onOpen={() => {}}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}

function StatusColumn({
  id,
  title,
  color,
  tasks,
  statusById,
  onOpenTask,
  onAddTask,
}: {
  id: string
  title: string
  color: string
  tasks: Task[]
  statusById: Record<string, Status>
  onOpenTask: (task: Task) => void
  onAddTask: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id })
  const dotStyle: CSSProperties = { background: color }
  // Только цветная обводка по статусу — без свечения
  const colStyle: CSSProperties = {
    borderColor: isOver ? color : `${color}66`,
    borderWidth: isOver ? 2 : 1.5,
    boxShadow: '0 8px 30px rgba(0,0,0,0.5)',
  }

  return (
    <section
      ref={setNodeRef}
      style={colStyle}
      className="column glass flex max-h-full w-[85vw] max-w-[20rem] shrink-0 flex-col rounded-xl3 p-1.5 sm:w-80"
    >
      <header className="mb-1 flex items-center gap-2.5 px-3 pb-2.5 pt-3">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={dotStyle} />
        <h2 className="text-[14.5px] font-bold tracking-tight" style={{ color }}>
          {title}
        </h2>
        <span className="column-count rounded-full px-2 py-[2px] text-xs font-semibold">
          {tasks.length}
        </span>
      </header>

      <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-2 pb-2 pt-1">
        {tasks.map((t) => (
          <DraggableCard
            key={t.id}
            task={t}
            statusById={statusById}
            accent={color}
            onOpen={onOpenTask}
          />
        ))}
        {tasks.length === 0 && (
          <div className="column-empty rounded-xl2 px-3 py-6 text-center text-[13px]">
            Перетащите сюда
          </div>
        )}
      </div>

      <button
        className="column-add mx-2 mb-2 flex w-[calc(100%-1rem)] items-center justify-center gap-2 rounded-xl2 p-2.5 text-sm font-semibold"
        onClick={onAddTask}
      >
        <IconPlus className="h-4 w-4" />
        Добавить задачу
      </button>
    </section>
  )
}

function DraggableCard({
  task,
  statusById,
  accent,
  onOpen,
}: {
  task: Task
  statusById: Record<string, Status>
  accent: string
  onOpen: (task: Task) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
  })

  return (
    <div
      ref={setNodeRef}
      className="shrink-0"
      style={{ opacity: isDragging ? 0.4 : 1, touchAction: 'none' }}
      {...attributes}
      {...listeners}
    >
      <TaskCard
        task={task}
        statusById={statusById}
        accent={accent}
        onOpen={onOpen}
      />
    </div>
  )
}
