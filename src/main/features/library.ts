/**
 * Библиотека модуля/базы данных (таблицы lib_sections, lib_blocks, миграция 6).
 *
 * Раздел (lib_sections) — «Описание», «ТЗ», «Документы»… у паука (nodes.id); блоки (lib_blocks) — по порядку.
 * Порядок — position REAL: вставка между соседями без перенумерации; reorder* перенумеровывает 1..n.
 * Картинки и файлы — обычные вложения паука (attachments, owner {nodeId}); в блоке data = id вложения.
 * Удаление блока/раздела убирает и его вложения (файлы уходят в корзину на 15 дней, как всегда).
 * Из программы автор всегда 'user'; агенты пишут через MCP (src/mcp/store.ts) с автором 'agent'.
 *
 * Встроенные разделы модуля (role='module'): «Схема базы данных» и «Дизайн» — создаются сами при library.load,
 * их нельзя удалить и переименовать (переставлять и скрывать от агентов — можно). Узнаются по icon: BUILTIN_ICONS.
 */
import { randomUUID } from 'node:crypto'
import type { ApiMethods, LibBlock, LibBlockType, LibSection } from '../../shared/api'
import { buildSet, db, now, tx, type Row } from '../repo'
import { attachmentHandlers } from './attachments'

type LibraryMethods = Extract<keyof ApiMethods, `library.${string}`>

const str = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))

const BLOCK_TYPES: readonly LibBlockType[] = ['heading', 'text', 'image', 'link', 'file', 'secret']
/** Блоки, у которых data — id вложения. */
const FILE_TYPES: readonly LibBlockType[] = ['image', 'file']

/** Встроенные разделы модуля: icon → название. Порядок — как будут стоять (в начале библиотеки). */
export const BUILTIN_SECTIONS: { icon: string; title: string }[] = [
  { icon: 'db-schema', title: 'Схема базы данных' },
  { icon: 'design', title: 'Дизайн' },
]
export const BUILTIN_ICONS = new Set(BUILTIN_SECTIONS.map((b) => b.icon))
const isBuiltin = (r: Row) => BUILTIN_ICONS.has(str(r.icon))

