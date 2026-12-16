/**
 * Сводка задач для главного экрана: сколько всего, в работе, на проверке, просрочено — по каждому пауку.
 * Состояние задачи берётся из её колонки: «готово» (is_done) → done; название «…работ…» → work;
 * «…провер…/ревью/тест…» → review; остальное — new. Сумму по дереву (раздел = сам + все подразделы) считает интерфейс.
 */
import type { ApiMethods, NodeRole, Priority, StatsSpace, StatsTask, TaskCounts, TaskStage } from '../../shared/api'
import { localDate } from '../../shared/routines'
import { db, type Row } from '../repo'

const REVIEW_RE = /провер|ревью|ревю|review|тест|test|qa|соглас/i
const WORK_RE = /работ|делаю|делается|процесс|progress|doing|wip/i

export function stageOf(columnTitle: string, isDone: boolean): TaskStage {
  if (isDone) return 'done'
  if (REVIEW_RE.test(columnTitle)) return 'review'
  if (WORK_RE.test(columnTitle)) return 'work'
  return 'new'
}

const empty = (): TaskCounts => ({ total: 0, done: 0, new: 0, work: 0, review: 0, overdue: 0 })

export const statsHandlers: Pick<ApiMethods, 'stats.overview'> = {
  'stats.overview': () => {
    const today = localDate()
    const nodes = db()
      .prepare(`SELECT id, parent_id, title, icon, color, role FROM nodes WHERE kind = 'space' ORDER BY created_at`)
      .all() as Row[]
    const spaces = new Map<string, StatsSpace>(
      nodes.map((n) => [
        n.id as string,
        {
          id: n.id as string,
          parentId: (n.parent_id as string | null) ?? null,
          title: (n.title as string) || 'Без названия',
          icon: String(n.icon ?? ''),
          color: String(n.color ?? '#a78bfa'),
          role: ((n.role as string) || 'section') as NodeRole,
          own: empty(),
        },
      ]),
    )
    const rows = db()
      .prepare(
        `SELECT t.id, t.node_id, t.title, t.due_date, t.priority, c.title AS col_title, c.is_done
           FROM tasks t JOIN board_columns c ON c.id = t.column_id
          ORDER BY t.priority DESC, t.due_date IS NULL, t.due_date, t.position`,
      )
      .all() as Row[]
    const tasks: StatsTask[] = []
    for (const r of rows) {
      const s = spaces.get(r.node_id as string)
      if (!s) continue
      const stage = stageOf(String(r.col_title ?? ''), Boolean(r.is_done))
      const due = (r.due_date as string | null) || null
      const overdue = stage !== 'done' && !!due && due < today
      s.own.total++
      s.own[stage]++
      if (overdue) s.own.overdue++
      if (stage !== 'done') {
        tasks.push({
          id: r.id as string,
          nodeId: s.id,
          title: r.title as string,
          stage,
          dueDate: due,
          overdue,
          priority: (Number(r.priority) || 0) as Priority,
        })
      }
    }
    return { today, spaces: [...spaces.values()], tasks }
  },
}
