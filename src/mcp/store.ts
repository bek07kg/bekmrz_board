/**
 * Операции с данными Spider для MCP-сервера.
 * Повторяет логику src/main/handlers.ts и src/main/features/* (там — Electron, здесь — чистый Node),
 * поэтому при изменении правил в программе — поправить и здесь.
 * Наружу картинки (data URL) не отдаём — только признак hasImage.
 */
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { MIME_EXT, mimeOf, safeExt } from '../shared/mime'
import { childOffset, freeChildPos, outwardOf, sizeOfKind, type LayoutNode } from '../shared/treeLayout'
import { writeTx, type Row } from './db'
import { DEFAULT_ROLE_ICON } from '../shared/icons'

// ── Общее ───────────────────────────────────────────────────

export class NotFound extends Error {}

const now = () => new Date().toISOString()
const pad = (n: number) => String(n).padStart(2, '0')
/** Локальная дата 'YYYY-MM-DD'. */
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** Локальное время 'YYYY-MM-DDTHH:mm' — как хранится remind_at. */
export const localStamp = (d = new Date()) => `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`

const low = (s: string) => s.toLocaleLowerCase('ru')
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
/** @-упоминания @[Название](space:id) → «@Название» (формат — src/renderer/src/mentions/mentions.ts). */
const plain = (s: string) => s.replace(/@\[([^\]\n]{1,200})\]\((?:space|task):[\w/-]+\)/g, '@$1')
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

/** Теги как в tasks.update: без запятых, через запятую. */
const joinTags = (tags: string[]) =>
  tags
    .map((t) => t.trim().replace(/,/g, ' '))
    .filter(Boolean)
    .join(',')
const splitTags = (s: unknown) =>
  String(s ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)

/** Убрать пустые поля — компактный JSON для агента. */
function compact<T extends Record<string, unknown>>(o: T): Partial<T> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(o)) {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) continue
    out[k] = v
  }
  return out as Partial<T>
}

// ── Карта: раскладка новых узлов ────────────────────────────

/** Как в src/renderer/src/map/web.ts: радиус n-го главного кольца паутины (450, 750, 1050…). */
const webRing = (n: number) => 150 + 100 * 3 * (n + 1)
const SIZE: Record<string, { w: number; h: number }> = {
  core: { w: 190, h: 190 },
  space: { w: 76, h: 76 },
  note: { w: 220, h: 90 },
}
/** «Радиус занятости» узла — насколько близко можно ставить соседа. */
const CLEARANCE: Record<string, number> = { core: 160, space: 70, note: 125 }

type XY = { x: number; y: number }

// ── Сущности на выходе ──────────────────────────────────────

export interface StepOut {
  id: string
  title: string
  done: boolean
}

const toStep = (r: Row): StepOut => ({ id: r.id as string, title: r.title as string, done: Boolean(r.done) })

// ── Хранилище ───────────────────────────────────────────────

/** Что видит агент вместо упоминания скрытого пространства/задачи. */
export const HIDDEN_MENTION = '@[🔒 скрыто]'
const MENTION_RE = /@\[([^\]\n]{1,200})\]\((space|task):([\w-]+)(?:\/([\w-]+))?\)/g

export class Store {
  /** В базе есть метка «скрыто от агентов» (схема ≥ 5). */
  private readonly hasHidden: boolean
  /** Паутина в паутине: nodes.parent_id / role (схема ≥ 6). */
  private readonly hasTree: boolean
  /** Библиотека (lib_sections, lib_blocks) и свои дела (events) — схема ≥ 6. */
  private readonly hasLib: boolean
  private readonly hasEvents: boolean
  private hiddenCache: { nodes: Set<string>; tasks: Set<string> } | null = null
  private treeCache: Map<string, Row> | null = null

  /**
   * @param filesDir папка файлов вложений программы (`files` рядом с базой, у dev-базы — `files-dev`);
   *   без неё агенты не могут прикреплять файлы.
   */
  constructor(
    private readonly db: DatabaseSync,
    private readonly filesDir: string | null = null,
  ) {
    const cols = new Set((this.db.prepare('PRAGMA table_info(nodes)').all() as Row[]).map((c) => c.name as string))
    const tables = new Set(
      (this.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Row[]).map((r) => r.name as string),
    )
    this.hasHidden = cols.has('agent_hidden')
    this.hasTree = cols.has('parent_id') && cols.has('role')
    this.hasLib = tables.has('lib_sections') && tables.has('lib_blocks')
    this.hasEvents = tables.has('events')
  }

  // ── Скрыто от агентов ──
  // Скрытые пространства/заметки/задачи (и все задачи скрытого пространства) для агента не существуют:
  // их нет в списках, поиске, календаре; по id — «не найдено»; упоминания в тексте маскируются.

  /** Сбросить кэш скрытого — в начале каждого вызова инструмента (данные могли поменяться в программе). */
  beginCall(): void {
    this.hiddenCache = null
    this.treeCache = null
  }

  /**
   * Все скрытые узлы с наследованием: скрыт сам или ЛЮБОЙ его предок (паутина в паутине).
   * Скрыли проект — для агента нет ни его модулей, ни их задач, библиотек и дел, на любую глубину.
   */
  private hiddenNodesSql(): string {
    if (!this.hasHidden) return 'SELECT NULL AS id WHERE 0'
    if (!this.hasTree) return 'SELECT id FROM nodes WHERE agent_hidden = 1'
    return `WITH RECURSIVE hid(id) AS (
              SELECT id FROM nodes WHERE agent_hidden = 1
              UNION
              SELECT c.id FROM nodes c JOIN hid ON c.parent_id = hid.id
            ) SELECT id FROM hid`
  }

  private hidden() {
    if (!this.hiddenCache) {
      const ids = (sql: string) => new Set(this.all(sql).map((r) => r.id as string))
      this.hiddenCache = this.hasHidden
        ? {
            nodes: ids(this.hiddenNodesSql()),
            tasks: ids(`SELECT id FROM tasks WHERE agent_hidden = 1 OR node_id IN (${this.hiddenNodesSql()})`),
          }
        : { nodes: new Set(), tasks: new Set() }
    }
    return this.hiddenCache
  }

  /** SQL-условие «узел виден агенту» для алиаса таблицы nodes (с наследованием от предков). */
  private visN(a: string): string {
    return this.hasHidden ? `(${a}.agent_hidden = 0 AND ${a}.id NOT IN (${this.hiddenNodesSql()}))` : '1'
  }

  /** SQL-условие «задача видна агенту» для алиаса таблицы tasks (сама не скрыта и её паук не скрыт ни через кого). */
  private visT(a: string): string {
    return this.hasHidden ? `(${a}.agent_hidden = 0 AND ${a}.node_id NOT IN (${this.hiddenNodesSql()}))` : '1'
  }

  private isHiddenMention(kind: string, a: string, b?: string): boolean {
    const h = this.hidden()
    return kind === 'space' ? h.nodes.has(a) : h.nodes.has(a) || (!!b && h.tasks.has(b))
  }

  /** Заменить упоминания скрытого на HIDDEN_MENTION (название не утекает). */
  private mask(text: string): string {
    if (!text || !text.includes('@[')) return text
    return text.replace(MENTION_RE, (m, _t, kind: string, a: string, b?: string) =>
      this.isHiddenMention(kind, a, b) ? HIDDEN_MENTION : m,
    )
  }

  /**
   * Агент прислал текст целиком (замаскированный при чтении) — вернуть на место упоминания скрытого
   * из старого текста: каждое HIDDEN_MENTION по порядку заменяется исходным токеном.
   */
  private unmask(next: string, prev: string): string {
    const tokens = [...String(prev ?? '').matchAll(MENTION_RE)]
      .filter((m) => this.isHiddenMention(m[2], m[3], m[4]))
      .map((m) => m[0])
    if (!tokens.length) return next
    let i = 0
    return next.replaceAll(HIDDEN_MENTION, (m) => (i < tokens.length ? tokens[i++] : m))
  }

  private get(sql: string, ...p: (string | number | null)[]): Row | undefined {
    return this.db.prepare(sql).get(...p) as Row | undefined
  }
  private all(sql: string, ...p: (string | number | null)[]): Row[] {
    return this.db.prepare(sql).all(...p) as Row[]
  }
  private run(sql: string, ...p: (string | number | null)[]): void {
    this.db.prepare(sql).run(...p)
  }
  private nextPosition(table: 'board_columns' | 'tasks' | 'steps', where: string, param: string): number {
    const r = this.get(`SELECT COALESCE(MAX(position), 0) AS m FROM ${table} WHERE ${where} = ?`, param)
    return Number(r?.m ?? 0) + 1
  }

