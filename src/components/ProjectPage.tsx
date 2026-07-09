import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { DayMark, Module, Project, Status, Task } from '../types'
import { ProjectLogo } from './ProjectLogo'
import { StatusBoard } from './StatusBoard'
import { Calendar } from './Calendar'
import { ModuleModal, type ModuleTarget } from './ModuleModal'
import { formatTaskDates } from '../format'
import {
  IconArrowLeft,
  IconPencil,
  IconUser,
  IconColumns,
  IconCalendar,
  IconBox,
  IconPlus,
} from './Icons'

interface Props {
  project: Project
  tasks: Task[]
  modules: Module[]
  statuses: Status[]
  statusById: Record<string, Status>
  /** Все задачи/проекты — для единого календаря (он общий по всем проектам). */
  allTasks: Task[]
  allProjects: Project[]
  dayMarks: Record<string, DayMark>
  onBack: () => void
  onEditProject: (project: Project) => void
  onOpenTask: (task: Task) => void
  onAddTask: (moduleId: string, presetStatusId: string | null) => void
  onSetStatus: (taskId: string, statusId: string | null) => void
  upsertModule: (
    module: Partial<Module> & { id?: string; projectId: string },
  ) => void
  deleteModule: (id: string) => void
  setDayMark: (iso: string, patch: Partial<DayMark>) => void
  setTaskDay: (taskId: string, iso: string | null) => void
}

type Tab = 'board' | 'calendar'

