/**
 * Общие утилиты доступа к базе: транзакции, мапперы строк → объекты, частые запросы.
 * Используются всеми модулями API (src/main/handlers.ts и src/main/features/*).
 */
import type { Column, MapEdge, MapNode, Step, Task } from '../shared/api'
import { getDb } from './db'

// ── Утилиты ────────────────────────────────────────────────

export type Row = Record<string, unknown>

export const now = () => new Date().toISOString()
export const db = () => getDb()

/** Выполнить fn в транзакции. */
export function tx<T>(fn: () => T): T {
  const d = db()
  d.exec('BEGIN')
  try {
    const result = fn()
    d.exec('COMMIT')
    return result
  } catch (err) {
    d.exec('ROLLBACK')
    throw err
  }
}

/** Собрать `SET a = ?, b = ?` из патча. map — соответствие полей патча колонкам таблицы. */
export function buildSet(
  patch: Record<string, unknown>,
  map: Record<string, string>,
): { sql: string; values: (string | number | null)[] } {
  const parts: string[] = []
  const values: (string | number | null)[] = []
  for (const [key, column] of Object.entries(map)) {
    if (!(key in patch)) continue
    const v = patch[key]
    parts.push(`${column} = ?`)
    values.push(typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | number | null))
  }
  return { sql: parts.join(', '), values }
}

export const toNode = (r: Row): MapNode => ({
  id: r.id as string,
  kind: r.kind as MapNode['kind'],
  title: r.title as string,
  body: r.body as string,
  color: r.color as string,
  icon: r.icon as string,
  image: (r.image as string | null) ?? null,
  x: r.x as number,
  y: r.y as number,
  agentHidden: Boolean(r.agent_hidden),
  parentId: (r.parent_id as string | null) ?? null,
  role: ((r.role as string) || 'section') as MapNode['role'],
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
})

export const toEdge = (r: Row): MapEdge => ({
  id: r.id as string,
  source: r.source as string,
  target: r.target as string,
  sourceHandle: (r.source_handle as string | null) ?? null,
  targetHandle: (r.target_handle as string | null) ?? null,
})

export const toColumn = (r: Row): Column => ({
  id: r.id as string,
  nodeId: r.node_id as string,
  title: r.title as string,
  color: r.color as string,
  isDone: Boolean(r.is_done),
  position: r.position as number,
})

export const toStep = (r: Row): Step => ({
  id: r.id as string,
  taskId: r.task_id as string,
  title: r.title as string,
  done: Boolean(r.done),
  position: r.position as number,
})

/** Колонка-счётчик вложений задачи (для SELECT … FROM tasks t). */
export const ATTACHMENT_COUNT = '(SELECT COUNT(*) FROM attachments a WHERE a.task_id = t.id) AS attachment_count'

export const toTask = (r: Row, steps: Step[] = []): Task => ({
  id: r.id as string,
  nodeId: r.node_id as string,
  columnId: r.column_id as string,
  title: r.title as string,
  description: r.description as string,
  dueDate: (r.due_date as string | null) ?? null,
  remindAt: (r.remind_at as string | null) ?? null,
  reminded: Boolean(r.reminded),
  priority: ((r.priority as number) ?? 0) as Task['priority'],
  tags: String(r.tags ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean),
  position: r.position as number,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
  steps,
  attachments: Number(r.attachment_count ?? 0),
  agentHidden: Boolean(r.agent_hidden),
})

export function getNode(id: string): MapNode {
  const r = db().prepare('SELECT * FROM nodes WHERE id = ?').get(id) as Row | undefined
  if (!r) throw new Error(`Узел не найден: ${id}`)
  return toNode(r)
}

export function getTask(id: string): Task {
  const r = db().prepare(`SELECT t.*, ${ATTACHMENT_COUNT} FROM tasks t WHERE t.id = ?`).get(id) as Row | undefined
  if (!r) throw new Error(`Задача не найдена: ${id}`)
  const steps = (
    db().prepare('SELECT * FROM steps WHERE task_id = ? ORDER BY position').all(id) as Row[]
  ).map(toStep)
  return toTask(r, steps)
}

export function nextPosition(table: string, where: string, param: string): number {
  const r = db()
    .prepare(`SELECT COALESCE(MAX(position), 0) AS m FROM ${table} WHERE ${where} = ?`)
    .get(param) as { m: number }
  return r.m + 1
}

export const DEFAULT_COLUMNS: { title: string; color: string; isDone?: boolean }[] = [
  { title: 'Новые', color: '#94a3b8' },
  { title: 'В работе', color: '#60a5fa' },
  { title: 'На проверке', color: '#f59e0b' },
  { title: 'Готово', color: '#34d399', isDone: true },
]
