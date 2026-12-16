import { randomUUID } from 'node:crypto'
import { app, shell } from 'electron'
import type { ApiMethods, MapNode, NodeContents, NodeRole, SpaceStats, Step, Viewport } from '../shared/api'
import { dataDir, dbPath, schemaVersion } from './db'
import { ensureTreeLayout } from './features/tree'
import { appearanceHandlers } from './features/appearance'
import { attachmentHandlers } from './features/attachments'
import { agentHandlers } from './features/agents'
import { eventHandlers } from './features/events'
import { libraryHandlers } from './features/library'
import { copyHandlers } from './features/copy'
import { goalHandlers } from './features/goals'
import { routineHandlers } from './features/routines'
import { statsHandlers } from './features/stats'
import { backupHandlers } from './features/backup'
import { calendarHandlers } from './features/calendar'
import { reminderHandlers } from './features/reminders'
import { searchHandlers } from './features/search'
import { DEFAULT_ROLE_ICON } from '../shared/icons'
import {
  DEFAULT_COLUMNS,
  buildSet,
  db,
  ATTACHMENT_COUNT,
  getNode,
  getTask,
  now,
  nextPosition,
  toColumn,
  toEdge,
  toNode,
  toStep,
  toTask,
  tx,
  type Row,
} from './repo'

/** Положение экрана хранится отдельно для каждой паутины. */
const viewportKey = (parentId: string | null) => (parentId ? `viewport:${parentId}` : 'viewport')

/** Сколько задач у каждого паука и сколько из них выполнено. */
function taskStats(): Record<string, SpaceStats> {
  const stats: Record<string, SpaceStats> = {}
  const rows = db()
    .prepare(
      `SELECT t.node_id AS id, COUNT(*) AS total, COALESCE(SUM(c.is_done), 0) AS done
       FROM tasks t JOIN board_columns c ON c.id = t.column_id
       GROUP BY t.node_id`,
    )
    .all() as { id: string; total: number; done: number }[]
  for (const r of rows) stats[r.id] = { total: r.total, done: r.done }
  return stats
}

/**
 * Что лежит внутри пауков ids (сами + все вложенные на любую глубину): задачи, записи библиотеки, файлы, дела, заметки.
 * Возвращает только тех, у кого что-то есть, — их удалять нельзя. Пустые встроенные разделы библиотеки не считаются.
 */
export function nodeContents(ids: string[]): NodeContents[] {
  const q = db().prepare(
    `WITH RECURSIVE sub(id) AS (
       SELECT ? UNION SELECT n.id FROM nodes n JOIN sub ON n.parent_id = sub.id
     )
     SELECT
       (SELECT COUNT(*) FROM tasks WHERE node_id IN (SELECT id FROM sub)) AS tasks,
       (SELECT COUNT(*) FROM lib_blocks b JOIN lib_sections s ON s.id = b.section_id
         WHERE s.node_id IN (SELECT id FROM sub)) AS blocks,
       (SELECT COUNT(*) FROM attachments a WHERE a.node_id IN (SELECT id FROM sub)
         AND a.id NOT IN (SELECT data FROM lib_blocks WHERE type IN ('image', 'file'))) AS files,
       (SELECT COUNT(*) FROM events WHERE node_id IN (SELECT id FROM sub)) AS events,
       (SELECT COUNT(*) FROM nodes WHERE kind = 'note' AND id <> ? AND id IN (SELECT id FROM sub)
         AND (trim(title) <> '' OR trim(body) <> '')) AS notes`,
  )
  const out: NodeContents[] = []
  for (const id of new Set(ids.map(String))) {
    const n = db().prepare(`SELECT id, title FROM nodes WHERE id = ? AND kind = 'space'`).get(id) as Row | undefined
    if (!n) continue
    const c = q.get(id, id) as Record<string, number>
    const item = {
      id,
      title: String(n.title || 'Без названия'),
      tasks: Number(c.tasks),
      blocks: Number(c.blocks),
      files: Number(c.files),
      events: Number(c.events),
      notes: Number(c.notes),
    }
    if (item.tasks + item.blocks + item.files + item.events + item.notes > 0) out.push(item)
  }
  return out
}

