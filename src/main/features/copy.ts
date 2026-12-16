/**
 * Копирование задач и библиотеки между пауками («Импорт» / «Копировать в…»).
 *
 * Копия НЕЗАВИСИМА от оригинала: новые id, свои шаги, свои файлы (файл вложения копируется в папке),
 * правки копии не трогают оригинал и наоборот. Упоминания @[…](…) в тексте остаются как есть — ведут к тем же местам.
 *
 * Задачи: колонка — та же по названию, иначе «готово» → «готово», иначе первая; порядок — как в источнике.
 * Библиотека: раздел с тем же названием в месте назначения дополняется (а не дублируется), встроенные
 * «Схема базы данных»/«Дизайн» модуля — тоже; остальные создаются в конце. Секреты копируются (это данные
 * самого пользователя, агентам они не отдаются и в копии).
 */
import { randomUUID } from 'node:crypto'
import type { ApiMethods, CopyPlace, CopyResult, NodeRole } from '../../shared/api'
import { db, now, tx, type Row } from '../repo'
import { attachmentHandlers, cloneAttachment, reconcileFiles } from './attachments'
import { BUILTIN_ICONS, ensureBuiltins } from './library'

type CopyMethods = Extract<keyof ApiMethods, `copy.${string}`>

const str = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map(str).filter(Boolean))] : [])
const norm = (s: string) => s.trim().toLocaleLowerCase('ru')
const FILE_TYPES = new Set(['image', 'file'])
/** Сколько задач/блоков за раз — защита от случайного огромного вызова. */
const LIMIT = 2000

function spaceRow(id: string): Row {
  const r = db().prepare(`SELECT * FROM nodes WHERE id = ? AND kind = 'space'`).get(str(id)) as Row | undefined
  if (!r) throw new Error('Место назначения не найдено.')
  return r
}

const emptyResult = (targetId: string): CopyResult => ({
  targetId,
  tasks: [],
  sections: [],
  blocks: [],
  attachments: [],
  skippedFiles: 0,
})

// ── Задачи ─────────────────────────────────────────────────

