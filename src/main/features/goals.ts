/**
 * Цели (миграция 7) — доска самых приоритетных целей на главном экране.
 * Статус: pending — не достигнуто, achieved — достигнуто, postponed — перенесено. Срок — по желанию.
 */
import { randomUUID } from 'node:crypto'
import type { ApiMethods, Goal, GoalStatus } from '../../shared/api'
import { isIsoDate } from '../../shared/routines'
import { db, now, tx, type Row } from '../repo'

type GoalMethods = Extract<keyof ApiMethods, `goals.${string}`>

const STATUSES: GoalStatus[] = ['pending', 'achieved', 'postponed']

const toGoal = (r: Row): Goal => ({
  id: r.id as string,
  title: r.title as string,
  description: String(r.description ?? ''),
  dueDate: (r.due_date as string | null) || null,
  status: (r.status as GoalStatus) || 'pending',
  position: Number(r.position),
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
})

function getGoal(id: string): Goal {
  const r = db().prepare('SELECT * FROM goals WHERE id = ?').get(String(id)) as Row | undefined
  if (!r) throw new Error('Цель не найдена.')
  return toGoal(r)
}

const checkTitle = (v: unknown): string => {
  const t = String(v ?? '').trim().slice(0, 300)
  if (!t) throw new Error('Нужно название цели.')
  return t
}

export const goalHandlers: Pick<ApiMethods, GoalMethods> = {
  'goals.list': () =>
    (db().prepare('SELECT * FROM goals ORDER BY position, created_at').all() as Row[]).map(toGoal),

  'goals.create': (title) => {
    const id = randomUUID()
    const t = now()
    // новая цель — наверх
    const { m } = db().prepare('SELECT COALESCE(MIN(position), 1) AS m FROM goals').get() as { m: number }
    db()
      .prepare(
        `INSERT INTO goals (id, title, description, due_date, status, position, created_at, updated_at)
         VALUES (?, ?, '', NULL, 'pending', ?, ?, ?)`,
      )
      .run(id, checkTitle(title), m - 1, t, t)
    return getGoal(id)
  },

  'goals.update': (id, patch) => {
    getGoal(id)
    const sets: string[] = []
    const values: (string | null)[] = []
    const set = (col: string, v: string | null) => {
      sets.push(`${col} = ?`)
      values.push(v)
    }
    if ('title' in patch) set('title', checkTitle(patch.title))
    if ('description' in patch) set('description', String(patch.description ?? '').slice(0, 20000))
    if ('dueDate' in patch) {
      const d = patch.dueDate
      if (d !== null && d !== undefined && d !== '' && !isIsoDate(d)) throw new Error(`Неверная дата: «${String(d)}»`)
      set('due_date', d || null)
    }
    if ('status' in patch) {
      if (!STATUSES.includes(patch.status as GoalStatus)) throw new Error('Неизвестный статус цели.')
      set('status', patch.status as GoalStatus)
    }
    if (sets.length) {
      db()
        .prepare(`UPDATE goals SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`)
        .run(...values, now(), String(id))
    }
    return getGoal(id)
  },

  'goals.remove': (id) => {
    db().prepare('DELETE FROM goals WHERE id = ?').run(String(id))
  },

  'goals.reorder': (orderedIds) => {
    tx(() => {
      const st = db().prepare('UPDATE goals SET position = ? WHERE id = ?')
      orderedIds.forEach((gid, i) => st.run(i + 1, String(gid)))
    })
  },
}