const plural = (n: number, f: [string, string, string]) => {
  const a = n % 100
  const b = n % 10
  return f[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b > 1 && b < 5 ? 1 : 2]
}

/** «5 задач, 3 записи в библиотеке, 1 файл» */
export function contentsText(c: NodeContents): string {
  return [
    c.tasks && `${c.tasks} ${plural(c.tasks, ['задача', 'задачи', 'задач'])}`,
    c.blocks && `${c.blocks} ${plural(c.blocks, ['запись', 'записи', 'записей'])} в библиотеке`,
    c.files && `${c.files} ${plural(c.files, ['файл', 'файла', 'файлов'])}`,
    c.events && `${c.events} ${plural(c.events, ['дело', 'дела', 'дел'])} в календаре`,
    c.notes && `${c.notes} ${plural(c.notes, ['заметка', 'заметки', 'заметок'])}`,
  ]
    .filter(Boolean)
    .join(', ')
}

function blockedText(list: NodeContents[]): string {
  return `Нельзя удалить: ${list.map((c) => `«${c.title}» — внутри ${contentsText(c)}`).join('; ')}. Сначала перенесите или удалите содержимое.`
}

const DEFAULT_TITLES: Record<NodeRole, string> = {
  section: 'Новый раздел',
  project: 'Новый проект',
  module: 'Новый модуль',
  database: 'База данных',
}
const DEFAULT_ICONS: Record<NodeRole, string> = DEFAULT_ROLE_ICON

/** При первом запуске — создать центральную карточку. */
export { ensureTreeLayout }

export function ensureCore(): void {
  const exists = db().prepare(`SELECT 1 FROM nodes WHERE kind = 'core'`).get()
  if (exists) return
  const t = now()
  db()
    .prepare(
      `INSERT INTO nodes (id, kind, title, body, color, x, y, created_at, updated_at)
       VALUES (?, 'core', ?, ?, '#ffffff', 0, 0, ?, ?)`,
    )
    .run(randomUUID(), 'Bekmrz', 'Нажмите ✎, чтобы поставить фото и написать свой текст.', t, t)
}

// ── Реализация API ─────────────────────────────────────────

type CoreMethods = Exclude<
  keyof ApiMethods,
  `calendar.${string}` | `reminders.${string}` | `search.${string}` | `backup.${string}` | `appearance.${string}` | `attachments.${string}` | `agents.${string}` | `events.${string}` | `library.${string}` | `copy.${string}` | `stats.${string}` | `routines.${string}` | `goals.${string}`
>