  // ── Поиск сущностей по id или названию ──

  /** Узел по id; для пространств — также по точному названию (без учёта регистра). */
  private nodeRow(ref: string, kind?: 'space' | 'note'): Row {
    const cols = `id, kind, title, body, color, icon, x, y, (image IS NOT NULL) AS has_image, created_at, updated_at${
      this.hasTree ? ', parent_id, role' : ''
    }`
    const byId = this.get(`SELECT ${cols} FROM nodes WHERE id = ?`, ref)
    if (byId && !this.hidden().nodes.has(byId.id as string)) {
      if (kind && byId.kind !== kind) throw new NotFound(`Узел ${ref} — это ${byId.kind}, а не ${kind}`)
      return byId
    }
    if (kind === 'space') {
      const want = low(ref.trim())
      const hits = this.all(`SELECT ${cols} FROM nodes n WHERE kind = 'space' AND ${this.visN('n')}`).filter(
        (r) => low(String(r.title).trim()) === want,
      )
      if (hits.length === 1) return hits[0]
      if (hits.length > 1) {
        const list = hits.map((h) => `${h.id} (${this.pathOf(h.id as string)})`).join('; ')
        throw new NotFound(`Несколько пространств с названием «${ref}» — укажите id: ${list}`)
      }
    }
    throw new NotFound(`${kind === 'space' ? 'Пространство' : 'Узел'} не найдено: ${ref}`)
  }

  // ── Иерархия: паутина в паутине ──

  /** Все узлы (id → id, kind, title, parent_id, role) — на один вызов инструмента. */
  private tree(): Map<string, Row> {
    if (!this.treeCache) {
      const rows = this.all(
        `SELECT id, kind, title, icon, ${this.hasTree ? 'parent_id, role' : 'NULL AS parent_id, NULL AS role'} FROM nodes`,
      )
      this.treeCache = new Map(rows.map((r) => [r.id as string, r]))
    }
    return this.treeCache
  }

  /** Читаемый путь «IT › Проекты › Spider › CRM». Скрытый предок — «🔒» (название не утекает). */
  private pathOf(id: string): string {
    const t = this.tree()
    const parts: string[] = []
    const seen = new Set<string>()
    for (let cur = t.get(id); cur && !seen.has(cur.id as string); cur = cur.parent_id ? t.get(cur.parent_id as string) : undefined) {
      seen.add(cur.id as string)
      parts.unshift(this.hidden().nodes.has(cur.id as string) ? '🔒' : String(cur.title || 'Без названия'))
    }
    return parts.join(' › ')
  }

  /** Место узла в иерархии: parentId, role, path (если схема это знает). */
  private placeOf(r: Row) {
    if (!this.hasTree) return {}
    const parentId = (r.parent_id as string | null) ?? null
    return compact({
      parentId: parentId && !this.hidden().nodes.has(parentId) ? parentId : undefined,
      role: r.kind === 'space' ? ((r.role as string) || 'section') : undefined,
      path: this.pathOf(r.id as string),
    })
  }

  private columnsOf(nodeId: string): Row[] {
    return this.all('SELECT * FROM board_columns WHERE node_id = ? ORDER BY position', nodeId)
  }

  /** Колонка пространства по id или названию; без ref — первая колонка. */
  private resolveColumn(nodeId: string, ref?: string): Row {
    const cols = this.columnsOf(nodeId)
    if (!cols.length) throw new NotFound('В пространстве нет колонок')
    if (!ref) return cols[0]
    const byId = cols.find((c) => c.id === ref)
    if (byId) return byId
    const want = low(ref.trim())
    const byTitle = cols.find((c) => low(String(c.title).trim()) === want)
    if (byTitle) return byTitle
    throw new NotFound(`Колонка «${ref}» не найдена. Есть: ${cols.map((c) => `«${c.title}»`).join(', ')}`)
  }

  private taskRow(id: string): Row {
    const r = this.get(
      `SELECT t.*, c.title AS column_title, COALESCE(c.is_done, 0) AS col_done, n.title AS space_title
         FROM tasks t
         LEFT JOIN board_columns c ON c.id = t.column_id
         LEFT JOIN nodes n ON n.id = t.node_id
        WHERE t.id = ?`,
      id,
    )
    if (!r || this.hidden().tasks.has(id)) throw new NotFound(`Задача не найдена: ${id}`)
    return r
  }

  private stepsOf(taskId: string): StepOut[] {
    return this.all('SELECT * FROM steps WHERE task_id = ? ORDER BY position', taskId).map(toStep)
  }

  private taskOut(r: Row, steps?: StepOut[], opts: { space?: boolean } = {}) {
    return compact({
      id: r.id as string,
      title: r.title as string,
      spaceId: opts.space ? (r.node_id as string) : undefined,
      space: opts.space ? ((r.space_title as string | null) ?? undefined) : undefined,
      column: (r.column_title as string | null) ?? undefined,
      columnId: opts.space ? (r.column_id as string) : undefined,
      done: Boolean(r.col_done) || undefined,
      description: this.mask(String(r.description ?? '')) || undefined,
      dueDate: (r.due_date as string | null) ?? undefined,
      remindAt: (r.remind_at as string | null) ?? undefined,
      reminded: r.remind_at ? Boolean(r.reminded) || undefined : undefined,
      priority: Number(r.priority ?? 0) || undefined,
      tags: splitTags(r.tags),
      steps,
      updatedAt: r.updated_at as string,
    })
  }

  /** Полная задача (с пространством, колонкой и шагами). */
  getTask(id: string) {
    const files = this.all('SELECT id, name, mime, size FROM attachments WHERE task_id = ? ORDER BY created_at', id).map(
      (a) => ({ id: a.id as string, name: a.name as string, mime: a.mime as string, size: fmtSize(Number(a.size)) }),
    )
    return { ...this.taskOut(this.taskRow(id), this.stepsOf(id), { space: true }), ...(files.length ? { files } : {}) }
  }

  private nodeOut(r: Row, full: boolean) {
    const body = this.mask(String(r.body ?? ''))
    return compact({
      id: r.id as string,
      kind: r.kind as string,
      title: r.title as string,
      icon: r.icon as string,
      color: r.color as string,
      body: full ? body : cut(oneLine(body), 140),
      hasImage: Boolean(r.has_image) || undefined,
      ...(full ? { x: r.x as number, y: r.y as number, updatedAt: r.updated_at as string } : {}),
    })
  }

  private stats(): Map<string, { total: number; done: number }> {
    const rows = this.all(
      `SELECT t.node_id AS id, COUNT(*) AS total, COALESCE(SUM(c.is_done), 0) AS done
         FROM tasks t JOIN board_columns c ON c.id = t.column_id
        WHERE ${this.visT('t')}
        GROUP BY t.node_id`,
    )
    return new Map(rows.map((r) => [r.id as string, { total: Number(r.total), done: Number(r.done) }]))
  }

  private links(nodeId: string) {
    return this.all(
      `SELECT n.id, n.kind, n.title FROM edges e
         JOIN nodes n ON n.id = CASE WHEN e.source = ? THEN e.target ELSE e.source END
        WHERE (e.source = ? OR e.target = ?) AND ${this.visN('n')}
        ORDER BY e.created_at`,
      nodeId,
      nodeId,
      nodeId,
    ).map((r) => ({ id: r.id as string, kind: r.kind as string, title: r.title as string }))
  }

  // ── Чтение ──

  overview() {
    const core = this.get(`SELECT id, title, body FROM nodes WHERE kind = 'core'`)
    const counts = this.get(
      `SELECT (SELECT COUNT(*) FROM nodes n WHERE kind = 'space' AND ${this.visN('n')}) AS spaces,
              (SELECT COUNT(*) FROM nodes n WHERE kind = 'note' AND ${this.visN('n')}) AS notes,
              (SELECT COUNT(*) FROM tasks t WHERE ${this.visT('t')}) AS tasks`,
    )
    return { core: core ? this.nodeOut({ ...core, kind: 'core' }, false) : null, ...counts }
  }