export function ProjectPage({
  project,
  tasks,
  modules,
  statuses,
  statusById,
  allTasks,
  allProjects,
  dayMarks,
  onBack,
  onEditProject,
  onOpenTask,
  onAddTask,
  onSetStatus,
  upsertModule,
  deleteModule,
  setDayMark,
  setTaskDay,
}: Props) {
  const [tab, setTab] = useState<Tab>('board')
  const [moduleTarget, setModuleTarget] = useState<ModuleTarget | null>(null)
  const [activeModuleId, setActiveModuleId] = useState<string>(
    modules[0]?.id ?? '',
  )

  // Если активный модуль исчез (удалён / сменился проект) — берём первый
  useEffect(() => {
    if (!modules.some((m) => m.id === activeModuleId)) {
      setActiveModuleId(modules[0]?.id ?? '')
    }
  }, [modules, activeModuleId])

  const moduleTasks = useMemo(
    () => tasks.filter((t) => t.moduleId === activeModuleId),
    [tasks, activeModuleId],
  )

  const projStatuses = [project.statusId, project.statusId2]
    .map((id) => (id ? statusById[id] : null))
    .filter((s): s is Status => Boolean(s))
  const dates = useMemo(
    () => formatTaskDates(project.startDate, project.endDate),
    [project.startDate, project.endDate],
  )

  const openNewModule = () =>
    setModuleTarget({
      module: null,
      projectId: project.id,
      projectTitle: project.title,
      canDelete: false,
    })
  const openEditModule = (m: Module) =>
    setModuleTarget({
      module: m,
      projectId: project.id,
      projectTitle: project.title,
      canDelete: modules.length > 1,
    })

  return (
    <div className="relative z-[1] flex h-app flex-col safe-t safe-b safe-x">
      {/* Шапка проекта */}
      <header className="glass mx-2.5 mb-1 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-xl3 px-3.5 py-3 sm:mx-4 sm:mt-3.5 sm:gap-4 sm:px-5 sm:py-4">
        <button
          className="btn btn-ghost grid h-10 w-10 shrink-0 place-items-center rounded-xl2 p-0"
          onClick={onBack}
          aria-label="Назад к проектам"
          title="Назад"
        >
          <IconArrowLeft className="h-5 w-5" />
        </button>

        <ProjectLogo
          logo={project.logo}
          title={project.title}
          color={project.color}
          size={46}
        />

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="truncate text-[19px] font-bold tracking-tight">
              {project.title}
            </h1>
            {projStatuses.map((s) => (
              <span
                key={s.id}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-[3px] text-[11.5px] font-semibold"
                style={{
                  background: s.color + '26',
                  color: s.color,
                  border: `1px solid ${s.color}55`,
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: s.color }}
                />
                {s.title}
              </span>
            ))}
          </div>
          <div className="text-dim mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            {project.client && (
              <span className="flex items-center gap-1.5">
                <IconUser className="h-3 w-3 opacity-70" />
                {project.client}
              </span>
            )}
            {dates && (
              <span className="flex items-center gap-1.5">
                <IconCalendar className="h-3 w-3 opacity-70" />
                {dates.label}
              </span>
            )}
            <span>Задач: {tasks.length}</span>
          </div>
        </div>

        <div className="flex-1" />

        {/* Переключатель вида */}
        <div className="glass flex gap-1 rounded-xl2 p-1">
          <TabButton
            active={tab === 'board'}
            onClick={() => setTab('board')}
            icon={<IconColumns className="h-4 w-4" />}
            label="Доска"
          />
          <TabButton
            active={tab === 'calendar'}
            onClick={() => setTab('calendar')}
            icon={<IconCalendar className="h-4 w-4" />}
            label="Календарь"
          />
        </div>

        <button
          className="btn shrink-0"
          onClick={() => onEditProject(project)}
          title="Настройки проекта"
        >
          <IconPencil className="h-[16px] w-[16px]" />
          <span className="hidden sm:inline">Настройки</span>
        </button>
      </header>

      {/* Контент */}
      {tab === 'board' ? (
        <>
          {/* Панель модулей */}
          <div className="scroll-thin flex shrink-0 items-center gap-2 overflow-x-auto px-2.5 pb-1 pt-1 sm:px-4">
            {modules.map((m) => {
              const active = m.id === activeModuleId
              const count = tasks.filter((t) => t.moduleId === m.id).length
              return (
                <button
                  key={m.id}
                  onClick={() => setActiveModuleId(m.id)}
                  className="group flex shrink-0 items-center gap-2 rounded-xl2 px-3 py-2 text-[13px] font-semibold transition"
                  style={
                    active
                      ? {
                          background: m.color + '26',
                          color: m.color,
                          border: `1.5px solid ${m.color}`,
                        }
                      : {
                          background: 'rgba(255,255,255,0.03)',
                          color: 'var(--text-dim)',
                          border: '1px solid var(--glass-border)',
                        }
                  }
                >
                  <IconBox className="h-4 w-4 shrink-0" />
                  {m.title}
                  <span
                    className="rounded-full px-1.5 py-[1px] text-[11px] font-semibold"
                    style={{
                      background: active
                        ? m.color + '2e'
                        : 'rgba(255,255,255,0.06)',
                    }}
                  >
                    {count}
                  </span>
                  {active && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation()
                        openEditModule(m)
                      }}
                      className="grid h-5 w-5 cursor-pointer place-items-center rounded-md hover:bg-white/10"
                      title="Настройки модуля"
                    >
                      <IconPencil className="h-[13px] w-[13px]" />
                    </span>
                  )}
                </button>
              )
            })}
            <button
              onClick={openNewModule}
              className="btn btn-ghost flex shrink-0 items-center gap-1.5 rounded-xl2 px-3 py-2 text-[13px] font-semibold"
              title="Добавить модуль"
            >
              <IconPlus className="h-4 w-4" />
              Модуль
            </button>
          </div>

          <StatusBoard
            statuses={statuses}
            statusById={statusById}
            tasks={moduleTasks}
            onOpenTask={onOpenTask}
            onAddTask={(presetStatusId) =>
              onAddTask(activeModuleId, presetStatusId)
            }
            onSetStatus={onSetStatus}
          />
        </>
      ) : (
        <Calendar
          tasks={allTasks}
          projects={allProjects}
          dayMarks={dayMarks}
          onOpenTask={onOpenTask}
          setDayMark={setDayMark}
          setTaskDay={setTaskDay}
        />
      )}

      {/* Модалка модуля */}
      <ModuleModal
        target={moduleTarget}
        onClose={() => setModuleTarget(null)}
        onSave={upsertModule}
        onDelete={deleteModule}
      />
    </div>
  )
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean
  onClick: () => void
  icon: ReactNode
  label: string
}) {
  return (
    <button
      onClick={onClick}
      className={[
        'flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-semibold transition',
        active
          ? 'bg-white/10 text-white shadow-sm'
          : 'text-dim hover:text-white',
      ].join(' ')}
    >
      {icon}
      {label}
    </button>
  )
}
