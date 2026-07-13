import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useBoard } from './useBoard'
import { ProjectsGrid } from './components/ProjectsGrid'
import { ProjectPage } from './components/ProjectPage'
import { Calendar } from './components/Calendar'
import { TaskModal, type TaskTarget } from './components/TaskModal'
import { ProjectModal, type ProjectTarget } from './components/ProjectModal'
import { AuthScreen } from './components/AuthScreen'
import { ThemeMenu } from './components/ThemeMenu'
import { EnvBadge } from './components/EnvBadge'
import {
  IconPlus,
  IconLayers,
  IconColumns,
  IconCalendar,
  IconLogout,
} from './components/Icons'
import { useAuth } from './useAuth'
import { toISO } from './format'
import { showNotification } from './notify'
import type { Project, Task } from './types'

type View = { type: 'home' } | { type: 'project'; id: string }

export function App() {
  const { user, loading: authLoading, signIn, signUp, signOut } = useAuth()
  const {
    state,
    statusById,
    tasksByProject,
    modulesByProject,
    upsertProject,
    deleteProject,
    upsertModule,
    deleteModule,
    upsertTask,
    deleteTask,
    setTaskStatusSingle,
    setTaskDay,
    setDayMark,
  } = useBoard(user?.id ?? null)

  const [view, setView] = useState<View>({ type: 'home' })
  const [homeTab, setHomeTab] = useState<'projects' | 'calendar'>('projects')
  const [taskTarget, setTaskTarget] = useState<TaskTarget | null>(null)
  const [projectTarget, setProjectTarget] = useState<ProjectTarget | null>(null)

  // Открытый проект (если мы на его странице)
  const openProject: Project | null =
    view.type === 'project'
      ? state.projects.find((p) => p.id === view.id) ?? null
      : null

  // Если проект удалили, пока мы на его странице — вернуться домой
  useEffect(() => {
    if (view.type === 'project' && !openProject) setView({ type: 'home' })
  }, [view, openProject])

  // Уведомления на сегодня (один раз при загрузке): дедлайны задач и важные дни
  useEffect(() => {
    const todayISO = toISO(new Date())
    const projById: Record<string, string> = {}
    for (const p of state.projects) projById[p.id] = p.title

    for (const t of state.tasks) {
      if (t.endDate === todayISO) {
        showNotification(
          'Дедлайн сегодня',
          `${t.title} — ${projById[t.projectId] ?? ''}`,
        )
      }
    }
    const todayMark = state.dayMarks[todayISO]
    if (todayMark?.reminder) {
      showNotification(
        'Важный день',
        todayMark.note ? todayMark.note : 'Сегодня отмеченный день',
      )
    }
    // намеренно один раз на маунт
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const stats = useMemo(() => {
    const done = state.tasks.filter((t) => t.statusIds.includes('done')).length
    return {
      projects: state.projects.length,
      tasks: state.tasks.length,
      done,
    }
  }, [state])

  // --- Задачи ---
  const openNewTask = (
    projectId: string,
    moduleId: string,
    presetStatusId: string | null,
  ) =>
    setTaskTarget({
      task: null,
      projectId,
      moduleId,
      projectTitle:
        state.projects.find((p) => p.id === projectId)?.title ?? '',
      presetStatusId,
    })
  const openTask = (task: Task) =>
    setTaskTarget({
      task,
      projectId: task.projectId,
      moduleId: task.moduleId,
      projectTitle:
        state.projects.find((p) => p.id === task.projectId)?.title ?? '',
      presetStatusId: null,
    })

  // --- Проекты ---
  const openNewProject = () => setProjectTarget({ project: null })
  const openProjectSettings = (project: Project) =>
    setProjectTarget({ project })

  // --- Гейт авторизации ---
  if (authLoading) {
    return (
      <>
        <Background />
        <EnvBadge />
        <div className="relative z-[1] grid h-app place-items-center">
          <div className="text-dim text-sm">Загрузка…</div>
        </div>
      </>
    )
  }
  if (!user) {
    return (
      <>
        <Background />
        <EnvBadge />
        <AuthScreen onSignIn={signIn} onSignUp={signUp} />
      </>
    )
  }

  return (
    <>
      <Background />
      <EnvBadge />

      {openProject ? (
        <ProjectPage
          project={openProject}
          tasks={tasksByProject[openProject.id] ?? []}
          modules={modulesByProject[openProject.id] ?? []}
          statuses={state.statuses}
          statusById={statusById}
          allTasks={state.tasks}
          allProjects={state.projects}
          dayMarks={state.dayMarks}
          onBack={() => setView({ type: 'home' })}
          onEditProject={openProjectSettings}
          onOpenTask={openTask}
          onAddTask={(moduleId, presetStatusId) =>
            openNewTask(openProject.id, moduleId, presetStatusId)
          }
          onSetStatus={setTaskStatusSingle}
          upsertModule={upsertModule}
          deleteModule={deleteModule}
          setDayMark={setDayMark}
          setTaskDay={setTaskDay}
        />
      ) : (
        <div className="relative z-[1] flex h-app flex-col safe-t safe-b safe-x">
          {/* Шапка главной */}
          <header className="glass mx-2.5 mb-1 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-xl3 px-4 py-3 sm:mx-4 sm:mt-3.5 sm:gap-4 sm:px-6 sm:py-4">
            <div className="flex items-center gap-3">
              <div className="glass grid h-10 w-10 shrink-0 place-items-center rounded-xl2">
                <IconLayers className="h-[22px] w-[22px] text-ink" />
              </div>
              <div>
                <div className="text-[17px] font-bold leading-none tracking-tight sm:text-[19px]">
                  Bekmrz Board
                </div>
                <div className="text-dim mt-1 text-xs">Мои проекты</div>
              </div>
            </div>

            <div className="hidden gap-2.5 md:flex">
              <Stat value={String(stats.projects)} label="Проектов" />
              <Stat value={String(stats.tasks)} label="Задач" />
              <Stat value={String(stats.done)} label="Завершено" />
            </div>

            <div className="flex-1" />

            {/* Переключатель: проекты / общий календарь */}
            <div className="glass flex gap-1 rounded-xl2 p-1">
              <HomeTab
                active={homeTab === 'projects'}
                onClick={() => setHomeTab('projects')}
                icon={<IconColumns className="h-4 w-4" />}
                label="Проекты"
              />
              <HomeTab
                active={homeTab === 'calendar'}
                onClick={() => setHomeTab('calendar')}
                icon={<IconCalendar className="h-4 w-4" />}
                label="Календарь"
              />
            </div>

            <button
              className="btn btn-primary shrink-0"
              onClick={openNewProject}
            >
              <IconPlus className="h-[17px] w-[17px]" />
              <span className="hidden sm:inline">Новый проект</span>
            </button>

            <ThemeMenu />

            <button
              className="btn btn-ghost grid h-10 w-10 shrink-0 place-items-center rounded-xl2 p-0"
              onClick={() => {
                if (confirm('Выйти из аккаунта?')) void signOut()
              }}
              title={user.email ? `Выйти (${user.email})` : 'Выйти'}
              aria-label="Выйти из аккаунта"
            >
              <IconLogout className="h-5 w-5" />
            </button>
          </header>

          {homeTab === 'projects' ? (
            <ProjectsGrid
              projects={state.projects}
              tasksByProject={tasksByProject}
              statusById={statusById}
              onOpenProject={(p) => setView({ type: 'project', id: p.id })}
              onEditProject={openProjectSettings}
              onAddProject={openNewProject}
            />
          ) : (
            <Calendar
              tasks={state.tasks}
              projects={state.projects}
              dayMarks={state.dayMarks}
              onOpenTask={openTask}
              setDayMark={setDayMark}
              setTaskDay={setTaskDay}
            />
          )}
        </div>
      )}

      {/* Модалки */}
      <TaskModal
        target={taskTarget}
        statuses={state.statuses}
        modules={taskTarget ? modulesByProject[taskTarget.projectId] ?? [] : []}
        onClose={() => setTaskTarget(null)}
        onSave={upsertTask}
        onDelete={deleteTask}
      />
      <ProjectModal
        target={projectTarget}
        statuses={state.statuses}
        onClose={() => setProjectTarget(null)}
        onSave={upsertProject}
        onDelete={deleteProject}
      />
    </>
  )
}

/** Статичный фон: почти чёрный + мягкие серые засветы (без цвета). */
function Background() {
  return (
    <div className="bg">
      <div
        className="blob bg-[radial-gradient(circle,rgba(255,255,255,0.10),transparent_70%)]"
        style={{ width: '40vw', height: '40vw', left: '-10vw', top: '-12vw' }}
      />
      <div
        className="blob bg-[radial-gradient(circle,rgba(255,255,255,0.06),transparent_70%)]"
        style={{ width: '34vw', height: '34vw', right: '-8vw', bottom: '-10vw' }}
      />
    </div>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="glass min-w-[86px] rounded-2xl px-4 py-2">
      <div className="text-[17px] font-bold tracking-tight">{value}</div>
      <div className="text-dim mt-0.5 text-[11px]">{label}</div>
    </div>
  )
}

function HomeTab({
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
        active ? 'bg-ink/10 text-ink' : 'text-dim hover:text-ink',
      ].join(' ')}
    >
      {icon}
      {label}
    </button>
  )
}