async function copyTasks(
  taskIds: string[],
  targetId: string,
  opts: Parameters<ApiMethods['copy.tasks']>[2] = {},
): Promise<CopyResult> {
  const target = spaceRow(targetId)
  if (target.role === 'database') throw new Error('У базы данных нет задач — выберите модуль, проект или раздел.')
  const list = ids(taskIds).slice(0, LIMIT)
  const result = emptyResult(target.id as string)
  if (!list.length) return result

  const withSteps = opts.steps !== false
  const resetSteps = opts.resetSteps !== false
  const withDates = opts.dates === true
  const withFiles = opts.files !== false

  // исходные задачи в порядке доски: по колонкам, внутри колонки — по позиции
  const marks = list.map(() => '?').join(',')
  const src = db()
    .prepare(
      `SELECT t.*, c.title AS col_title, c.is_done AS col_done
         FROM tasks t JOIN board_columns c ON c.id = t.column_id
        WHERE t.id IN (${marks})
        ORDER BY c.position, t.position`,
    )
    .all(...list) as Row[]
  if (!src.length) throw new Error('Задачи не найдены — возможно, их уже удалили.')

  const copied = tx(() => {
    let cols = db()
      .prepare('SELECT * FROM board_columns WHERE node_id = ? ORDER BY position')
      .all(target.id as string) as Row[]
    if (!cols.length) {
      // все колонки удалены — завести одну, чтобы было куда положить
      db()
        .prepare(`INSERT INTO board_columns (id, node_id, title, color, is_done, position) VALUES (?, ?, 'Новые', '#94a3b8', 0, 1)`)
        .run(randomUUID(), target.id as string)
      cols = db().prepare('SELECT * FROM board_columns WHERE node_id = ?').all(target.id as string) as Row[]
    }
    const fixed = opts.columnId ? cols.find((c) => c.id === opts.columnId) : undefined
    if (opts.columnId && !fixed) throw new Error('Колонка назначения не найдена.')
    const pick = (t: Row): Row =>
      fixed ??
      cols.find((c) => norm(str(c.title)) === norm(str(t.col_title))) ??
      (t.col_done ? cols.find((c) => c.is_done) : undefined) ??
      cols.find((c) => !c.is_done) ??
      cols[0]

    const pos = new Map<string, number>()
    const nextPos = (colId: string) => {
      if (!pos.has(colId)) {
        const { m } = db()
          .prepare('SELECT COALESCE(MAX(position), 0) AS m FROM tasks WHERE column_id = ?')
          .get(colId) as { m: number }
        pos.set(colId, Number(m))
      }
      const p = pos.get(colId)! + 1
      pos.set(colId, p)
      return p
    }

    const insTask = db().prepare(
      `INSERT INTO tasks (id, node_id, column_id, title, description, due_date, remind_at, reminded,
                          priority, tags, agent_hidden, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insStep = db().prepare('INSERT INTO steps (id, task_id, title, done, position) VALUES (?, ?, ?, ?, ?)')
    const stepsOf = db().prepare('SELECT * FROM steps WHERE task_id = ? ORDER BY position')
    const t = now()
    const pairs: { from: string; to: string }[] = []
    for (const s of src) {
      const col = pick(s)
      const id = randomUUID()
      insTask.run(
        id,
        target.id as string,
        col.id as string,
        str(s.title),
        str(s.description),
        withDates ? ((s.due_date as string | null) ?? null) : null,
        withDates ? ((s.remind_at as string | null) ?? null) : null,
        withDates ? Number(s.reminded ?? 0) : 0,
        Number(s.priority ?? 0),
        str(s.tags),
        Number(s.agent_hidden ?? 0),
        nextPos(col.id as string),
        t,
        t,
      )
      if (withSteps) {
        for (const st of stepsOf.all(s.id as string) as Row[]) {
          insStep.run(randomUUID(), id, str(st.title), resetSteps ? 0 : Number(st.done ?? 0), Number(st.position))
        }
      }
      pairs.push({ from: s.id as string, to: id })
    }
    return pairs
  })
  result.tasks = copied.map((p) => p.to)

  // файлы — после записи задач (копирование на диске не держит транзакцию)
  if (withFiles) {
    const attsOf = db().prepare('SELECT id FROM attachments WHERE task_id = ? ORDER BY created_at')
    for (const { from, to } of copied) {
      for (const a of attsOf.all(from) as Row[]) {
        try {
          if (!(await cloneAttachment(a.id as string, { taskId: to }))) result.skippedFiles++
        } catch (err) {
          console.error('[copy] не удалось скопировать файл задачи:', err)
          result.skippedFiles++
        }
      }
    }
  }
  return result
}

// ── Библиотека ─────────────────────────────────────────────

async function copyLibrary(
  items: Parameters<ApiMethods['copy.library']>[0],
  targetId: string,
  opts: Parameters<ApiMethods['copy.library']>[2] = {},
): Promise<CopyResult> {
  const target = spaceRow(targetId)
  const role = target.role as NodeRole
  if (role !== 'module' && role !== 'database') {
    throw new Error('Библиотека есть только у модуля и базы данных.')
  }
  const result = emptyResult(target.id as string)
  const withFiles = opts.files !== false
  if (role === 'module') ensureBuiltins(target.id as string)

  // что копируем: раздел → его выбранные блоки (по порядку)
  type Plan = { sec: Row; blocks: Row[] }
  const plan: Plan[] = []
  let total = 0
  for (const it of Array.isArray(items) ? items : []) {
    const sec = db().prepare('SELECT * FROM lib_sections WHERE id = ?').get(str(it?.sectionId)) as Row | undefined
    if (!sec || plan.some((p) => p.sec.id === sec.id)) continue
    const want = Array.isArray(it.blockIds) ? new Set(it.blockIds.map(str)) : null
    let blocks = (
      db().prepare('SELECT * FROM lib_blocks WHERE section_id = ? ORDER BY position, created_at').all(sec.id as string) as Row[]
    ).filter((b) => !want || want.has(b.id as string))
    if (!withFiles) blocks = blocks.filter((b) => !FILE_TYPES.has(str(b.type)))
    blocks = blocks.slice(0, Math.max(0, LIMIT - total))
    total += blocks.length
    if (blocks.length) plan.push({ sec, blocks })
  }
  if (!plan.length) return result

  // сначала файлы: у нового блока data = id нового вложения
  const newData = new Map<string, string>() // id исходного блока → id нового вложения
  const skip = new Set<string>()
  for (const p of plan) {
    for (const b of p.blocks) {
      if (!FILE_TYPES.has(str(b.type))) continue
      const aid = str(b.data)
      let copy = null
      try {
        copy = aid ? await cloneAttachment(aid, { nodeId: target.id as string }) : null
      } catch (err) {
        console.error('[copy] не удалось скопировать файл библиотеки:', err)
      }
      if (copy) {
        newData.set(b.id as string, copy.id)
        result.attachments.push(copy.id)
      } else {
        skip.add(b.id as string)
        result.skippedFiles++
      }
    }
  }

  try {
    tx(() => {
      const t = now()
      const existing = db()
        .prepare('SELECT * FROM lib_sections WHERE node_id = ? ORDER BY position')
        .all(target.id as string) as Row[]
      const insSec = db().prepare(
        `INSERT INTO lib_sections (id, node_id, title, icon, position, agent_hidden, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const insBlock = db().prepare(
        `INSERT INTO lib_blocks (id, section_id, type, text, url, data, position, author, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      let secPos = existing.reduce((m, s) => Math.max(m, Number(s.position)), 0)

      for (const { sec, blocks } of plan) {
        const icon = str(sec.icon)
        const builtin = BUILTIN_ICONS.has(icon)
        // куда: встроенный раздел модуля / раздел с тем же названием / новый
        let into: Row | undefined =
          builtin && role === 'module' ? existing.find((s) => str(s.icon) === icon) : undefined
        into ??= existing.find((s) => norm(str(s.title)) === norm(str(sec.title)) && (!BUILTIN_ICONS.has(str(s.icon)) || builtin))
        let sid: string
        let blockPos: number
        if (into) {
          sid = into.id as string
          const { m } = db()
            .prepare('SELECT COALESCE(MAX(position), 0) AS m FROM lib_blocks WHERE section_id = ?')
            .get(sid) as { m: number }
          blockPos = Number(m)
          db().prepare('UPDATE lib_sections SET updated_at = ? WHERE id = ?').run(t, sid)
        } else {
          sid = randomUUID()
          // значок встроенного раздела — только у модуля (иначе раздел нельзя было бы удалить)
          insSec.run(sid, target.id as string, str(sec.title) || 'Раздел', builtin ? '' : icon, ++secPos, Number(sec.agent_hidden ?? 0), t, t)
          const row = db().prepare('SELECT * FROM lib_sections WHERE id = ?').get(sid) as Row
          existing.push(row)
          result.sections.push(sid)
          blockPos = 0
        }
        for (const b of blocks) {
          if (skip.has(b.id as string)) continue
          const id = randomUUID()
          insBlock.run(
            id,
            sid,
            str(b.type),
            str(b.text),
            str(b.url),
            newData.get(b.id as string) ?? str(b.data),
            ++blockPos,
            b.author === 'agent' ? 'agent' : 'user',
            t,
            t,
          )
          if (into) result.blocks.push(id)
        }
      }
    })
  } catch (err) {
    // запись не удалась — убрать уже скопированные файлы
    removeAttachments(result.attachments)
    throw err
  }
  return result
}

function removeAttachments(list: string[]): void {
  for (const id of list) {
    try {
      if (db().prepare('SELECT 1 FROM attachments WHERE id = ?').get(id)) attachmentHandlers['attachments.remove'](id)
    } catch (err) {
      console.error('[copy] не удалось убрать вложение:', err)
    }
  }
}

// ── API ────────────────────────────────────────────────────

export const copyHandlers: Pick<ApiMethods, CopyMethods> = {
  'copy.places': () => {
    const rows = db()
      .prepare(
        `SELECT n.id, n.title, n.icon, n.color, n.role, n.parent_id,
                (SELECT COUNT(*) FROM tasks t WHERE t.node_id = n.id) AS tasks,
                (SELECT COUNT(*) FROM lib_sections s WHERE s.node_id = n.id
                    AND EXISTS (SELECT 1 FROM lib_blocks b WHERE b.section_id = s.id)) AS sections
           FROM nodes n WHERE n.kind = 'space' ORDER BY n.created_at`,
      )
      .all() as Row[]
    const byId = new Map(rows.map((r) => [r.id as string, r]))
    const pathOf = (r: Row): string => {
      const parts: string[] = []
      for (let cur = byId.get(str(r.parent_id)), guard = 0; cur && guard < 50; guard++) {
        parts.unshift(str(cur.title) || 'Без названия')
        cur = byId.get(str(cur.parent_id))
      }
      return parts.join(' › ')
    }
    const places: CopyPlace[] = rows.map((r) => ({
      id: r.id as string,
      title: str(r.title) || 'Без названия',
      icon: str(r.icon),
      color: str(r.color),
      role: (str(r.role) || 'section') as NodeRole,
      path: pathOf(r),
      tasks: Number(r.tasks),
      sections: Number(r.sections),
      parentId: r.parent_id && byId.has(str(r.parent_id)) ? str(r.parent_id) : null,
    }))
    // по пути: пауки одного раздела/проекта рядом
    const key = (p: CopyPlace) => (p.path ? `${p.path} › ${p.title}` : p.title)
    return places.sort((a, b) => key(a).localeCompare(key(b), 'ru'))
  },

  'copy.tasks': (taskIds, targetNodeId, opts) => copyTasks(taskIds, targetNodeId, opts ?? {}),

  'copy.library': (items, targetNodeId, opts) => copyLibrary(items, targetNodeId, opts ?? {}),

  'copy.undo': (r) => {
    tx(() => {
      const delTask = db().prepare('DELETE FROM tasks WHERE id = ?')
      for (const id of ids(r?.tasks)) delTask.run(id) // шаги и вложения — каскадом
      const delBlock = db().prepare('DELETE FROM lib_blocks WHERE id = ?')
      for (const id of ids(r?.blocks)) delBlock.run(id)
      // разделы, созданные копированием (вместе с блоками — каскадом); встроенные сюда не попадают
      const delSec = db().prepare('DELETE FROM lib_sections WHERE id = ?')
      for (const id of ids(r?.sections)) delSec.run(id)
    })
    removeAttachments(ids(r?.attachments))
    reconcileFiles() // файлы удалённых задач — в корзину
  },
}