  listSpaces() {
    const stats = this.stats()
    const rows = this.all(
      `SELECT id, kind, title, body, color, icon, (image IS NOT NULL) AS has_image${this.hasTree ? ', parent_id, role' : ''}
         FROM nodes n WHERE kind = 'space' AND ${this.visN('n')} ORDER BY created_at`,
    ).map((r) => {
      const s = stats.get(r.id as string) ?? { total: 0, done: 0 }
      return { ...this.nodeOut(r, false), ...this.placeOf(r), tasks: s.total, done: s.done, open: s.total - s.done }
    })
    // по иерархии: «IT», «IT › Проекты», «IT › Проекты › Spider»…
    if (this.hasTree) rows.sort((a, b) => String(a.path ?? '').localeCompare(String(b.path ?? ''), 'ru'))
    return rows
  }

  /** Всё дерево видимых пространств компактно: роль, открытые задачи, разделы библиотеки, дети. */
  getTree() {
    const stats = this.stats()
    const lib = new Map<string, number>()
    if (this.hasLib) {
      for (const r of this.all('SELECT node_id, COUNT(*) AS c FROM lib_sections WHERE agent_hidden = 0 GROUP BY node_id')) {
        lib.set(r.node_id as string, Number(r.c))
      }
    }
    const rows = this.all(
      `SELECT id, title, icon${this.hasTree ? ', parent_id, role' : ''}
         FROM nodes n WHERE kind = 'space' AND ${this.visN('n')} ORDER BY created_at`,
    )
    const ids = new Set(rows.map((r) => r.id as string))
    const kids = new Map<string | null, Row[]>()
    for (const r of rows) {
      const pid = (r.parent_id as string | null) ?? null
      // ребёнок невидимого/чужого родителя в дерево не попадает
      if (pid && !ids.has(pid) && this.tree().get(pid)?.kind === 'space') continue
      const key = pid && ids.has(pid) ? pid : null
      const list = kids.get(key) ?? []
      list.push(r)
      kids.set(key, list)
    }
    type TreeOut = Record<string, unknown>
    const build = (pid: string | null, depth: number): TreeOut[] =>
      (kids.get(pid) ?? []).map((r) => {
        const s = stats.get(r.id as string)
        return compact({
          id: r.id as string,
          title: r.title as string,
          icon: r.icon as string,
          role: this.hasTree ? (r.role as string) || 'section' : undefined,
          open: s ? s.total - s.done || undefined : undefined,
          sections: lib.get(r.id as string),
          children: depth < 20 ? build(r.id as string, depth + 1) : [],
        })
      })
    return { tree: build(null, 0) }
  }

  listNotes() {
    return this.all(
      `SELECT id, kind, title, body, color, icon, (image IS NOT NULL) AS has_image
         FROM nodes n WHERE kind = 'note' AND ${this.visN('n')} ORDER BY created_at`,
    ).map((r) => ({ ...this.nodeOut(r, false), links: this.links(r.id as string).map((l) => l.title || l.id) }))
  }

  getNode(ref: string) {
    const r = this.nodeRow(ref)
    const out: Record<string, unknown> = { ...this.nodeOut(r, true), ...this.placeOf(r), links: this.links(r.id as string) }
    if (r.kind === 'space') out.stats = this.stats().get(r.id as string) ?? { total: 0, done: 0 }
    return out
  }

  getSpace(ref: string, opts: { brief?: boolean; hideDone?: boolean } = {}) {
    const node = this.nodeRow(ref, 'space')
    const nodeId = node.id as string
    const stepsByTask = new Map<string, StepOut[]>()
    if (!opts.brief) {
      for (const s of this.all(
        `SELECT s.* FROM steps s JOIN tasks t ON t.id = s.task_id
          WHERE t.node_id = ? AND ${this.visT('t')} ORDER BY s.position`,
        nodeId,
      )) {
        const list = stepsByTask.get(s.task_id as string) ?? []
        list.push(toStep(s))
        stepsByTask.set(s.task_id as string, list)
      }
    }
    const tasks = this.all(`SELECT * FROM tasks t WHERE t.node_id = ? AND ${this.visT('t')} ORDER BY t.position`, nodeId)
    const columns = this.columnsOf(nodeId).map((c) => {
      const isDone = Boolean(c.is_done)
      const own = tasks.filter((t) => t.column_id === c.id)
      const list = opts.hideDone && isDone ? [] : own
      return compact({
        id: c.id as string,
        title: c.title as string,
        isDone: isDone || undefined,
        count: own.length,
        tasks: list.map((t) => {
          if (opts.brief) {
            return compact({
              id: t.id as string,
              title: t.title as string,
              dueDate: (t.due_date as string | null) ?? undefined,
              priority: Number(t.priority ?? 0) || undefined,
              tags: splitTags(t.tags),
            })
          }
          const { updatedAt: _u, ...rest } = this.taskOut(t, stepsByTask.get(t.id as string))
          return rest
        }),
      })
    })
    const space: Record<string, unknown> = { ...this.nodeOut(node, true), ...this.placeOf(node) }
    if (this.hasTree) {
      const children = this.all(
        `SELECT id, title, role FROM nodes n WHERE parent_id = ? AND kind = 'space' AND ${this.visN('n')} ORDER BY created_at`,
        nodeId,
      ).map((c) => ({ id: c.id as string, title: c.title as string, role: (c.role as string) || 'section' }))
      if (children.length) space.children = children
    }
    if (this.hasLib) {
      const sections = this.librarySections(nodeId).map((x) => `${x.title} (${x.blocks})`)
      if (sections.length) space.library = sections
    }
    return { space, columns }
  }

