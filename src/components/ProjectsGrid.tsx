import type { CSSProperties } from 'react'
import type { Project, Status, Task } from '../types'
import { ProjectLogo } from './ProjectLogo'
import { formatTaskDates, progressColor } from '../format'
import { IconPlus, IconPencil, IconUser, IconChevron } from './Icons'

interface Props {
  projects: Project[]
  tasksByProject: Record<string, Task[]>
  statusById: Record<string, Status>
  onOpenProject: (project: Project) => void
  onEditProject: (project: Project) => void
  onAddProject: () => void
}

export function ProjectsGrid({
  projects,
  tasksByProject,
  statusById,
  onOpenProject,
  onEditProject,
  onAddProject,
}: Props) {
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2.5 pb-6 pt-3 sm:px-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))] sm:gap-4">
        {projects.map((project) => {
          const tasks = tasksByProject[project.id] ?? []
          const done = tasks.filter((t) => t.statusIds.includes('done')).length
          const avg = tasks.length
            ? Math.round(
                tasks.reduce((s, t) => s + t.progress, 0) / tasks.length,
              )
            : 0
          const projStatuses = [project.statusId, project.statusId2]
            .map((id) => (id ? statusById[id] : null))
            .filter((s): s is Status => Boolean(s))
          const dates = formatTaskDates(project.startDate, project.endDate)

          return (
            <button
              key={project.id}
              onClick={() => onOpenProject(project)}
              className="card group rounded-xl3 p-5 text-left"
              style={
                {
                  ['--card-accent']: project.color,
                  ['--glow']: project.color + 'b0',
                } as CSSProperties
              }
            >
              <div className="mb-4 flex items-start gap-3">
                <ProjectLogo
                  logo={project.logo}
                  title={project.title}
                  color={project.color}
                  size={48}
                />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[15.5px] font-bold tracking-tight">
                    {project.title}
                  </h3>
                  {project.client && (
                    <div className="text-dim mt-1 flex items-center gap-1.5 text-xs">
                      <IconUser className="h-3 w-3 opacity-70" />
                      <span className="truncate">{project.client}</span>
                    </div>
                  )}
                </div>
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation()
                    onEditProject(project)
                  }}
                  className="btn btn-ghost grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg p-0"
                  title="Настройки проекта"
                >
                  <IconPencil className="h-[15px] w-[15px]" />
                </span>
              </div>

              {/* Статусы проекта (основной + второй) */}
              {projStatuses.length > 0 && (
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {projStatuses.map((s) => (
                    <span
                      key={s.id}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-[3px] text-[11.5px] font-semibold"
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
              )}

              {/* Прогресс по задачам */}
              <div className="mb-3">
                <div className="text-dim mb-1.5 flex justify-between text-[11px]">
                  <span>
                    Задач: {tasks.length} · завершено: {done}
                  </span>
                  <span>{avg}%</span>
                </div>
                <div className="progress-track h-1.5 overflow-hidden rounded-full">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${avg}%`,
                      background: `linear-gradient(90deg, #f43f5e, ${progressColor(avg)})`,
                      boxShadow: `0 0 8px ${progressColor(avg, 0.6)}`,
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between">
                {dates ? (
                  <span
                    className={[
                      'card-deadline flex items-center gap-1 rounded-lg px-2 py-[3px] text-[11.5px]',
                      dates.status === 'overdue' ? 'overdue' : '',
                      dates.status === 'soon' ? 'soon' : '',
                    ].join(' ')}
                  >
                    {dates.label}
                  </span>
                ) : (
                  <span />
                )}
                <span className="text-dim flex items-center gap-1 text-xs font-semibold opacity-0 transition group-hover:opacity-100">
                  Открыть
                  <IconChevron className="h-3.5 w-3.5" />
                </span>
              </div>
            </button>
          )
        })}

        {/* Плитка нового проекта */}
        <button
          onClick={onAddProject}
          className="column-add flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-xl3 text-sm font-semibold"
        >
          <IconPlus className="h-6 w-6" />
          Новый проект
        </button>
      </div>

      {projects.length === 0 && (
        <div className="text-faint mt-10 text-center text-sm">
          Пока нет проектов — создайте первый.
        </div>
      )}
    </div>
  )
}