const coreHandlers: Pick<ApiMethods, CoreMethods> = {
  'system.info': () => {
    const created = db().prepare(`SELECT value FROM app_meta WHERE key = 'created_at'`).get() as
      | { value: string }
      | undefined
    const { v } = db().prepare('SELECT sqlite_version() AS v').get() as { v: string }
    return {
      dbPath: dbPath(),
      dataDir: dataDir(),
      sqliteVersion: v,
      schemaVersion: schemaVersion(),
      createdAt: created?.value ?? '',
      isDev: !app.isPackaged,
      appVersion: app.getVersion(),
      platform: process.platform,
    }
  },

  'system.openDataFolder': () => {
    void shell.openPath(dataDir())
  },

  // ── Карта ──
  'map.load': (parentId) => {
    const pid = parentId || null
    const center = pid ? getNode(pid) : null
    const nodes = (
      (pid
        ? db().prepare('SELECT * FROM nodes WHERE parent_id = ? ORDER BY created_at').all(pid)
        : db().prepare('SELECT * FROM nodes WHERE parent_id IS NULL ORDER BY created_at').all()) as Row[]
    ).map(toNode)
    // путь: от главной паутины до текущей (включая её центр)
    const path: MapNode[] = []
    for (let cur = center; cur; cur = cur.parentId ? getNode(cur.parentId) : null) {
      path.unshift(cur)
      if (path.length > 50) break // защита от зацикливания
    }
    const ids = new Set(nodes.map((n) => n.id))
    if (center) ids.add(center.id)
    const edges = (db().prepare('SELECT * FROM edges ORDER BY created_at').all() as Row[])
      .map(toEdge)
      .filter((e) => ids.has(e.source) && ids.has(e.target))
    const vp = db().prepare(`SELECT value FROM app_meta WHERE key = ?`).get(viewportKey(pid)) as
      | { value: string }
      | undefined
    const stats = taskStats()
    return {
      nodes,
      edges,
      center,
      path,
      viewport: vp ? (JSON.parse(vp.value) as Viewport) : null,
      stats,
    }
  },

  'map.tree': (expanded, focusId) => {
    const all = (db().prepare('SELECT * FROM nodes ORDER BY created_at').all() as Row[]).map(toNode)
    const byId = new Map(all.map((n) => [n.id, n]))
    const open = new Set((Array.isArray(expanded) ? expanded : []).filter((id) => byId.has(id)))
    // чтобы узел из поиска / со страницы паука был виден — раскрываем всех его предков
    for (let cur = focusId ? byId.get(focusId)?.parentId : null, guard = 0; cur && guard < 100; guard++) {
      open.add(cur)
      cur = byId.get(cur)?.parentId ?? null
    }
    const kids = new Map<string | null, MapNode[]>()
    for (const n of all) {
      const pid = n.parentId && byId.has(n.parentId) ? n.parentId : null
      kids.set(pid, [...(kids.get(pid) ?? []), n])
    }
    // обход сверху вниз: родитель всегда раньше детей
    const nodes: MapNode[] = []
    const seen = new Set<string>()
    const walk = (pid: string | null) => {
      for (const n of kids.get(pid) ?? []) {
        if (seen.has(n.id)) continue
        seen.add(n.id)
        nodes.push(n)
        if (open.has(n.id)) walk(n.id)
      }
    }
    walk(null)
    const childCount: Record<string, number> = {}
    for (const [pid, list] of kids) if (pid) childCount[pid] = list.length
    const edges = (db().prepare('SELECT * FROM edges ORDER BY created_at').all() as Row[])
      .map(toEdge)
      .filter((e) => seen.has(e.source) && seen.has(e.target))
    const vp = db().prepare(`SELECT value FROM app_meta WHERE key = ?`).get(viewportKey(null)) as
      | { value: string }
      | undefined
    return {
      nodes,
      edges,
      viewport: vp ? (JSON.parse(vp.value) as Viewport) : null,
      stats: taskStats(),
      childCount,
      // свёрнутых предков не теряем: их дети раскроются снова, когда раскроют предка
      expanded: [...open],
    }
  },

  'map.saveViewport': (v, parentId) => {
    db()
      .prepare(`INSERT INTO app_meta (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(viewportKey(parentId || null), JSON.stringify({ x: v.x, y: v.y, zoom: v.zoom }))
  },

  // ── Узлы ──
  'nodes.get': (id) => getNode(id),

  'nodes.create': (input) =>
    tx(() => {
      const id = randomUUID()
      const t = now()
      const isSpace = input.kind === 'space'
      const parentId = input.parentId || null
      const parent = parentId ? getNode(parentId) : null
      // роль по умолчанию: в проекте — модуль, иначе — раздел (пользователь может сменить)
      const role = input.role ?? (parent?.role === 'project' ? 'module' : 'section')
      db()
        .prepare(
          `INSERT INTO nodes (id, kind, title, body, color, icon, x, y, parent_id, role, agent_hidden, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.kind,
          input.title ?? (isSpace ? DEFAULT_TITLES[role] : ''),
          input.body ?? '',
          input.color ?? (isSpace ? '#a78bfa' : '#fbbf24'),
          input.icon ?? (isSpace ? DEFAULT_ICONS[role] : ''),
          input.x,
          input.y,
          parentId,
          role,
          // база данных (заказчик, ключи) — сразу приватная; пользователь сам решит, открыть ли агентам
          role === 'database' ? 1 : 0,
          t,
          t,
        )
      if (isSpace) {
        const ins = db().prepare(
          `INSERT INTO board_columns (id, node_id, title, color, is_done, position) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        DEFAULT_COLUMNS.forEach((c, i) =>
          ins.run(randomUUID(), id, c.title, c.color, c.isDone ? 1 : 0, i + 1),
        )
      }
      return getNode(id)
    }),

  'nodes.update': (id, patch) => {
    const { sql, values } = buildSet(patch, {
      title: 'title',
      body: 'body',
      color: 'color',
      icon: 'icon',
      image: 'image',
      role: 'role',
      agentHidden: 'agent_hidden',
    })
    if (sql) {
      db()
        .prepare(`UPDATE nodes SET ${sql}, updated_at = ? WHERE id = ?`)
        .run(...values, now(), id)
    }
    return getNode(id)
  },

  'nodes.move': (moves) =>
    tx(() => {
      const st = db().prepare('UPDATE nodes SET x = ?, y = ? WHERE id = ?')
      for (const m of moves) st.run(m.x, m.y, m.id)
    }),

  'nodes.remove': (ids) =>
    tx(() => {
      // паука с данными внутри удалить нельзя — сначала перенести или удалить содержимое
      const blocked = nodeContents(ids)
      if (blocked.length) throw new Error(blockedText(blocked))
      // центральную карточку удалить нельзя
      const st = db().prepare(`DELETE FROM nodes WHERE id = ? AND kind <> 'core'`)
      for (const id of ids) st.run(id)
    }),

  'nodes.contents': (ids) => nodeContents(ids),

  // ── Связи ──
  'edges.create': (input) => {
    const id = randomUUID()
    db()
      .prepare(
        `INSERT INTO edges (id, source, target, source_handle, target_handle, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.source, input.target, input.sourceHandle ?? null, input.targetHandle ?? null, now())
    return toEdge(db().prepare('SELECT * FROM edges WHERE id = ?').get(id) as Row)
  },

  'edges.remove': (ids) =>
    tx(() => {
      const st = db().prepare('DELETE FROM edges WHERE id = ?')
      for (const id of ids) st.run(id)
    }),

  // ── Доска ──
  'board.load': (nodeId) => {
    const columns = (
      db().prepare('SELECT * FROM board_columns WHERE node_id = ? ORDER BY position').all(nodeId) as Row[]
    ).map(toColumn)
    const stepRows = db()
      .prepare(
        `SELECT s.* FROM steps s JOIN tasks t ON t.id = s.task_id
         WHERE t.node_id = ? ORDER BY s.position`,
      )
      .all(nodeId) as Row[]
    const stepsByTask = new Map<string, Step[]>()
    for (const r of stepRows) {
      const s = toStep(r)
      const list = stepsByTask.get(s.taskId) ?? []
      list.push(s)
      stepsByTask.set(s.taskId, list)
    }
    const tasks = (
      db().prepare(`SELECT t.*, ${ATTACHMENT_COUNT} FROM tasks t WHERE t.node_id = ? ORDER BY t.position`).all(nodeId) as Row[]
    ).map((r) => toTask(r, stepsByTask.get(r.id as string) ?? []))
    return { columns, tasks }
  },

  'columns.create': (nodeId, title) => {
    const id = randomUUID()
    db()
      .prepare(
        `INSERT INTO board_columns (id, node_id, title, color, is_done, position) VALUES (?, ?, ?, ?, 0, ?)`,
      )
      .run(id, nodeId, title, '#a78bfa', nextPosition('board_columns', 'node_id', nodeId))
    return toColumn(db().prepare('SELECT * FROM board_columns WHERE id = ?').get(id) as Row)
  },

  'columns.update': (id, patch) => {
    const { sql, values } = buildSet(patch, { title: 'title', color: 'color', isDone: 'is_done' })
    if (sql) db().prepare(`UPDATE board_columns SET ${sql} WHERE id = ?`).run(...values, id)
    return toColumn(db().prepare('SELECT * FROM board_columns WHERE id = ?').get(id) as Row)
  },

  'columns.remove': (id) => {
    db().prepare('DELETE FROM board_columns WHERE id = ?').run(id)
  },

  'columns.reorder': (nodeId, orderedIds) =>
    tx(() => {
      const st = db().prepare('UPDATE board_columns SET position = ? WHERE id = ? AND node_id = ?')
      orderedIds.forEach((id, i) => st.run(i + 1, id, nodeId))
    }),

  // ── Задачи ──
  'tasks.create': ({ nodeId, columnId, title }) => {
    const id = randomUUID()
    const t = now()
    db()
      .prepare(
        `INSERT INTO tasks (id, node_id, column_id, title, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, nodeId, columnId, title, nextPosition('tasks', 'column_id', columnId), t, t)
    return getTask(id)
  },

  'tasks.update': (id, patch) => {
    const p: Record<string, unknown> = { ...patch }
    if (patch.tags) p.tags = patch.tags.map((t) => t.trim().replace(/,/g, ' ')).filter(Boolean).join(',')
    // новое время напоминания → показать его снова
    if ('remindAt' in patch) p.reminded = false
    const { sql, values } = buildSet(p, {
      title: 'title',
      description: 'description',
      dueDate: 'due_date',
      remindAt: 'remind_at',
      reminded: 'reminded',
      priority: 'priority',
      tags: 'tags',
      agentHidden: 'agent_hidden',
    })
    if (sql) db().prepare(`UPDATE tasks SET ${sql}, updated_at = ? WHERE id = ?`).run(...values, now(), id)
    return getTask(id)
  },

  'tasks.move': (id, columnId, orderedIds) =>
    tx(() => {
      db().prepare('UPDATE tasks SET column_id = ?, updated_at = ? WHERE id = ?').run(columnId, now(), id)
      const st = db().prepare('UPDATE tasks SET position = ? WHERE id = ? AND column_id = ?')
      orderedIds.forEach((tid, i) => st.run(i + 1, tid, columnId))
    }),

  'tasks.remove': (id) => {
    db().prepare('DELETE FROM tasks WHERE id = ?').run(id)
  },

  // ── Шаги ──
  'steps.create': (taskId, title) => {
    const id = randomUUID()
    db()
      .prepare('INSERT INTO steps (id, task_id, title, done, position) VALUES (?, ?, ?, 0, ?)')
      .run(id, taskId, title, nextPosition('steps', 'task_id', taskId))
    db().prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(now(), taskId)
    return toStep(db().prepare('SELECT * FROM steps WHERE id = ?').get(id) as Row)
  },

  'steps.update': (id, patch) => {
    const { sql, values } = buildSet(patch, { title: 'title', done: 'done' })
    if (sql) db().prepare(`UPDATE steps SET ${sql} WHERE id = ?`).run(...values, id)
    return toStep(db().prepare('SELECT * FROM steps WHERE id = ?').get(id) as Row)
  },

  'steps.remove': (id) => {
    db().prepare('DELETE FROM steps WHERE id = ?').run(id)
  },
}

/** Все методы API: ядро + модули. */
export const handlers: ApiMethods = {
  ...coreHandlers,
  ...calendarHandlers,
  ...reminderHandlers,
  ...searchHandlers,
  ...backupHandlers,
  ...appearanceHandlers,
  ...attachmentHandlers,
  ...agentHandlers,
  ...eventHandlers,
  ...libraryHandlers,
  ...copyHandlers,
  ...statsHandlers,
  ...routineHandlers,
  ...goalHandlers,
}