/** У модуля всегда есть встроенные разделы — создать недостающие (перед остальными). */
export function ensureBuiltins(nodeId: string): void {
  const node = db().prepare('SELECT role FROM nodes WHERE id = ?').get(nodeId) as Row | undefined
  if (!node || node.role !== 'module') return
  const have = new Set(
    (db().prepare('SELECT icon FROM lib_sections WHERE node_id = ?').all(nodeId) as Row[]).map((r) => str(r.icon)),
  )
  const missing = BUILTIN_SECTIONS.filter((b) => !have.has(b.icon))
  if (!missing.length) return
  tx(() => {
    const { m } = db()
      .prepare('SELECT COALESCE(MIN(position), 1) AS m FROM lib_sections WHERE node_id = ?')
      .get(nodeId) as { m: number }
    const t = now()
    const ins = db().prepare(
      `INSERT INTO lib_sections (id, node_id, title, icon, position, agent_hidden, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    missing.forEach((b, i) => ins.run(randomUUID(), nodeId, b.title, b.icon, Number(m) - missing.length + i, t, t))
  })
}

function checkType(v: unknown): LibBlockType {
  if (typeof v !== 'string' || !BLOCK_TYPES.includes(v as LibBlockType)) {
    throw new Error(`Неизвестный тип блока: «${String(v)}»`)
  }
  return v as LibBlockType
}

function checkTitle(v: unknown): string {
  const t = str(v).trim().slice(0, 200)
  if (!t) throw new Error('У раздела должно быть название')
  return t
}

// ── Строки базы ────────────────────────────────────────────

const toBlock = (r: Row): LibBlock => ({
  id: r.id as string,
  sectionId: r.section_id as string,
  type: r.type as LibBlockType,
  text: (r.text as string) ?? '',
  url: (r.url as string) ?? '',
  data: (r.data as string) ?? '',
  position: Number(r.position),
  author: r.author === 'agent' ? 'agent' : 'user',
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
})

const toSection = (r: Row, blocks: LibBlock[] = []): LibSection => ({
  id: r.id as string,
  nodeId: r.node_id as string,
  title: r.title as string,
  icon: (r.icon as string) ?? '',
  position: Number(r.position),
  agentHidden: Boolean(r.agent_hidden),
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
  blocks,
})

function sectionRow(id: string): Row {
  const r = db().prepare('SELECT * FROM lib_sections WHERE id = ?').get(str(id)) as Row | undefined
  if (!r) throw new Error('Раздел библиотеки не найден.')
  return r
}

function blockRow(id: string): Row {
  const r = db().prepare('SELECT * FROM lib_blocks WHERE id = ?').get(str(id)) as Row | undefined
  if (!r) throw new Error('Блок библиотеки не найден.')
  return r
}

function getSection(id: string): LibSection {
  const r = sectionRow(id)
  const blocks = (
    db().prepare('SELECT * FROM lib_blocks WHERE section_id = ? ORDER BY position, created_at').all(r.id as string) as Row[]
  ).map(toBlock)
  return toSection(r, blocks)
}

const touchSection = (id: string) => db().prepare('UPDATE lib_sections SET updated_at = ? WHERE id = ?').run(now(), id)

/** Убрать вложения (картинки/файлы блоков). Ошибки не мешают удалению самих блоков. */
function removeAttachments(ids: string[]): void {
  for (const id of ids) {
    if (!id) continue
    try {
      if (db().prepare('SELECT 1 FROM attachments WHERE id = ?').get(id)) attachmentHandlers['attachments.remove'](id)
    } catch (err) {
      console.error('[library] не удалось убрать вложение блока:', err)
    }
  }
}

const attachmentIdsOf = (rows: Row[]) =>
  rows.filter((r) => FILE_TYPES.includes(r.type as LibBlockType)).map((r) => str(r.data))

// ── API ────────────────────────────────────────────────────

export const libraryHandlers: Pick<ApiMethods, LibraryMethods> = {
  'library.load': (nodeId) => {
    ensureBuiltins(str(nodeId))
    const sections = db()
      .prepare('SELECT * FROM lib_sections WHERE node_id = ? ORDER BY position, created_at')
      .all(str(nodeId)) as Row[]
    const blocks = (
      db()
        .prepare(
          `SELECT b.* FROM lib_blocks b JOIN lib_sections s ON s.id = b.section_id
            WHERE s.node_id = ? ORDER BY b.position, b.created_at`,
        )
        .all(str(nodeId)) as Row[]
    ).map(toBlock)
    const bySection = new Map<string, LibBlock[]>()
    for (const b of blocks) {
      const list = bySection.get(b.sectionId) ?? []
      list.push(b)
      bySection.set(b.sectionId, list)
    }
    return sections.map((s) => toSection(s, bySection.get(s.id as string) ?? []))
  },

  'library.createSection': (nodeId, title) => {
    const node = db().prepare('SELECT id FROM nodes WHERE id = ?').get(str(nodeId))
    if (!node) throw new Error('Паук не найден.')
    const id = randomUUID()
    const t = now()
    const { m } = db()
      .prepare('SELECT COALESCE(MAX(position), 0) AS m FROM lib_sections WHERE node_id = ?')
      .get(str(nodeId)) as { m: number }
    db()
      .prepare(
        `INSERT INTO lib_sections (id, node_id, title, icon, position, agent_hidden, created_at, updated_at)
         VALUES (?, ?, ?, '', ?, 0, ?, ?)`,
      )
      .run(id, str(nodeId), checkTitle(title), Number(m) + 1, t, t)
    return getSection(id)
  },

  'library.updateSection': (id, patch) => {
    const cur = sectionRow(id)
    const p: Record<string, unknown> = {}
    const builtin = isBuiltin(cur)
    if ('title' in patch && !(builtin && patch.title === cur.title)) {
      if (builtin) throw new Error(`Раздел «${str(cur.title)}» встроенный — его нельзя переименовать.`)
      p.title = checkTitle(patch.title)
    }
    if ('icon' in patch && str(patch.icon) !== str(cur.icon)) {
      // значки встроенных разделов — их метка: не снимать и не присваивать обычным разделам
      if (builtin || BUILTIN_ICONS.has(str(patch.icon))) throw new Error('Значок встроенного раздела менять нельзя.')
      p.icon = str(patch.icon).slice(0, 16)
    }
    if ('agentHidden' in patch) p.agentHidden = Boolean(patch.agentHidden)
    const { sql, values } = buildSet(p, { title: 'title', icon: 'icon', agentHidden: 'agent_hidden' })
    if (sql) {
      db()
        .prepare(`UPDATE lib_sections SET ${sql}, updated_at = ? WHERE id = ?`)
        .run(...values, now(), cur.id as string)
    }
    return getSection(cur.id as string)
  },

  'library.removeSection': (id) => {
    const cur = sectionRow(id)
    if (isBuiltin(cur)) throw new Error(`Раздел «${str(cur.title)}» встроенный — его нельзя удалить.`)
    const files = attachmentIdsOf(
      db().prepare('SELECT type, data FROM lib_blocks WHERE section_id = ?').all(cur.id as string) as Row[],
    )
    db().prepare('DELETE FROM lib_sections WHERE id = ?').run(cur.id as string) // блоки — каскадом
    removeAttachments(files)
  },

  'library.reorderSections': (nodeId, orderedIds) =>
    tx(() => {
      const st = db().prepare('UPDATE lib_sections SET position = ? WHERE id = ? AND node_id = ?')
      ;(Array.isArray(orderedIds) ? orderedIds : []).forEach((sid, i) => st.run(i + 1, str(sid), str(nodeId)))
    }),

  'library.createBlock': (sectionId, input) =>
    tx(() => {
      const sec = sectionRow(sectionId)
      const type = checkType(input?.type)
      // место: после afterId (между ним и следующим) или в конец раздела
      let position: number
      const after = input.afterId
        ? (db()
            .prepare('SELECT position FROM lib_blocks WHERE id = ? AND section_id = ?')
            .get(str(input.afterId), sec.id as string) as { position: number } | undefined)
        : undefined
      if (after) {
        const next = db()
          .prepare('SELECT MIN(position) AS p FROM lib_blocks WHERE section_id = ? AND position > ?')
          .get(sec.id as string, after.position) as { p: number | null }
        position = next.p === null ? Number(after.position) + 1 : (Number(after.position) + Number(next.p)) / 2
      } else {
        const { m } = db()
          .prepare('SELECT COALESCE(MAX(position), 0) AS m FROM lib_blocks WHERE section_id = ?')
          .get(sec.id as string) as { m: number }
        position = Number(m) + 1
      }
      const id = randomUUID()
      const t = now()
      db()
        .prepare(
          `INSERT INTO lib_blocks (id, section_id, type, text, url, data, position, author, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'user', ?, ?)`,
        )
        .run(id, sec.id as string, type, str(input.text), str(input.url), str(input.data), position, t, t)
      touchSection(sec.id as string)
      return toBlock(blockRow(id))
    }),

  'library.updateBlock': (id, patch) => {
    const cur = blockRow(id)
    const p: Record<string, unknown> = {}
    if ('type' in patch) p.type = checkType(patch.type)
    if ('text' in patch) p.text = str(patch.text)
    if ('url' in patch) p.url = str(patch.url)
    if ('data' in patch) p.data = str(patch.data)
    const { sql, values } = buildSet(p, { type: 'type', text: 'text', url: 'url', data: 'data' })
    if (!sql) return toBlock(cur)
    db()
      .prepare(`UPDATE lib_blocks SET ${sql}, updated_at = ? WHERE id = ?`)
      .run(...values, now(), cur.id as string)
    touchSection(cur.section_id as string)
    // картинку/файл заменили или блок перестал быть файловым — старое вложение больше не нужно
    const next = blockRow(id)
    const oldFile = FILE_TYPES.includes(cur.type as LibBlockType) ? str(cur.data) : ''
    const newFile = FILE_TYPES.includes(next.type as LibBlockType) ? str(next.data) : ''
    if (oldFile && oldFile !== newFile) removeAttachments([oldFile])
    return toBlock(next)
  },

  'library.removeBlock': (id) => {
    const r = db().prepare('SELECT * FROM lib_blocks WHERE id = ?').get(str(id)) as Row | undefined
    if (!r) return // уже удалён
    db().prepare('DELETE FROM lib_blocks WHERE id = ?').run(r.id as string)
    touchSection(r.section_id as string)
    removeAttachments(attachmentIdsOf([r]))
  },

  'library.reorderBlocks': (sectionId, orderedIds) =>
    tx(() => {
      const sec = sectionRow(sectionId)
      // блоки можно переносить между разделами одного паука
      const st = db().prepare(
        `UPDATE lib_blocks SET section_id = ?, position = ?
          WHERE id = ? AND section_id IN (SELECT id FROM lib_sections WHERE node_id = ?)`,
      )
      const moved = new Set<string>()
      ;(Array.isArray(orderedIds) ? orderedIds : []).forEach((bid, i) => {
        const prev = db().prepare('SELECT section_id FROM lib_blocks WHERE id = ?').get(str(bid)) as Row | undefined
        if (prev && prev.section_id !== sec.id) moved.add(prev.section_id as string)
        st.run(sec.id as string, i + 1, str(bid), sec.node_id as string)
      })
      touchSection(sec.id as string)
      for (const s of moved) touchSection(s)
    }),
}
