/**
 * Календарь: задачи со сроком в диапазоне дат, свои дела (events) и отметки дней (важный день, заметка).
 * С nodeId — календарь модуля: только задачи его доски и дела с этим node_id (отметки дней общие).
 */
import type { ApiMethods, CalendarTask, DayMark, Step } from '../../shared/api'
import { db, now, toStep, toTask, tx, type Row } from '../repo'
import { toEvent } from './events'

const toMark = (r: Row): DayMark => ({
  date: r.date as string,
  important: Boolean(r.important),
  note: (r.note as string) ?? '',
})

function getMark(date: string): DayMark {
  const r = db().prepare('SELECT * FROM day_marks WHERE date = ?').get(date) as Row | undefined
  return r ? toMark(r) : { date, important: false, note: '' }
}

export const calendarHandlers: Pick<ApiMethods, 'calendar.range' | 'calendar.setMark'> = {
  'calendar.range': (from, to, nodeId) => {
    const node = nodeId || null
    const rows = db()
      .prepare(
        `SELECT t.*,
                n.title AS space_title, n.color AS space_color, n.icon AS space_icon,
                COALESCE(c.is_done, 0) AS col_done
         FROM tasks t
         JOIN nodes n ON n.id = t.node_id
         LEFT JOIN board_columns c ON c.id = t.column_id
         WHERE t.due_date IS NOT NULL AND t.due_date BETWEEN ? AND ?
           AND (? IS NULL OR t.node_id = ?)
         ORDER BY t.due_date, col_done, t.priority DESC, t.position`,
      )
      .all(from, to, node, node) as Row[]

    // Шаги — одним запросом для всех задач диапазона
    const stepsByTask = new Map<string, Step[]>()
    const stepRows = db()
      .prepare(
        `SELECT s.* FROM steps s
         JOIN tasks t ON t.id = s.task_id
         WHERE t.due_date IS NOT NULL AND t.due_date BETWEEN ? AND ?
           AND (? IS NULL OR t.node_id = ?)
         ORDER BY s.task_id, s.position`,
      )
      .all(from, to, node, node) as Row[]
    for (const r of stepRows) {
      const s = toStep(r)
      const list = stepsByTask.get(s.taskId)
      if (list) list.push(s)
      else stepsByTask.set(s.taskId, [s])
    }

    const tasks: CalendarTask[] = rows.map((r) => ({
      ...toTask(r, stepsByTask.get(r.id as string) ?? []),
      spaceTitle: (r.space_title as string) ?? '',
      spaceColor: (r.space_color as string) ?? '#a78bfa',
      spaceIcon: (r.space_icon as string) ?? '',
      done: Boolean(r.col_done),
    }))

    const marks = (
      db().prepare('SELECT * FROM day_marks WHERE date BETWEEN ? AND ? ORDER BY date').all(from, to) as Row[]
    ).map(toMark)

    // Свои дела: сначала «весь день», затем по времени
    const events = (
      db()
        .prepare(
          `SELECT * FROM events
            WHERE date BETWEEN ? AND ? AND (? IS NULL OR node_id = ?)
            ORDER BY date, COALESCE(time, ''), created_at`,
        )
        .all(from, to, node, node) as Row[]
    ).map(toEvent)

    return { tasks, marks, events }
  },

  'calendar.setMark': (date, patch) =>
    tx(() => {
      const cur = getMark(date)
      const important = patch.important ?? cur.important
      const note = patch.note ?? cur.note
      if (!important && note.trim() === '') {
        db().prepare('DELETE FROM day_marks WHERE date = ?').run(date)
        return { date, important: false, note: '' }
      }
      db()
        .prepare(
          `INSERT INTO day_marks (date, important, note, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(date) DO UPDATE SET important = excluded.important, note = excluded.note,
                                           updated_at = excluded.updated_at`,
        )
        .run(date, important ? 1 : 0, note, now())
      return { date, important, note }
    }),
}