  search(query: string, limit = 30) {
    const terms = low(oneLine(query)).split(' ').filter(Boolean)
    if (!terms.length) return []
    /** 0 — название начинается с запроса, 1 — все слова в названии, 2 — где-то в тексте, -1 — нет. */
    const rank = (title: string, rest: string) => {
      const t = low(title)
      const all = t + '\n' + low(rest)
      if (!terms.every((x) => all.includes(x))) return -1
      const inTitle = terms.every((x) => t.includes(x))
      return inTitle && t.startsWith(terms[0]) ? 0 : inTitle ? 1 : 2
    }
    const snippet = (text: string) => {
      const t = oneLine(text)
      const l = low(t)
      const at = Math.min(...terms.map((x) => l.indexOf(x)).filter((i) => i >= 0), Infinity)
      if (!Number.isFinite(at) || t.length <= 100) return cut(t, 100)
      const start = Math.max(0, at - 30)
      return (start > 0 ? '…' : '') + cut(t.slice(start), 100)
    }

    type Hit = { rank: number; done: boolean; updatedAt: string; out: Record<string, unknown> }
    const hits: Hit[] = []
    const nodes = this.all(`SELECT id, kind, title, body, updated_at FROM nodes n WHERE ${this.visN('n')}`)
    const titleOf = new Map(nodes.map((n) => [n.id as string, n.title as string]))
    for (const n of nodes) {
      const body = plain(this.mask(String(n.body ?? '')))
      const r = rank(String(n.title ?? ''), body)
      if (r < 0) continue
      hits.push({
        rank: r,
        done: false,
        updatedAt: String(n.updated_at),
        out: compact({ type: n.kind as string, id: n.id as string, title: n.title as string, snippet: snippet(body) }),
      })
    }
    const tasks = this.all(
      `SELECT t.id, t.node_id, t.title, t.description, t.tags, t.due_date, t.updated_at,
              COALESCE(c.is_done, 0) AS is_done, c.title AS column_title,
              (SELECT group_concat(s.title, ' ') FROM steps s WHERE s.task_id = t.id) AS steps
         FROM tasks t LEFT JOIN board_columns c ON c.id = t.column_id
        WHERE ${this.visT('t')}`,
    )
    for (const t of tasks) {
      const description = plain(this.mask(String(t.description ?? '')))
      const r = rank(String(t.title), [description, String(t.tags ?? '').replace(/,/g, ' '), String(t.steps ?? '')].join('\n'))
      if (r < 0) continue
      hits.push({
        rank: r,
        done: Boolean(t.is_done),
        updatedAt: String(t.updated_at),
        out: compact({
          type: 'task',
          id: t.id as string,
          spaceId: t.node_id as string,
          space: titleOf.get(t.node_id as string),
          column: (t.column_title as string | null) ?? undefined,
          title: t.title as string,
          done: Boolean(t.is_done) || undefined,
          dueDate: (t.due_date as string | null) ?? undefined,
          snippet: r === 2 ? snippet(description) : undefined,
        }),
      })
    }
    if (this.hasLib) {
      const blocks = this.all(
        `SELECT b.id, b.type, b.text, b.url, b.updated_at, s.id AS section_id, s.title AS section_title, n.id AS node_id, n.title AS node_title
           FROM lib_blocks b
           JOIN lib_sections s ON s.id = b.section_id
           JOIN nodes n ON n.id = s.node_id
          WHERE b.type <> 'secret' AND b.text NOT LIKE 'enc1:%' AND b.url NOT LIKE 'enc1:%' AND b.data NOT LIKE 'enc1:%' AND s.agent_hidden = 0 AND s.title NOT LIKE 'enc1:%' AND ${this.visN('n')}`,
      )
      for (const b of blocks) {
        const text = plain(this.mask([String(b.text ?? ''), String(b.url ?? '')].join(' ')))
        const r = rank(String(b.section_title ?? ''), text)
        if (r < 0) continue
        hits.push({
          rank: Math.max(r, 1),
          done: false,
          updatedAt: String(b.updated_at),
          out: compact({
            type: 'library',
            spaceId: b.node_id as string,
            space: b.node_title as string,
            sectionId: b.section_id as string,
            section: b.section_title as string,
            blockId: b.id as string,
            snippet: snippet(text),
          }),
        })
      }
    }
    hits.sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(a.done) - Number(b.done) ||
        (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0),
    )
    return hits.slice(0, limit).map((h) => h.out)
  }

  calendarRange(from: string, to: string, includeOverdue: boolean) {
    const sql = `SELECT t.*, n.title AS space_title, c.title AS column_title, COALESCE(c.is_done, 0) AS col_done
                   FROM tasks t
                   JOIN nodes n ON n.id = t.node_id
                   LEFT JOIN board_columns c ON c.id = t.column_id
                  WHERE t.due_date IS NOT NULL AND t.due_date BETWEEN ? AND ? AND ${this.visT('t')}
                  ORDER BY t.due_date, col_done, t.priority DESC, t.position`
    const brief = (r: Row) => {
      const { updatedAt: _u, ...rest } = this.taskOut(r, undefined, { space: true })
      delete rest.columnId
      return rest
    }
    const tasks = this.all(sql, from, to).map(brief)
    const marks = this.all('SELECT * FROM day_marks WHERE date BETWEEN ? AND ? ORDER BY date', from, to).map((m) =>
      compact({ date: m.date as string, important: Boolean(m.important) || undefined, note: m.note as string }),
    )
    const out: Record<string, unknown> = { from, to, today: localDate(), tasks, marks }
    if (this.hasEvents) {
      out.events = this.all(
        `SELECT e.*, n.title AS space_title FROM events e LEFT JOIN nodes n ON n.id = e.node_id
          WHERE e.date BETWEEN ? AND ? AND (e.node_id IS NULL OR (n.id IS NOT NULL AND ${this.visN('n')}))
          ORDER BY e.date, COALESCE(e.time, ''), e.created_at`,
        from,
        to,
      ).map((e) => this.eventOut(e))
    }
    if (includeOverdue) {
      out.overdue = this.all(sql, '0000-01-01', addDays(localDate(), -1))
        .filter((r) => !r.col_done)
        .map(brief)
    }
    return out
  }

  listReminders() {
    const since = localStamp(new Date(Date.now() - 3 * 24 * 3600_000))
    return {
      now: localStamp(),
      reminders: this.all(
        `SELECT t.id, t.node_id, t.title, t.remind_at, t.reminded, t.due_date, n.title AS space_title
           FROM tasks t LEFT JOIN nodes n ON n.id = t.node_id
          WHERE t.remind_at IS NOT NULL AND t.remind_at <> ''
            AND (t.reminded = 0 OR t.remind_at >= ?) AND ${this.visT('t')}
          ORDER BY t.remind_at`,
        since,
      ).map((r) =>
        compact({
          taskId: r.id as string,
          spaceId: r.node_id as string,
          space: (r.space_title as string | null) ?? undefined,
          title: r.title as string,
          remindAt: r.remind_at as string,
          shown: Boolean(r.reminded) || undefined,
          dueDate: (r.due_date as string | null) ?? undefined,
        }),
      ),
    }
  }

  // ── Узлы ──

  /** Место для нового ребёнка паука: левый верхний угол относительно родителя (как в программе). */
  private childSpot(kind: 'space' | 'note', parentId: string): XY | null {
    const get = (id: string): LayoutNode | undefined => {
      const r = this.get('SELECT id, kind, x, y, parent_id FROM nodes WHERE id = ?', id)
      return r ? { id: r.id as string, kind: r.kind as string, x: Number(r.x), y: Number(r.y), parentId: (r.parent_id as string | null) ?? null } : undefined
    }
    const parent = get(parentId)
    if (!parent) return null
    const coreRow = this.get(`SELECT id FROM nodes WHERE kind = 'core' AND parent_id IS NULL`)
    const core = coreRow ? get(coreRow.id as string) : undefined
    const ps = sizeOfKind(parent.kind)
    const taken = this.all('SELECT kind, x, y FROM nodes WHERE parent_id = ?', parentId).map((r) =>
      childOffset({ x: Number(r.x), y: Number(r.y) }, ps, sizeOfKind(r.kind as string)),
    )
    return freeChildPos(outwardOf(parent, get, core), taken, ps, sizeOfKind(kind))
  }

  /** Свободное место на паутине: центр новой карточки (как «+ Пространство» в программе — на кольце вокруг центра). */
  private freeSpot(kind: 'space' | 'note', near?: Row, parentId: string | null = null): XY {
    // соседи — только узлы той же паутины (во вложенной — дети того же паука; центр — как у главной)
    const nodes = this.hasTree
      ? this.all(
          `SELECT id, kind, x, y FROM nodes WHERE kind = 'core' OR parent_id IS ?`,
          parentId,
        )
      : this.all('SELECT id, kind, x, y FROM nodes')
    const center = (r: Row): XY => {
      const s = SIZE[r.kind as string] ?? SIZE.note
      return { x: Number(r.x) + s.w / 2, y: Number(r.y) + s.h / 2 }
    }
    const coreRow = nodes.find((n) => n.kind === 'core')
    const c = coreRow ? center(coreRow) : { x: 95, y: 95 }
    const others = nodes.map((n) => ({ p: center(n), r: CLEARANCE[n.kind as string] ?? 100 }))
    const mine = CLEARANCE[kind]
    /** Насколько точка свободна: минимальный зазор до соседей (больше — лучше). */
    const room = (q: XY) =>
      others.length ? Math.min(...others.map((o) => Math.hypot(o.p.x - q.x, o.p.y - q.y) - o.r - mine)) : 1e4

    let best: XY | null = null
    let bestRoom = -Infinity
    const consider = (q: XY, bonus = 0) => {
      const v = room(q) + bonus
      if (v > bestRoom + 1) {
        bestRoom = v
        best = q
      }
    }

    if (near) {
      // заметка рядом со своим узлом — снаружи от центра
      const p = center(near)
      const out = Math.atan2(p.y - c.y, p.x - c.x)
      const R = near.kind === 'core' ? webRing(0) : 260
      for (let k = 0; k < 24; k++) {
        const a = out + (k * Math.PI * 2) / 24
        const q = { x: p.x + Math.cos(a) * R, y: p.y + Math.sin(a) * R }
        const outward = near.kind === 'core' ? 0 : Math.cos(a - out) * 40 // небольшой приоритет «наружу»
        consider(q, outward)
      }
    } else {
      // кольца паутины: пространства — с первого, заметки — со второго; берём первое кольцо, где есть место
      for (let ring = kind === 'space' ? 0 : 1; ring < 8; ring++) {
        const R = webRing(ring)
        const steps = 36 + ring * 12
        for (let k = 0; k < steps; k++) {
          const a = -Math.PI / 2 + (k * Math.PI * 2) / steps
          consider({ x: c.x + Math.cos(a) * R, y: c.y + Math.sin(a) * R })
        }
        if (bestRoom >= 40) break
      }
    }
    return best ?? { x: c.x, y: c.y - webRing(0) }
  }

  private insertNode(input: {
    kind: 'space' | 'note'
    title: string
    body: string
    color: string
    icon: string
    near?: Row
    parentId?: string | null
    role?: string
  }): string {
    const id = randomUUID()
    const t = now()
    const s = SIZE[input.kind]
    const parentId = input.parentId ?? null
    // ребёнок паука — веером вокруг родителя (координаты относительно него, как на карте программы)
    const spot = parentId && this.hasTree ? this.childSpot(input.kind, parentId) : null
    const p = spot ? null : this.freeSpot(input.kind, input.near, parentId)
    const x = spot ? spot.x : Math.round(p!.x - s.w / 2)
    const y = spot ? spot.y : Math.round(p!.y - s.h / 2)
    if (this.hasTree) {
      this.run(
        `INSERT INTO nodes (id, kind, title, body, color, icon, x, y, parent_id, role, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        input.kind,
        input.title,
        input.body,
        input.color,
        input.icon,
        x,
        y,
        parentId,
        input.role ?? 'section',
        t,
        t,
      )
    } else {
      this.run(
        `INSERT INTO nodes (id, kind, title, body, color, icon, x, y, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        input.kind,
        input.title,
        input.body,
        input.color,
        input.icon,
        x,
        y,
        t,
        t,
      )
    }
    return id
  }

  createSpace(input: {
    title: string
    body?: string
    color?: string
    icon?: string
    parent?: string
    role?: 'section' | 'project' | 'module'
  }) {
    const id = writeTx(this.db, () => {
      let parent: Row | undefined
      if (input.parent) {
        if (!this.hasTree) throw new Error('Вложенные паутины появятся после обновления программы Spider (откройте программу).')
        parent = this.nodeRow(input.parent, 'space')
      }
      // роль по умолчанию — как в программе: в проекте — модуль, иначе — раздел
      const role = input.role ?? (parent?.role === 'project' ? 'module' : 'section')
      const icons: Record<string, string> = DEFAULT_ROLE_ICON
      const id = this.insertNode({
        kind: 'space',
        title: input.title,
        body: input.body ?? '',
        color: input.color ?? '#a78bfa',
        icon: input.icon ?? icons[role] ?? DEFAULT_ROLE_ICON.section,
        parentId: (parent?.id as string | undefined) ?? null,
        role,
      })
      // колонки по умолчанию — как DEFAULT_COLUMNS в src/main/repo.ts
      const cols = [
        { title: 'Новые', color: '#94a3b8', done: 0 },
        { title: 'В работе', color: '#60a5fa', done: 0 },
        { title: 'На проверке', color: '#f59e0b', done: 0 },
        { title: 'Готово', color: '#34d399', done: 1 },
      ]
      cols.forEach((c, i) =>
        this.run(
          'INSERT INTO board_columns (id, node_id, title, color, is_done, position) VALUES (?, ?, ?, ?, ?, ?)',
          randomUUID(),
          id,
          c.title,
          c.color,
          c.done,
          i + 1,
        ),
      )
      return id
    })
    return this.getSpace(id, { brief: true })
  }

  createNote(input: { title?: string; body: string; color?: string; linkTo?: string }) {
    const id = writeTx(this.db, () => {
      const near = input.linkTo ? this.nodeRow(input.linkTo) : undefined
      const id = this.insertNode({
        kind: 'note',
        title: input.title ?? '',
        body: input.body,
        color: input.color ?? '#fbbf24',
        icon: '',
        near,
        parentId: near && this.hasTree ? ((near.parent_id as string | null) ?? null) : null,
      })
      if (near) {
        // нить: от точки узла, обращённой к заметке, к противоположной точке заметки
        const a = this.get('SELECT x, y, kind FROM nodes WHERE id = ?', near.id as string)!
        const b = this.get('SELECT x, y FROM nodes WHERE id = ?', id)!
        const sa = SIZE[a.kind as string] ?? SIZE.note
        const dx = Number(b.x) + SIZE.note.w / 2 - (Number(a.x) + sa.w / 2)
        const dy = Number(b.y) + SIZE.note.h / 2 - (Number(a.y) + sa.h / 2)
        const [sh, th] = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? ['r', 'l'] : ['l', 'r']) : dy > 0 ? ['b', 't'] : ['t', 'b']
        this.run(
          `INSERT INTO edges (id, source, target, source_handle, target_handle, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
          randomUUID(),
          near.id as string,
          id,
          sh,
          th,
          now(),
        )
      }
      return id
    })
    return this.getNode(id)
  }

  updateNode(ref: string, patch: { title?: string; body?: string; color?: string; icon?: string }) {
    const node = this.nodeRow(ref)
    const sets: string[] = []
    const values: string[] = []
    for (const key of ['title', 'body', 'color', 'icon'] as const) {
      if (patch[key] === undefined) continue
      sets.push(`${key} = ?`)
      values.push(key === 'body' ? this.unmask(patch.body!, String(node.body ?? '')) : patch[key])
    }
    if (sets.length) {
      this.run(`UPDATE nodes SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...values, now(), node.id as string)
    }
    return this.getNode(node.id as string)
  }

  // ── Задачи ──

  createTask(input: {
    space: string
    title: string
    column?: string
    description?: string
    dueDate?: string
    remindAt?: string
    priority?: number
    tags?: string[]
    steps?: string[]
  }) {
    const id = writeTx(this.db, () => {
      const node = this.nodeRow(input.space, 'space')
      const col = this.resolveColumn(node.id as string, input.column)
      const id = randomUUID()
      const t = now()
      this.run(
        `INSERT INTO tasks (id, node_id, column_id, title, description, due_date, remind_at, reminded, priority, tags,
                            position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
        id,
        node.id as string,
        col.id as string,
        input.title,
        input.description ?? '',
        input.dueDate ?? null,
        input.remindAt ?? null,
        input.priority ?? 0,
        joinTags(input.tags ?? []),
        this.nextPosition('tasks', 'column_id', col.id as string),
        t,
        t,
      )
      input.steps?.forEach((s, i) => {
        if (s.trim()) {
          this.run('INSERT INTO steps (id, task_id, title, done, position) VALUES (?, ?, ?, 0, ?)', randomUUID(), id, s.trim(), i + 1)
        }
      })
      return id
    })
    return this.getTask(id)
  }

  updateTask(
    id: string,
    patch: {
      title?: string
      description?: string
      appendDescription?: string
      dueDate?: string | null
      remindAt?: string | null
      priority?: number
      tags?: string[]
    },
  ) {
    writeTx(this.db, () => {
      const cur = this.taskRow(id)
      const sets: string[] = []
      const values: (string | number | null)[] = []
      const set = (col: string, v: string | number | null) => {
        sets.push(`${col} = ?`)
        values.push(v)
      }
      if (patch.title !== undefined) set('title', patch.title)
      if (patch.description !== undefined || patch.appendDescription !== undefined) {
        let d =
          patch.description !== undefined
            ? this.unmask(patch.description, String(cur.description ?? ''))
            : String(cur.description ?? '')
        if (patch.appendDescription) d = d ? `${d.replace(/\s+$/, '')}\n\n${patch.appendDescription}` : patch.appendDescription
        set('description', d)
      }
      if (patch.dueDate !== undefined) set('due_date', patch.dueDate)
      if (patch.remindAt !== undefined) {
        set('remind_at', patch.remindAt)
        set('reminded', 0) // новое время → показать напоминание снова (как tasks.update)
      }
      if (patch.priority !== undefined) set('priority', patch.priority)
      if (patch.tags !== undefined) set('tags', joinTags(patch.tags))
      if (sets.length) this.run(`UPDATE tasks SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...values, now(), id)
    })
    return this.getTask(id)
  }

  /** Переместить задачу в колонку своего пространства. position — 1-based место в колонке (по умолчанию — в конец). */
  moveTask(id: string, columnRef: string, position?: number) {
    writeTx(this.db, () => {
      const cur = this.taskRow(id)
      const col = this.resolveColumn(cur.node_id as string, columnRef)
      this.place(id, col.id as string, position)
    })
    return this.getTask(id)
  }

  completeTask(id: string) {
    writeTx(this.db, () => {
      const cur = this.taskRow(id)
      const done = this.columnsOf(cur.node_id as string).find((c) => c.is_done)
      if (!done) throw new NotFound('В этом пространстве нет колонки «готово» (is_done)')
      if (done.id !== cur.column_id) this.place(id, done.id as string)
    })
    return this.getTask(id)
  }

  /** Как tasks.move: сменить колонку и перенумеровать порядок задач в ней. */
  private place(id: string, columnId: string, position?: number) {
    const ids = this.all('SELECT id FROM tasks WHERE column_id = ? AND id <> ? ORDER BY position', columnId, id).map(
      (r) => r.id as string,
    )
    const at = position === undefined ? ids.length : Math.max(0, Math.min(ids.length, Math.floor(position) - 1))
    ids.splice(at, 0, id)
    this.run('UPDATE tasks SET column_id = ?, updated_at = ? WHERE id = ?', columnId, now(), id)
    const st = this.db.prepare('UPDATE tasks SET position = ? WHERE id = ? AND column_id = ?')
    ids.forEach((tid, i) => st.run(i + 1, tid, columnId))
  }

  deleteTask(id: string) {
    const cur = this.taskOut(this.taskRow(id), undefined, { space: true })
    this.run('DELETE FROM tasks WHERE id = ?', id)
    return { deleted: true, task: { id: cur.id, title: cur.title, space: cur.space } }
  }

  // ── Шаги ──

  addStep(taskId: string, title: string) {
    writeTx(this.db, () => {
      this.taskRow(taskId)
      this.run(
        'INSERT INTO steps (id, task_id, title, done, position) VALUES (?, ?, ?, 0, ?)',
        randomUUID(),
        taskId,
        title,
        this.nextPosition('steps', 'task_id', taskId),
      )
      this.run('UPDATE tasks SET updated_at = ? WHERE id = ?', now(), taskId)
    })
    return this.getTask(taskId)
  }

  toggleStep(stepId: string, done?: boolean) {
    const s = this.get('SELECT * FROM steps WHERE id = ?', stepId)
    if (!s || this.hidden().tasks.has(s.task_id as string)) throw new NotFound(`Шаг не найден: ${stepId}`)
    const next = done ?? !s.done
    this.run('UPDATE steps SET done = ? WHERE id = ?', next ? 1 : 0, stepId)
    const steps = this.stepsOf(s.task_id as string)
    return {
      step: toStep({ ...s, done: next }),
      taskId: s.task_id as string,
      allStepsDone: steps.length > 0 && steps.every((x) => x.done),
    }
  }

  // ── Календарь ──

  setDayMark(date: string, patch: { important?: boolean; note?: string }) {
    return writeTx(this.db, () => {
      const cur = this.get('SELECT * FROM day_marks WHERE date = ?', date)
      const important = patch.important ?? Boolean(cur?.important)
      const note = patch.note ?? String(cur?.note ?? '')
      if (!important && note.trim() === '') {
        this.run('DELETE FROM day_marks WHERE date = ?', date)
        return { date, important: false, note: '', removed: true }
      }
      this.run(
        `INSERT INTO day_marks (date, important, note, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(date) DO UPDATE SET important = excluded.important, note = excluded.note,
                                         updated_at = excluded.updated_at`,
        date,
        important ? 1 : 0,
        note,
        now(),
      )
      return { date, important, note }
    })
  }

  // ── Свои дела в календаре (events) ──

  private eventOut(e: Row) {
    return compact({
      id: e.id as string,
      title: e.title as string,
      date: e.date as string,
      time: (e.time as string | null) || undefined,
      note: this.mask(String(e.note ?? '')) || undefined,
      remindAt: (e.remind_at as string | null) || undefined,
      done: Boolean(e.done) || undefined,
      spaceId: (e.node_id as string | null) ?? undefined,
      space: (e.space_title as string | null) ?? undefined,
    })
  }

  createEvent(input: { title: string; date: string; time?: string; note?: string; remindAt?: string; space?: string }) {
    if (!this.hasEvents) throw new Error('Свои дела появятся после обновления программы Spider (откройте программу).')
    if (!isRealDate(input.date)) throw new Error(`Неверная дата: «${input.date}» (нужно YYYY-MM-DD)`)
    if (input.remindAt && !isRealDate(input.remindAt.slice(0, 10))) {
      throw new Error(`Неверное время напоминания: «${input.remindAt}»`)
    }
    const title = input.title.trim()
    if (!title) throw new Error('У дела должно быть название')
    const node = input.space ? this.nodeRow(input.space, 'space') : undefined
    const id = randomUUID()
    const t = now()
    this.run(
      `INSERT INTO events (id, node_id, title, date, time, note, remind_at, reminded, done, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      id,
      (node?.id as string | undefined) ?? null,
      title,
      input.date,
      input.time || null,
      input.note ?? '',
      input.remindAt || null,
      t,
      t,
    )
    const r = this.get('SELECT e.*, n.title AS space_title FROM events e LEFT JOIN nodes n ON n.id = e.node_id WHERE e.id = ?', id)!
    return this.eventOut(r)
  }

  // ── Библиотека (разделы + блоки) ──
  // Подстраховка: поля вида enc1:… (шифр) агенту не отдаются никогда.
  // Агент видит разделы с agent_hidden = 0 у видимых ему пространств. Секреты (type='secret') не отдаются НИКОГДА:
  // ни значение, ни название, ни сам факт (не входят в счётчики и поиск). Пишет агент только heading/text/link
  // (author='agent') и меняет только свои блоки.

  private libGuard(): void {
    if (!this.hasLib) throw new Error('Библиотека появится после обновления программы Spider (откройте программу).')
  }

  /** Видимые разделы пространства + число видимых блоков (без секретов). */
  private librarySections(nodeId: string) {
    return this.all(
      `SELECT s.id, s.title, s.icon, s.updated_at,
              (SELECT COUNT(*) FROM lib_blocks b WHERE b.section_id = s.id AND b.type <> 'secret' AND b.text NOT LIKE 'enc1:%' AND b.url NOT LIKE 'enc1:%' AND b.data NOT LIKE 'enc1:%') AS blocks
         FROM lib_sections s
        WHERE s.node_id = ? AND s.agent_hidden = 0 AND s.title NOT LIKE 'enc1:%'
        ORDER BY s.position, s.created_at`,
      nodeId,
    ).map((r) =>
      compact({
        id: r.id as string,
        title: r.title as string,
        builtin: BUILTIN_SECTIONS[r.icon as string],
        blocks: Number(r.blocks),
        updatedAt: r.updated_at as string,
      }),
    ) as { id: string; title: string; builtin?: string; blocks: number; updatedAt: string }[]
  }

  /** Раздел пространства по id или названию (без учёта регистра) — только видимые; нет — undefined. */
  private findSection(nodeId: string, ref: string): Row | undefined {
    const rows = this.all(
      `SELECT * FROM lib_sections WHERE node_id = ? AND agent_hidden = 0 AND title NOT LIKE 'enc1:%' ORDER BY position, created_at`,
      nodeId,
    )
    const byId = rows.find((r) => r.id === ref)
    if (byId) return byId
    const want = low(ref.trim())
    const hits = rows.filter((r) => low(String(r.title).trim()) === want)
    if (hits.length > 1) throw new NotFound(`Несколько разделов «${ref}» — укажите id: ${hits.map((h) => h.id).join(', ')}`)
    return hits[0]
  }

  private sectionMissing(nodeId: string, ref: string): NotFound {
    const have = this.librarySections(nodeId).map((x) => `«${x.title}»`)
    return new NotFound(`Раздел библиотеки не найден: ${ref}.${have.length ? ` Есть: ${have.join(', ')}` : ' Библиотека пустая.'}`)
  }

  listLibrary(spaceRef: string) {
    this.libGuard()
    const node = this.nodeRow(spaceRef, 'space')
    return {
      space: compact({ id: node.id as string, title: node.title as string, ...this.placeOf(node) }),
      sections: this.librarySections(node.id as string),
    }
  }

  /** Библиотека как читаемый текст (markdown) с id разделов и блоков — для правки. */
  readLibrary(spaceRef: string, sectionRef?: string): string {
    this.libGuard()
    const node = this.nodeRow(spaceRef, 'space')
    const nodeId = node.id as string
    let sections: Row[]
    if (sectionRef) {
      const one = this.findSection(nodeId, sectionRef)
      if (!one) throw this.sectionMissing(nodeId, sectionRef)
      sections = [one]
    } else {
      sections = this.all(
        `SELECT * FROM lib_sections WHERE node_id = ? AND agent_hidden = 0 AND title NOT LIKE 'enc1:%' ORDER BY position, created_at`,
        nodeId,
      )
    }
    const where = this.hasTree ? this.pathOf(nodeId) : String(node.title)
    const out: string[] = [`# Библиотека: ${where}`, `(пространство ${nodeId})`]
    if (!sections.length) out.push('', 'Библиотека пустая. Добавить: write_library.')
    for (const sec of sections) {
      out.push('', `## ${sec.title as string}`, `<!-- раздел ${sec.id as string} -->`)
      const blocks = this.all(
        `SELECT b.*, a.name AS att_name, a.mime AS att_mime, a.size AS att_size
           FROM lib_blocks b LEFT JOIN attachments a ON a.id = b.data AND b.type IN ('image', 'file')
          WHERE b.section_id = ? AND b.type <> 'secret' AND b.text NOT LIKE 'enc1:%' AND b.url NOT LIKE 'enc1:%' AND b.data NOT LIKE 'enc1:%'
          ORDER BY b.position, b.created_at`,
        sec.id as string,
      )
      if (!blocks.length) out.push('(пусто)')
      for (const b of blocks) {
        const by = b.author === 'agent' ? ', автор: агент' : ''
        out.push('', `<!-- блок ${b.id as string} · ${b.type as string}${by} -->`)
        const text = this.mask(String(b.text ?? ''))
        const url = String(b.url ?? '')
        switch (b.type) {
          case 'heading':
            out.push(`### ${text}`)
            break
          case 'text':
            out.push(text || '(пустой текст)')
            break
          case 'link':
            out.push(url ? (text ? `[${text}](${url})` : url) : text || '(пустая ссылка)')
            break
          case 'image':
          case 'file': {
            const kind = b.type === 'image' ? 'картинка' : 'файл'
            const name = b.att_name ? String(b.att_name) : 'файл удалён'
            const meta = b.att_name ? ` (${String(b.att_mime)}, ${fmtSize(Number(b.att_size))})` : ''
            out.push(`[${kind}: ${name}${meta}${text ? ` — ${text}` : ''}]`)
            break
          }
        }
      }
    }
    return out.join('\n')
  }

  private blockOut(b: Row) {
    return compact({
      id: b.id as string,
      sectionId: b.section_id as string,
      type: b.type as string,
      text: this.mask(String(b.text ?? '')),
      url: String(b.url ?? ''),
      author: b.author as string,
      updatedAt: b.updated_at as string,
    })
  }

  writeLibrary(input: {
    space: string
    section: string
    blocks: { type: 'heading' | 'text' | 'link'; text?: string; url?: string }[]
    afterBlock?: string
  }) {
    this.libGuard()
    if (!input.blocks.length) throw new Error('Нет блоков для записи')
    for (const b of input.blocks) {
      if (!AGENT_BLOCKS.has(b.type)) throw new Error(`Агент может писать только блоки heading, text, link — не «${b.type}»`)
      if (b.type === 'link' && !String(b.url ?? '').trim()) throw new Error('У блока link должен быть url')
      if (b.type !== 'link' && !String(b.text ?? '').trim()) throw new Error(`У блока ${b.type} должен быть text`)
    }
    return writeTx(this.db, () => {
      const node = this.nodeRow(input.space, 'space')
      const nodeId = node.id as string
      let sec = this.findSection(nodeId, input.section)
      let created = false
      const t = now()
      if (!sec) {
        const title = input.section.trim().slice(0, 200)
        if (!title) throw new Error('Укажите раздел: id или название')
        if (UUID_RE.test(title)) throw this.sectionMissing(nodeId, title) // это id, а не название — не создаём «раздел-uuid»
        const id = randomUUID()
        // встроенный раздел модуля («Схема базы данных», «Дизайн»), которого ещё нет (модуль не открывали в программе) —
        // создаём именно встроенным (icon) и в начале, иначе программа потом добавит второй такой же
        const builtinIcon =
          node.role === 'module'
            ? Object.keys(BUILTIN_SECTIONS).find((icon) => BUILTIN_SECTIONS[icon] === low(title))
            : undefined
        const useBuiltin =
          builtinIcon && !this.get('SELECT 1 AS x FROM lib_sections WHERE node_id = ? AND icon = ?', nodeId, builtinIcon)
        const m = useBuiltin
          ? this.get('SELECT COALESCE(MIN(position), 1) - 1 AS m FROM lib_sections WHERE node_id = ?', nodeId)
          : this.get('SELECT COALESCE(MAX(position), 0) + 1 AS m FROM lib_sections WHERE node_id = ?', nodeId)
        this.run(
          `INSERT INTO lib_sections (id, node_id, title, icon, position, agent_hidden, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
          id,
          nodeId,
          useBuiltin && builtinIcon ? BUILTIN_TITLES[builtinIcon] : title,
          useBuiltin && builtinIcon ? builtinIcon : '',
          Number(m?.m ?? 1),
          t,
          t,
        )
        sec = this.get('SELECT * FROM lib_sections WHERE id = ?', id)!
        created = true
      }
      const sectionId = sec.id as string
      // место: после after_block (между ним и следующим) или в конец
      let pos: number
      let next: number | null = null
      if (input.afterBlock) {
        const after = this.get(
          `SELECT position FROM lib_blocks WHERE id = ? AND section_id = ? AND type <> 'secret'`,
          input.afterBlock,
          sectionId,
        )
        if (!after) throw new NotFound(`Блок ${input.afterBlock} не найден в разделе «${sec.title as string}»`)
        pos = Number(after.position)
        const n = this.get('SELECT MIN(position) AS p FROM lib_blocks WHERE section_id = ? AND position > ?', sectionId, pos)
        next = n?.p === null || n?.p === undefined ? null : Number(n.p)
      } else {
        const m = this.get('SELECT COALESCE(MAX(position), 0) AS m FROM lib_blocks WHERE section_id = ?', sectionId)
        pos = Number(m?.m ?? 0)
      }
      const step = next === null ? 1 : (next - pos) / (input.blocks.length + 1)
      const ids: string[] = []
      for (const b of input.blocks) {
        pos += step
        const id = randomUUID()
        this.run(
          `INSERT INTO lib_blocks (id, section_id, type, text, url, data, position, author, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, '', ?, 'agent', ?, ?)`,
          id,
          sectionId,
          b.type,
          String(b.text ?? ''),
          String(b.url ?? '').trim(),
          pos,
          t,
          t,
        )
        ids.push(id)
      }
      this.run('UPDATE lib_sections SET updated_at = ? WHERE id = ?', t, sectionId)
      return {
        space: compact({ id: nodeId, title: node.title as string }),
        section: compact({ id: sectionId, title: sec.title as string, created: created || undefined }),
        blocks: ids.map((id) => this.blockOut(this.get('SELECT * FROM lib_blocks WHERE id = ?', id)!)),
      }
    })
  }

  updateLibraryBlock(
    blockId: string,
    patch: { type?: 'heading' | 'text' | 'link'; text?: string; appendText?: string; url?: string },
  ) {
    this.libGuard()
    return writeTx(this.db, () => {
      const b = this.get(
        `SELECT b.*, s.agent_hidden AS sec_hidden, s.node_id
           FROM lib_blocks b JOIN lib_sections s ON s.id = b.section_id
          WHERE b.id = ?`,
        blockId,
      )
      // секреты, скрытые разделы и пространства — для агента не существуют
      if (!b || b.type === 'secret' || Number(b.sec_hidden) || this.hidden().nodes.has(b.node_id as string)) {
        throw new NotFound(`Блок библиотеки не найден: ${blockId}`)
      }
      if (b.author !== 'agent') {
        throw new Error(
          'Это блок пользователя — агентам можно менять только свои блоки (автор: агент). Добавьте рядом новый блок через write_library (after_block).',
        )
      }
      if (!AGENT_BLOCKS.has(String(b.type))) throw new Error(`Блок типа ${b.type as string} агент менять не может`)
      const sets: string[] = []
      const values: string[] = []
      const set = (col: string, v: string) => {
        sets.push(`${col} = ?`)
        values.push(v)
      }
      if (patch.type !== undefined) set('type', patch.type)
      if (patch.text !== undefined || patch.appendText !== undefined) {
        let text = patch.text !== undefined ? this.unmask(patch.text, String(b.text ?? '')) : String(b.text ?? '')
        if (patch.appendText) text = text ? `${text.replace(/\s+$/, '')}\n\n${patch.appendText}` : patch.appendText
        set('text', text)
      }
      if (patch.url !== undefined) set('url', patch.url.trim())
      const type = patch.type ?? String(b.type)
      const nextUrl = patch.url !== undefined ? patch.url.trim() : String(b.url ?? '')
      if (type === 'link' && !nextUrl) throw new Error('У блока link должен быть url')
      if (sets.length) {
        const t = now()
        this.run(`UPDATE lib_blocks SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...values, t, blockId)
        this.run('UPDATE lib_sections SET updated_at = ? WHERE id = ?', t, b.section_id as string)
      }
      return this.blockOut(this.get('SELECT * FROM lib_blocks WHERE id = ?', blockId)!)
    })
  }

  // ── Файлы от агента ──

  /**
   * Прикрепить файлы (фото, видео, документы…) туда, где агент работает:
   *  - task — к задаче;
   *  - space (модуль / база данных) — в раздел библиотеки section (по умолчанию «Файлы»; нет такого — создаётся):
   *    картинки — блоком «картинка», остальное — блоком «файл», с пометкой «агент»;
   *  - space (раздел / проект) — во вкладку «Файлы» паука.
   * Источник: paths — пути к файлам на диске (копируются), files — содержимое base64 (для небольших файлов).
   */
  attachFiles(input: {
    paths?: string[]
    files?: { name: string; base64: string }[]
    task?: string
    space?: string
    section?: string
    caption?: string
  }) {
    if (!this.filesDir) throw new Error('Папка файлов программы не найдена — прикреплять файлы нельзя.')
    const sources: { name: string; size: number; write: (target: string) => void }[] = []
    for (const p of input.paths ?? []) {
      const src = resolve(String(p))
      let st
      try {
        st = statSync(src)
      } catch {
        throw new NotFound(`Файл не найден: ${src}`)
      }
      if (!st.isFile()) throw new Error(`«${src}» — не файл (папку прикрепить нельзя — укажите сами файлы)`)
      if (st.size > MAX_AGENT_FILE) throw new Error(`«${basename(src)}» больше ${fmtSize(MAX_AGENT_FILE)}`)
      sources.push({ name: basename(src), size: st.size, write: (t) => copyFileSync(src, t) })
    }
    for (const f of input.files ?? []) {
      const data = Buffer.from(String(f.base64 ?? '').replace(/^data:[^,]*,/, ''), 'base64')
      if (!data.length) throw new Error(`Пустой файл «${f.name}»`)
      if (data.length > MAX_AGENT_BASE64) {
        throw new Error(`«${f.name}» больше ${fmtSize(MAX_AGENT_BASE64)} — передайте путь к файлу (paths)`)
      }
      sources.push({ name: String(f.name ?? ''), size: data.length, write: (t) => writeFileSync(t, data) })
    }
    if (!sources.length) throw new Error('Нет файлов: укажите paths (пути на диске) или files (base64)')
    if (sources.length > 20) throw new Error('Не больше 20 файлов за раз')

    // куда
    type Target =
      | { kind: 'task'; taskId: string; label: string }
      | { kind: 'library'; nodeId: string; section: string; label: string }
      | { kind: 'node'; nodeId: string; label: string }
    let target: Target
    let note: string | undefined
    if (input.task) {
      if (input.space) throw new Error('Укажите что-то одно: task или space')
      const t = this.taskRow(input.task)
      target = { kind: 'task', taskId: t.id as string, label: `задача «${t.title as string}»` }
    } else if (input.space) {
      const node = this.nodeRow(input.space, 'space')
      const role = this.hasTree ? String(node.role || 'section') : 'section'
      const where = this.hasTree ? this.pathOf(node.id as string) : String(node.title)
      if ((role === 'module' || role === 'database') && this.hasLib) {
        const section = String(input.section ?? '').trim() || 'Файлы'
        target = { kind: 'library', nodeId: node.id as string, section, label: `${where} › библиотека › «${section}»` }
      } else {
        if (input.section) note = 'У разделов и проектов нет библиотеки — файлы во вкладке «Файлы» паука.'
        target = { kind: 'node', nodeId: node.id as string, label: `${where} › Файлы` }
      }
    } else {
      throw new Error('Куда прикрепить: task (id задачи) или space (пространство)')
    }

    // сначала копируем файлы в папку программы, потом одной транзакцией записываем в базу
    mkdirSync(this.filesDir, { recursive: true })
    const made: { id: string; file: string; name: string; mime: string; size: number }[] = []
    try {
      for (const src of sources) {
        const id = randomUUID()
        const name = cleanFileName(src.name)
        const mime = mimeOf(name)
        const file = `${id}${safeExt(name) || MIME_EXT[mime] || ''}`
        const path = join(this.filesDir, file)
        try {
          src.write(`${path}.part`)
          renameSync(`${path}.part`, path)
        } catch (err) {
          rmSync(`${path}.part`, { force: true })
          throw new Error(`Не удалось сохранить «${name}»: ${err instanceof Error ? err.message : String(err)}`)
        }
        made.push({ id, file, name, mime, size: statSync(path).size })
      }
      return writeTx(this.db, () => {
        const t = now()
        let sectionOut: { id: string; title: string; created?: boolean } | undefined
        let sectionId: string | null = null
        if (target.kind === 'library') {
          const found = this.findSection(target.nodeId, target.section)
          if (found) {
            sectionId = found.id as string
            sectionOut = { id: sectionId, title: found.title as string }
          } else {
            if (UUID_RE.test(target.section)) throw this.sectionMissing(target.nodeId, target.section)
            sectionId = randomUUID()
            const title = target.section.slice(0, 200)
            const m = this.get('SELECT COALESCE(MAX(position), 0) + 1 AS m FROM lib_sections WHERE node_id = ?', target.nodeId)
            this.run(
              `INSERT INTO lib_sections (id, node_id, title, icon, position, agent_hidden, created_at, updated_at)
               VALUES (?, ?, ?, '', ?, 0, ?, ?)`,
              sectionId,
              target.nodeId,
              title,
              Number(m?.m ?? 1),
              t,
              t,
            )
            sectionOut = { id: sectionId, title, created: true }
          }
        }
        let pos = sectionId
          ? Number(this.get('SELECT COALESCE(MAX(position), 0) AS m FROM lib_blocks WHERE section_id = ?', sectionId)?.m ?? 0)
          : 0
        const out = []
        for (const f of made) {
          this.run(
            `INSERT INTO attachments (id, task_id, node_id, name, mime, size, file, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            f.id,
            target.kind === 'task' ? target.taskId : null,
            target.kind === 'task' ? null : target.nodeId,
            f.name,
            f.mime,
            f.size,
            f.file,
            t,
          )
          let blockId: string | undefined
          if (sectionId) {
            blockId = randomUUID()
            pos += 1
            this.run(
              `INSERT INTO lib_blocks (id, section_id, type, text, url, data, position, author, created_at, updated_at)
               VALUES (?, ?, ?, ?, '', ?, ?, 'agent', ?, ?)`,
              blockId,
              sectionId,
              f.mime.startsWith('image/') ? 'image' : 'file',
              String(input.caption ?? '').trim().slice(0, 2000),
              f.id,
              pos,
              t,
              t,
            )
          }
          out.push(compact({ id: f.id, name: f.name, mime: f.mime, size: fmtSize(f.size), blockId }))
        }
        if (target.kind === 'task') this.run('UPDATE tasks SET updated_at = ? WHERE id = ?', t, target.taskId)
        if (sectionId) this.run('UPDATE lib_sections SET updated_at = ? WHERE id = ?', t, sectionId)
        return compact({ attachedTo: target.label, section: sectionOut, files: out, note })
      })
    } catch (err) {
      for (const f of made) rmSync(join(this.filesDir, f.file), { force: true })
      throw err
    }
  }
}

/** Файл от агента по пути — не больше 2 ГБ; base64 — не больше 25 МБ (иначе пусть передаст путь). */
const MAX_AGENT_FILE = 2 * 1024 * 1024 * 1024
const MAX_AGENT_BASE64 = 25 * 1024 * 1024

/** Имя файла для показа: без пути и управляющих символов. */
function cleanFileName(name: string): string {
  const n = basename(String(name).replace(/\\/g, '/')).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200)
  return n || 'файл'
}

/** Блоки, которые агент может писать и менять. */
const AGENT_BLOCKS = new Set(['heading', 'text', 'link'])
/** Встроенные разделы модуля (по icon) — см. src/main/features/library.ts. */
const BUILTIN_SECTIONS: Record<string, string> = { 'db-schema': 'схема базы данных', design: 'дизайн' }
/** Названия встроенных разделов как в программе (src/main/features/library.ts). */
const BUILTIN_TITLES: Record<string, string> = { 'db-schema': 'Схема базы данных', design: 'Дизайн' }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isRealDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3])
}

function fmtSize(n: number): string {
  if (!Number.isFinite(n)) return '?'
  if (n < 1024) return `${n} Б`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} КБ`
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return localDate(new Date(y, m - 1, d + n))
}
