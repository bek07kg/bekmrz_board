/**
 * Разбор схем баз данных в единую модель «таблицы + связи» — для ER-диаграммы.
 * Понимает SQL DDL (PostgreSQL / MySQL / SQLite / SQL Server), DBML, Prisma и JSON-описания схем.
 *
 * Модуль чистый (без React и DOM) — его можно проверять обычным Node.
 */

export type SchemaFormat = 'sql' | 'dbml' | 'prisma' | 'json'

export interface SchemaColumn {
  name: string
  type: string
  pk: boolean
  fk: boolean
  notNull: boolean
  unique: boolean
  note?: string
}

export interface SchemaTable {
  /** Ключ для связей: имя в нижнем регистре, схема public/dbo/main опускается. */
  key: string
  /** Имя для показа. */
  name: string
  columns: SchemaColumn[]
  note?: string
}

export type Cardinality = 'one-to-one' | 'many-to-one' | 'one-to-many' | 'many-to-many'

/** Связь: from — таблица с внешним ключом («многие»), to — на которую ссылаются («один»). */
export interface SchemaRelation {
  from: string
  fromColumns: string[]
  to: string
  toColumns: string[]
  kind: Cardinality
}

export interface SchemaModel {
  format: SchemaFormat
  tables: SchemaTable[]
  relations: SchemaRelation[]
  /** Что не удалось связать (ссылки на неизвестные таблицы и т. п.). */
  warnings: string[]
}

// ── Общее ──────────────────────────────────────────────────

const DEFAULT_SCHEMAS = new Set(['public', 'dbo', 'main'])

function keyOf(parts: string[]): string {
  const p = parts.map((x) => x.toLowerCase())
  if (p.length > 1 && DEFAULT_SCHEMAS.has(p[0])) p.shift()
  return p.join('.')
}

function displayOf(parts: string[]): string {
  const p = [...parts]
  if (p.length > 1 && DEFAULT_SCHEMAS.has(p[0].toLowerCase())) p.shift()
  return p.join('.')
}

/** Строитель модели: таблицы, отложенные связи и их разрешение. */
class Builder {
  tables = new Map<string, SchemaTable>()
  pending: { from: string[]; fromColumns: string[]; to: string[]; toColumns: string[]; kind?: Cardinality }[] = []
  warnings: string[] = []
  aliases = new Map<string, string>()

  table(parts: string[]): SchemaTable {
    const key = keyOf(parts)
    let t = this.tables.get(key)
    if (!t) {
      t = { key, name: displayOf(parts), columns: [] }
      this.tables.set(key, t)
    }
    return t
  }

  find(parts: string[]): SchemaTable | undefined {
    const key = keyOf(parts)
    const alias = this.aliases.get(key)
    const hit = this.tables.get(alias ?? key)
    if (hit) return hit
    // ссылка без схемы (или с другой схемой) — ищем по голому имени, если оно однозначно
    const bare = parts[parts.length - 1].toLowerCase()
    const same = [...this.tables.values()].filter((t) => t.key.split('.').pop() === bare)
    return same.length === 1 ? same[0] : undefined
  }

  column(t: SchemaTable, name: string): SchemaColumn | undefined {
    const n = name.toLowerCase()
    return t.columns.find((c) => c.name.toLowerCase() === n)
  }

  markPk(t: SchemaTable, cols: string[]): void {
    for (const c of cols) {
      const col = this.column(t, c)
      if (col) {
        col.pk = true
        col.notNull = true
      }
    }
  }

  markUnique(t: SchemaTable, cols: string[]): void {
    if (cols.length !== 1) return
    const col = this.column(t, cols[0])
    if (col) col.unique = true
  }

  build(format: SchemaFormat): SchemaModel {
    const relations: SchemaRelation[] = []
    const seen = new Set<string>()
    for (const p of this.pending) {
      const from = this.find(p.from)
      const to = this.find(p.to)
      if (!from || !to) {
        this.warnings.push(`Связь ${p.from.join('.')} → ${p.to.join('.')}: таблица не найдена`)
        continue
      }
      let toColumns = p.toColumns
      if (!toColumns.length) {
        toColumns = to.columns.filter((c) => c.pk).map((c) => c.name)
        if (!toColumns.length && this.column(to, 'id')) toColumns = ['id']
      }
      for (const c of p.fromColumns) {
        const col = this.column(from, c)
        if (col) col.fk = true
      }
      let kind = p.kind
      if (!kind) {
        const fromCols = p.fromColumns.map((c) => this.column(from, c))
        const pkCols = from.columns.filter((c) => c.pk)
        const isPk =
          fromCols.length > 0 && fromCols.every((c) => c?.pk) && pkCols.length === fromCols.length
        const isUnique = fromCols.length === 1 && !!fromCols[0]?.unique
        kind = isPk || isUnique ? 'one-to-one' : 'many-to-one'
      }
      const rel: SchemaRelation = {
        from: from.key,
        fromColumns: p.fromColumns.map((c) => this.column(from, c)?.name ?? c),
        to: to.key,
        toColumns: toColumns.map((c) => this.column(to, c)?.name ?? c),
        kind,
      }
      const sig = `${rel.from}|${rel.fromColumns.join(',').toLowerCase()}|${rel.to}|${rel.toColumns.join(',').toLowerCase()}`
      if (seen.has(sig)) continue
      seen.add(sig)
      relations.push(rel)
    }
    return { format, tables: [...this.tables.values()], relations, warnings: this.warnings }
  }
}

const isIdentChar = (c: string) => /[\p{L}\p{N}_$]/u.test(c)

/** Прочитать идентификатор (возможно с точками: schema.table) начиная с pos. */
function readQualified(s: string, pos: number): { parts: string[]; end: number } | null {
  const parts: string[] = []
  let i = pos
  while (i < s.length && /\s/.test(s[i])) i++
  for (;;) {
    const c = s[i]
    let part: string | null = null
    if (c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c
      let j = i + 1
      let buf = ''
      while (j < s.length) {
        if (s[j] === close) {
          if (close !== ']' && s[j + 1] === close) {
            buf += close
            j += 2
            continue
          }
          break
        }
        buf += s[j++]
      }
      part = buf
      i = j + 1
    } else {
      let j = i
      while (j < s.length && isIdentChar(s[j])) j++
      if (j > i) {
        part = s.slice(i, j)
        i = j
      }
    }
    if (part === null) break
    parts.push(part)
    // точка-разделитель (пробелы вокруг допустимы)
    let k = i
    while (k < s.length && s[k] === ' ') k++
    if (s[k] === '.' && s[k + 1] !== '(') {
      i = k + 1
      while (i < s.length && s[i] === ' ') i++
      continue
    }
    break
  }
  return parts.length ? { parts, end: i } : null
}

/** Конец строки в кавычках, начинающейся в pos (pos указывает на кавычку). */
function quoteEnd(s: string, pos: number, q: string, backslash: boolean): number {
  let i = pos + 1
  while (i < s.length) {
    const c = s[i]
    if (backslash && c === '\\') {
      i += 2
      continue
    }
    if (c === q) {
      if (s[i + 1] === q) {
        i += 2
        continue
      }
      return i + 1
    }
    i++
  }
  return s.length
}

/** Индекс закрывающей скобки для открывающей в pos (учитывая кавычки). */
function matchParen(s: string, pos: number, open = '(', close = ')'): number {
  let depth = 0
  for (let i = pos; i < s.length; i++) {
    const c = s[i]
    if (c === "'" || c === '"' || c === '`') {
      i = quoteEnd(s, i, c, c === "'") - 1
      continue
    }
    if (c === open) depth++
    else if (c === close) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** Разделить по запятым верхнего уровня (вне скобок и кавычек). */
function splitTop(s: string, sep = ','): string[] {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === "'" || c === '"' || c === '`') {
      i = quoteEnd(s, i, c, c === "'") - 1
      continue
    }
    if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') depth--
    else if (c === sep && depth === 0) {
      out.push(s.slice(start, i))
      start = i + 1
    }
  }
  out.push(s.slice(start))
  return out.map((x) => x.trim()).filter(Boolean)
}

/** Список колонок «(a, "b", [c] ASC)» → имена. */
function identList(inner: string): string[] {
  return splitTop(inner)
    .map((x) => readQualified(x, 0)?.parts.pop() ?? '')
    .filter(Boolean)
}

/** Заменить строки в одинарных кавычках на '' — чтобы ключевые слова внутри DEFAULT 'x' не мешали. */
const blankStrings = (s: string) => s.replace(/'(?:[^'\\]|\\.|'')*'/g, (m) => `'${' '.repeat(m.length - 2)}'`)

// ── SQL ────────────────────────────────────────────────────

/** Разбить SQL на операторы, убрав комментарии (учитывает строки и $$-тела функций). */
export function sqlStatements(src: string): string[] {
  const text = src.replace(/^[ \t]*GO[ \t]*;?[ \t]*$/gim, ';')
  const out: string[] = []
  let cur = ''
  const n = text.length
  let i = 0
  while (i < n) {
    const c = text[i]
    const d = text[i + 1]
    if (c === '-' && d === '-') {
      const e = text.indexOf('\n', i)
      i = e < 0 ? n : e
      continue
    }
    if (c === '/' && d === '*') {
      const e = text.indexOf('*/', i + 2)
      i = e < 0 ? n : e + 2
      cur += ' '
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const j = quoteEnd(text, i, c, c === "'")
      cur += text.slice(i, j)
      i = j
      continue
    }
    if (c === '$') {
      const m = /^\$([A-Za-z_]\w*)?\$/.exec(text.slice(i, i + 64))
      if (m) {
        const e = text.indexOf(m[0], i + m[0].length)
        const j = e < 0 ? n : e + m[0].length
        cur += text.slice(i, j)
        i = j
        continue
      }
    }
    if (c === ';') {
      if (cur.trim()) out.push(cur.trim())
      cur = ''
      i++
      continue
    }
    cur += c
    i++
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

const COLUMN_STOP =
  /\b(not\s+null|null|primary\s+key|references|default|unique|check|constraint|auto_increment|autoincrement|identity|generated|collate|comment|on\s+update|character\s+set|charset|as\s*\()/i

const TABLE_CONSTRAINT =
  /^(?:constraint\s+(?:"[^"]*"|`[^`]*`|\[[^\]]*\]|\S+)\s+)?(primary\s+key|foreign\s+key|unique|check|exclude|period)\b/i
const INDEX_ITEM = /^(?:(?:unique|fulltext|spatial)\s+)?(?:key|index)\b(?:\s+(?:"[^"]*"|`[^`]*`|[\w$]+))?\s*(?:using\s+\w+\s*)?\(/i

function parseSqlColumn(b: Builder, t: SchemaTable, def: string): void {
  const id = readQualified(def, 0)
  if (!id) return
  const name = id.parts[id.parts.length - 1]
  const rest = def.slice(id.end)
  const clean = blankStrings(rest)
  // тип — до первого ключевого слова ограничения (вне скобок)
  let typeEnd = rest.length
  const stop = COLUMN_STOP.exec(clean)
  if (stop) {
    // не резать внутри скобок типа: numeric(10, 2)
    let depth = 0
    for (let i = 0; i < stop.index; i++) {
      if (clean[i] === '(') depth++
      else if (clean[i] === ')') depth--
    }
    if (depth === 0) typeEnd = stop.index
  }
  const type = rest.slice(0, typeEnd).replace(/\s+/g, ' ').trim()
  const col: SchemaColumn = {
    name,
    type,
    pk: /\bprimary\s+key\b/i.test(clean),
    fk: false,
    notNull: /\bnot\s+null\b/i.test(clean),
    unique: /\bunique\b/i.test(clean),
  }
  if (col.pk) col.notNull = true
  const comment = /\bcomment\s+'((?:[^'\\]|\\.|'')*)'/i.exec(rest)
  if (comment) col.note = comment[1].replace(/''/g, "'")
  const existing = b.column(t, name)
  if (existing) Object.assign(existing, col)
  else t.columns.push(col)

  const ref = /\breferences\s+/i.exec(clean)
  if (ref) {
    const target = readQualified(clean, ref.index + ref[0].length)
    if (target) {
      let toColumns: string[] = []
      const after = clean.slice(target.end).trimStart()
      if (after.startsWith('(')) {
        const close = matchParen(after, 0)
        if (close > 0) toColumns = identList(after.slice(1, close))
      }
      b.pending.push({ from: tableParts(t), fromColumns: [name], to: target.parts, toColumns })
    }
  }
}

/** Части имени таблицы по её ключу (для отложенных связей). */
const tableParts = (t: SchemaTable) => t.key.split('.')

/** FOREIGN KEY (a, b) REFERENCES t (x, y) — внутри CREATE TABLE или ALTER TABLE. */
function parseForeignKey(b: Builder, t: SchemaTable, item: string): void {
  const m = /foreign\s+key\s*(?:(?:"[^"]*"|`[^`]*`|[\w$]+)\s*)?\(/i.exec(item)
  if (!m) return
  const open = m.index + m[0].length - 1
  const close = matchParen(item, open)
  if (close < 0) return
  const fromColumns = identList(item.slice(open + 1, close))
  const ref = /^\s*references\s+/i.exec(item.slice(close + 1))
  if (!ref) return
  const pos = close + 1 + ref[0].length
  const target = readQualified(item, pos)
  if (!target) return
  let toColumns: string[] = []
  const after = item.slice(target.end).trimStart()
  if (after.startsWith('(')) {
    const c2 = matchParen(after, 0)
    if (c2 > 0) toColumns = identList(after.slice(1, c2))
  }
  b.pending.push({ from: tableParts(t), fromColumns, to: target.parts, toColumns })
}

function parenColumns(item: string, after: RegExp): string[] {
  const m = after.exec(item)
  if (!m) return []
  const open = item.indexOf('(', m.index + m[0].length - 1)
  if (open < 0) return []
  const close = matchParen(item, open)
  return close > 0 ? identList(item.slice(open + 1, close)) : []
}

function parseTableItem(b: Builder, t: SchemaTable, item: string): void {
  const con = TABLE_CONSTRAINT.exec(item)
  if (con) {
    const what = con[1].toLowerCase().replace(/\s+/g, ' ')
    if (what === 'primary key') b.markPk(t, parenColumns(item, /primary\s+key\b[^(]*/i))
    else if (what === 'foreign key') parseForeignKey(b, t, item)
    else if (what === 'unique') b.markUnique(t, parenColumns(item, /unique\b[^(]*/i))
    return
  }
  if (INDEX_ITEM.test(item)) {
    if (/^unique\b/i.test(item)) b.markUnique(t, parenColumns(item, /(?:key|index)\b[^(]*/i))
    return
  }
  if (/^(like|period\s+for)\b/i.test(item)) return
  parseSqlColumn(b, t, item)
}

const CREATE_TABLE =
  /^create\s+(?:or\s+replace\s+)?(?:(?:global|local)\s+)?(?:(?:temp|temporary|unlogged|transient)\s+)?table\s+(?:if\s+not\s+exists\s+)?/i
const ALTER_TABLE = /^alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:if\s+exists\s+)?/i
const CREATE_INDEX = /^create\s+unique\s+(?:clustered\s+|nonclustered\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?(?:\S+\s+)?on\s+(?:only\s+)?/i

export function parseSql(src: string): SchemaModel {
  const b = new Builder()
  for (const st of sqlStatements(src)) {
    const create = CREATE_TABLE.exec(st)
    if (create) {
      const id = readQualified(st, create[0].length)
      if (!id) continue
      const rest = st.slice(id.end).trimStart()
      if (!rest.startsWith('(')) continue // CREATE TABLE … AS SELECT / PARTITION OF
      const close = matchParen(rest, 0)
      if (close < 0) continue
      const t = b.table(id.parts)
      for (const item of splitTop(rest.slice(1, close))) parseTableItem(b, t, item)
      continue
    }
    const alter = ALTER_TABLE.exec(st)
    if (alter) {
      const id = readQualified(st, alter[0].length)
      if (!id) continue
      const t = b.find(id.parts)
      if (!t) continue
      for (const raw of splitTop(st.slice(id.end))) {
        const action = raw.replace(/^with\s+(?:no)?check\s+/i, '')
        const add = /^add\s+/i.exec(action)
        if (!add) continue
        let body = action.slice(add[0].length)
        if (/^column\s+/i.test(body)) {
          body = body.replace(/^column\s+(?:if\s+not\s+exists\s+)?/i, '')
          parseSqlColumn(b, t, body)
        } else if (TABLE_CONSTRAINT.test(body) || INDEX_ITEM.test(body)) {
          parseTableItem(b, t, body)
        } else if (!/^(index|key|fulltext|spatial)\b/i.test(body)) {
          parseSqlColumn(b, t, body)
        }
      }
      continue
    }
    const idx = CREATE_INDEX.exec(st)
    if (idx) {
      const id = readQualified(st, idx[0].length)
      const t = id && b.find(id.parts)
      if (t && id) {
        const after = st.slice(id.end)
        const open = after.indexOf('(')
        const close = open >= 0 ? matchParen(after, open) : -1
        if (close > 0) b.markUnique(t, identList(after.slice(open + 1, close)))
      }
    }
  }
  return b.build('sql')
}

// ── DBML ───────────────────────────────────────────────────

/** Убрать комментарии // и /* *\/ вне строк ('…', "…", `…`, '''…'''). */
function stripCComments(src: string, hash = false): string {
  let out = ''
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (src.startsWith("'''", i)) {
      const e = src.indexOf("'''", i + 3)
      const j = e < 0 ? n : e + 3
      out += src.slice(i, j)
      i = j
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const j = quoteEnd(src, i, c, true)
      out += src.slice(i, j)
      i = j
      continue
    }
    if ((c === '/' && src[i + 1] === '/') || (hash && c === '#')) {
      const e = src.indexOf('\n', i)
      i = e < 0 ? n : e
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2)
      i = e < 0 ? n : e + 2
      out += ' '
      continue
    }
    out += c
    i++
  }
  return out
}

/** Логические строки блока: перевод строки внутри [..], (..), '…' не разрывает строку. */
function logicalLines(body: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (body.startsWith("'''", i)) {
      const e = body.indexOf("'''", i + 3)
      const j = e < 0 ? body.length : e + 3
      cur += body.slice(i, j)
      i = j - 1
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const j = quoteEnd(body, i, c, true)
      cur += body.slice(i, j)
      i = j - 1
      continue
    }
    if (c === '[' || c === '(') depth++
    else if (c === ']' || c === ')') depth = Math.max(0, depth - 1)
    if (c === '{') {
      // вложенный блок (indexes { … }, Note { … }) — одной «строкой»
      const close = matchParen(body, i, '{', '}')
      const j = close < 0 ? body.length : close + 1
      cur += body.slice(i, j)
      i = j - 1
      continue
    }
    if (c === '\n' && depth === 0) {
      if (cur.trim()) out.push(cur.trim())
      cur = ''
      continue
    }
    cur += c
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

const unquote = (s: string) => {
  const t = s.trim()
  if (t.startsWith("'''") && t.endsWith("'''") && t.length >= 6) return t.slice(3, -3).trim()
  if (/^(['"`]).*\1$/s.test(t)) return t.slice(1, -1)
  return t
}

/** Последние [настройки] строки → { до, настройки }. */
function trailingSettings(line: string): { head: string; settings: string[] } {
  const t = line.trimEnd()
  if (!t.endsWith(']')) return { head: t, settings: [] }
  // ищем парную открывающую скобку с конца
  let depth = 0
  for (let i = t.length - 1; i >= 0; i--) {
    const c = t[i]
    if (c === ']') depth++
    else if (c === '[') {
      depth--
      if (depth === 0) {
        // «int[]» — это тип-массив, не настройки
        if (t.slice(i, i + 2) === '[]') return { head: t, settings: [] }
        return { head: t.slice(0, i).trimEnd(), settings: splitTop(t.slice(i + 1, t.length - 1)) }
      }
    } else if (c === "'" && depth > 0) {
      // пропустить строку в кавычках, идя назад
      let j = i - 1
      while (j >= 0 && t[j] !== "'") j--
      i = j
    }
  }
  return { head: t, settings: [] }
}

interface DbmlEnd {
  table: string[]
  columns: string[]
}

function dbmlEndpoint(s: string): DbmlEnd | null {
  const t = s.trim()
  const comp = /\.\s*\(([^)]*)\)\s*$/.exec(t)
  if (comp) {
    const id = readQualified(t.slice(0, comp.index), 0)
    if (!id) return null
    return { table: id.parts, columns: identList(comp[1]) }
  }
  const id = readQualified(t, 0)
  if (!id || id.parts.length < 2) return null
  const columns = [id.parts.pop() as string]
  return { table: id.parts, columns }
}

/** «a.b > c.d» → связь (с учётом направления). */
function dbmlRef(b: Builder, expr: string, implicitFrom?: DbmlEnd): void {
  const { head } = trailingSettings(expr)
  let op = ''
  let at = -1
  for (let i = 0; i < head.length; i++) {
    const c = head[i]
    if (c === '"' || c === '`' || c === "'") {
      i = quoteEnd(head, i, c, false) - 1
      continue
    }
    if (head.startsWith('<>', i)) {
      op = '<>'
      at = i
      break
    }
    if (c === '<' || c === '>' || c === '-') {
      op = c
      at = i
      break
    }
  }
  if (!op) return
  const leftText = head.slice(0, at).trim()
  const rightText = head.slice(at + op.length).trim()
  const left = implicitFrom && !leftText ? implicitFrom : dbmlEndpoint(leftText)
  const right = dbmlEndpoint(rightText)
  if (!left || !right) return
  if (op === '>') b.pending.push({ from: left.table, fromColumns: left.columns, to: right.table, toColumns: right.columns })
  else if (op === '<') b.pending.push({ from: right.table, fromColumns: right.columns, to: left.table, toColumns: left.columns })
  else if (op === '-')
    b.pending.push({ from: left.table, fromColumns: left.columns, to: right.table, toColumns: right.columns, kind: 'one-to-one' })
  else
    b.pending.push({ from: left.table, fromColumns: left.columns, to: right.table, toColumns: right.columns, kind: 'many-to-many' })
}

function parseDbmlTable(b: Builder, header: string, body: string): void {
  const { head } = trailingSettings(header)
  const m = /^(.*?)(?:\s+as\s+("[^"]*"|[\w$]+))?\s*$/is.exec(head.trim())
  const id = m && readQualified(m[1], 0)
  if (!id) return
  const t = b.table(id.parts)
  if (m?.[2]) b.aliases.set(unquote(m[2]).toLowerCase(), t.key)
  for (const line of logicalLines(body)) {
    const block = /^(indexes|note|checks|records)\s*\{/i.exec(line)
    if (block) {
      if (block[1].toLowerCase() === 'indexes') {
        const inner = line.slice(line.indexOf('{') + 1, line.lastIndexOf('}'))
        for (const il of logicalLines(inner)) {
          const { head: ih, settings } = trailingSettings(il)
          const flags = settings.map((x) => x.toLowerCase().trim())
          const cols = ih.trim().startsWith('(') ? identList(ih.trim().slice(1, ih.trim().lastIndexOf(')'))) : identList(ih)
          if (flags.includes('pk') || flags.includes('primary key')) b.markPk(t, cols)
          else if (flags.includes('unique')) b.markUnique(t, cols)
        }
      } else if (block[1].toLowerCase() === 'note') {
        t.note = unquote(line.slice(line.indexOf('{') + 1, line.lastIndexOf('}')))
      }
      continue
    }
    const note = /^note\s*:\s*(.*)$/is.exec(line)
    if (note) {
      t.note = unquote(note[1])
      continue
    }
    if (line.startsWith('~')) continue // подключение TablePartial
    const name = readQualified(line, 0)
    if (!name) continue
    const colName = name.parts[name.parts.length - 1]
    const { head: ch, settings } = trailingSettings(line.slice(name.end))
    const typeMatch = /^\s*("[^"]*"|[\w.$]+(?:\s*\([^)]*\))?(?:\[\])*)/.exec(ch)
    const type = typeMatch ? unquote(typeMatch[1]) : ch.trim()
    const col: SchemaColumn = { name: colName, type, pk: false, fk: false, notNull: false, unique: false }
    for (const raw of settings) {
      const s = raw.trim()
      const low = s.toLowerCase()
      if (low === 'pk' || low === 'primary key') col.pk = col.notNull = true
      else if (low === 'not null') col.notNull = true
      else if (low === 'unique') col.unique = true
      else if (low.startsWith('note:')) col.note = unquote(s.slice(5))
      else if (low.startsWith('ref:')) dbmlRef(b, s.slice(4), { table: id.parts, columns: [colName] })
    }
    t.columns.push(col)
  }
}

/** Пропустить блок/строку верхнего уровня, вернуть позицию после него. */
function skipTop(s: string, pos: number): number {
  const nl = s.indexOf('\n', pos)
  const brace = s.indexOf('{', pos)
  if (brace >= 0 && (nl < 0 || brace < nl)) {
    const close = matchParen(s, brace, '{', '}')
    return close < 0 ? s.length : close + 1
  }
  return nl < 0 ? s.length : nl + 1
}

export function parseDbml(src: string): SchemaModel {
  const b = new Builder()
  const s = stripCComments(src)
  const refs: string[] = []
  let i = 0
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++
    if (i >= s.length) break
    const word = /^[A-Za-z_]+/.exec(s.slice(i, i + 32))?.[0] ?? ''
    const kw = word.toLowerCase()
    if (kw === 'table') {
      const open = findTop(s, i + word.length, '{')
      if (open < 0) break
      const close = matchParen(s, open, '{', '}')
      const end = close < 0 ? s.length : close
      parseDbmlTable(b, s.slice(i + word.length, open), s.slice(open + 1, end))
      i = end + 1
    } else if (kw === 'ref') {
      // Ref [имя]: a > b   или   Ref [имя] { a > b … }
      let j = i + word.length
      while (j < s.length && s[j] !== ':' && s[j] !== '{' && s[j] !== '\n') j++
      if (s[j] === ':') {
        const nl = s.indexOf('\n', j)
        const end = nl < 0 ? s.length : nl
        refs.push(s.slice(j + 1, end))
        i = end + 1
      } else if (s[j] === '{') {
        const close = matchParen(s, j, '{', '}')
        const end = close < 0 ? s.length : close
        refs.push(...logicalLines(s.slice(j + 1, end)))
        i = end + 1
      } else i = j + 1
    } else {
      i = skipTop(s, i)
    }
  }
  for (const r of refs) dbmlRef(b, r)
  return b.build('dbml')
}

/** Найти символ на верхнем уровне (вне кавычек и [настроек]). */
function findTop(s: string, pos: number, ch: string): number {
  let depth = 0
  for (let i = pos; i < s.length; i++) {
    const c = s[i]
    if (c === "'" || c === '"' || c === '`') {
      i = quoteEnd(s, i, c, true) - 1
      continue
    }
    if (c === '[') depth++
    else if (c === ']') depth--
    else if (c === ch && depth <= 0) return i
  }
  return -1
}

// ── Prisma ─────────────────────────────────────────────────

const PRISMA_SCALARS = new Set([
  'string',
  'int',
  'bigint',
  'float',
  'decimal',
  'boolean',
  'datetime',
  'json',
  'bytes',
])

/** Аргументы атрибута: @relation(fields: [a], references: [b]) → { fields: 'a', references: 'b' }. */
function attrArg(attr: string, name: string): string[] {
  const m = new RegExp(`\\b${name}\\s*:\\s*\\[([^\\]]*)\\]`).exec(attr)
  return m ? identList(m[1]) : []
}

/** Найти атрибут вида @name(...) и вернуть его полный текст. */
function findAttr(rest: string, name: string): string | null {
  const re = new RegExp(`@${name}\\b`)
  const m = re.exec(rest)
  if (!m) return null
  const after = m.index + m[0].length
  if (rest[after] !== '(') return rest.slice(m.index, after)
  const close = matchParen(rest, after)
  return rest.slice(m.index, close < 0 ? rest.length : close + 1)
}

export function parsePrisma(src: string): SchemaModel {
  const b = new Builder()
  const s = stripCComments(src)
  const blocks: { kind: string; name: string; body: string }[] = []
  const re = /\b(model|view|enum|type|datasource|generator)\s+(\w+)\s*\{/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    const open = m.index + m[0].length - 1
    const close = matchParen(s, open, '{', '}')
    const end = close < 0 ? s.length : close
    blocks.push({ kind: m[1], name: m[2], body: s.slice(open + 1, end) })
    re.lastIndex = end + 1
  }
  const models = new Map(blocks.filter((x) => x.kind === 'model' || x.kind === 'view').map((x) => [x.name, x]))
  const enums = new Set(blocks.filter((x) => x.kind === 'enum').map((x) => x.name))
  const types = new Set(blocks.filter((x) => x.kind === 'type').map((x) => x.name))
  // неявные many-to-many: списки в обе стороны без fields
  const lists: { model: string; target: string; relName: string }[] = []

  for (const blk of models.values()) {
    const t = b.table([blk.name])
    for (const raw of blk.body.split('\n')) {
      const line = raw.trim()
      if (!line) continue
      if (line.startsWith('@@')) {
        const id = /^@@id\s*\(\s*(?:fields\s*:\s*)?\[([^\]]*)\]/.exec(line)
        if (id) b.markPk(t, identList(id[1]))
        const un = /^@@unique\s*\(\s*(?:fields\s*:\s*)?\[([^\]]*)\]/.exec(line)
        if (un) b.markUnique(t, identList(un[1]))
        continue
      }
      const f = /^(\w+)\s+(Unsupported\("[^"]*"\)|[\w.]+)(\[\])?(\?)?\s*(.*)$/.exec(line)
      if (!f) continue
      const [, name, type, list, optional, rest] = f
      if (models.has(type)) {
        const rel = findAttr(rest, 'relation')
        const fields = rel ? attrArg(rel, 'fields') : []
        if (fields.length) {
          const references = attrArg(rel as string, 'references')
          b.pending.push({ from: [blk.name], fromColumns: fields, to: [type], toColumns: references })
        } else if (list) {
          const relName = rel ? (/"([^"]*)"/.exec(rel)?.[1] ?? '') : ''
          lists.push({ model: blk.name, target: type, relName })
        }
        continue
      }
      const col: SchemaColumn = {
        name,
        type: `${type}${list ? '[]' : ''}${optional ? '?' : ''}`,
        pk: /@id\b/.test(rest),
        fk: false,
        notNull: !optional,
        unique: /@unique\b/.test(rest),
      }
      if (!PRISMA_SCALARS.has(type.toLowerCase()) && !enums.has(type) && !types.has(type) && !type.startsWith('Unsupported')) {
        col.note = 'неизвестный тип'
      }
      t.columns.push(col)
    }
  }
  // неявные many-to-many
  const done = new Set<string>()
  for (const a of lists) {
    const back = lists.find((x) => x.model === a.target && x.target === a.model && x.relName === a.relName && x !== a)
    if (!back) continue
    const sig = [a.model, a.target].sort().join('|') + '|' + a.relName
    if (done.has(sig)) continue
    done.add(sig)
    b.pending.push({ from: [a.model], fromColumns: [], to: [a.target], toColumns: [], kind: 'many-to-many' })
  }
  const model = b.build('prisma')
  // для m-n без колонок не подставлять pk цели
  for (const r of model.relations) if (r.kind === 'many-to-many' && !r.fromColumns.length) r.toColumns = []
  return model
}

// ── JSON ───────────────────────────────────────────────────

type J = unknown
const isObj = (v: J): v is Record<string, J> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: J): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

/** «users.id» / {table, column} → конец связи. */
function jsonEnd(v: J, defTable?: string): { table: string; columns: string[] } | null {
  if (typeof v === 'string') {
    const parts = v.split('.')
    if (parts.length >= 2) return { table: parts.slice(0, -1).join('.'), columns: [parts[parts.length - 1]] }
    if (defTable) return { table: defTable, columns: [v] }
    return { table: v, columns: [] }
  }
  if (isObj(v)) {
    const table = str(v.table ?? v.tableName ?? v.entity ?? v.model ?? v.name)
    const colsRaw = v.columns ?? v.fields ?? v.column ?? v.field ?? v.key
    const columns = Array.isArray(colsRaw) ? colsRaw.map(str).filter(Boolean) : str(colsRaw) ? [str(colsRaw)] : []
    if (table) return { table, columns }
  }
  return null
}

function jsonColumns(raw: J): { col: SchemaColumn; ref?: J }[] {
  const out: { col: SchemaColumn; ref?: J }[] = []
  const one = (name: string, v: J) => {
    if (!name) return
    if (typeof v === 'string' || v === undefined || v === null) {
      out.push({ col: { name, type: str(v), pk: false, fk: false, notNull: false, unique: false } })
      return
    }
    if (!isObj(v)) return
    const type = str(v.type ?? v.dataType ?? v.data_type ?? v.format)
    const col: SchemaColumn = {
      name,
      type: Array.isArray(v.type) ? v.type.map(str).join(' | ') : type,
      pk: !!(v.pk ?? v.primaryKey ?? v.primary_key ?? v.primary ?? v.isPrimaryKey ?? v.isId),
      fk: false,
      notNull: v.nullable === false || v.notNull === true || v.not_null === true || v.required === true,
      unique: !!(v.unique ?? v.isUnique),
    }
    const note = str(v.note ?? v.description ?? v.comment)
    if (note) col.note = note
    const ref = v.references ?? v.ref ?? v.foreignKey ?? v.foreign_key ?? v.fk ?? v.$ref
    out.push({ col, ref: typeof ref === 'boolean' ? undefined : ref })
  }
  if (Array.isArray(raw)) {
    for (const c of raw) {
      if (typeof c === 'string') one(c, undefined)
      else if (isObj(c)) one(str(c.name ?? c.column ?? c.field ?? c.id), c)
    }
  } else if (isObj(raw)) {
    for (const [k, v] of Object.entries(raw)) one(k, v)
  }
  return out
}

/** JSON-описание схемы → модель, или null, если JSON на схему не похож. */
export function schemaFromJson(data: J): SchemaModel | null {
  if (!isObj(data) && !Array.isArray(data)) return null
  const b = new Builder()
  const root = isObj(data) ? data : { tables: data }

  // 1) JSON Schema / OpenAPI: definitions, $defs, components.schemas
  const defs =
    (isObj(root.components) && isObj(root.components.schemas) && root.components.schemas) ||
    (isObj(root.definitions) && root.definitions) ||
    (isObj(root.$defs) && root.$defs) ||
    null
  if (defs && Object.values(defs).some((d) => isObj(d) && isObj(d.properties))) {
    for (const [name, def] of Object.entries(defs)) {
      if (!isObj(def) || !isObj(def.properties)) continue
      const t = b.table([name])
      const required = new Set(Array.isArray(def.required) ? def.required.map(str) : [])
      for (const [prop, p] of Object.entries(def.properties)) {
        if (!isObj(p)) continue
        const refOf = (x: J) => (isObj(x) ? str(x.$ref) : '')
        const direct = refOf(p) || refOf(p.items) || (Array.isArray(p.allOf) ? refOf(p.allOf[0]) : '')
        const target = direct ? direct.split('/').pop() ?? '' : ''
        const type = target ? (p.type === 'array' ? `${target}[]` : target) : str(p.type) || str(p.format)
        t.columns.push({
          name: prop,
          type: p.format && !target ? `${str(p.type)} (${str(p.format)})` : type,
          pk: prop === 'id',
          fk: false,
          notNull: required.has(prop),
          unique: false,
          ...(str(p.description) ? { note: str(p.description) } : {}),
        })
        if (target)
          b.pending.push({
            from: [name],
            fromColumns: [prop],
            to: [target],
            toColumns: [],
            kind: p.type === 'array' ? 'one-to-many' : 'many-to-one',
          })
      }
    }
    const model = b.build('json')
    // у JSON Schema связи ссылаются на объект целиком, а не на колонку
    for (const r of model.relations) r.toColumns = []
    return model.tables.length ? model : null
  }

  // 2) {tables: [...]} / {entities: [...]} / {models: [...]} или {tables: {name: {...}}}
  const list = root.tables ?? root.entities ?? root.models ?? root.collections
  let entries: [string, J][] = []
  if (Array.isArray(list)) {
    entries = list.filter(isObj).map((t) => [str(t.name ?? t.table ?? t.tableName ?? t.id), t] as [string, J])
  } else if (isObj(list)) {
    entries = Object.entries(list)
  } else {
    return null
  }
  for (const [name, def] of entries) {
    if (!name) continue
    const t = b.table(name.split('.'))
    const colsRaw = isObj(def) ? (def.columns ?? def.fields ?? def.attributes ?? def.properties) : def
    if (colsRaw === undefined) continue
    for (const { col, ref } of jsonColumns(colsRaw)) {
      t.columns.push(col)
      const end = ref !== undefined ? jsonEnd(ref) : null
      if (end) b.pending.push({ from: name.split('.'), fromColumns: [col.name], to: end.table.split('.'), toColumns: end.columns })
    }
    if (isObj(def)) {
      const pk = def.primaryKey ?? def.primary_key ?? def.pk
      if (Array.isArray(pk)) b.markPk(t, pk.map(str))
      else if (typeof pk === 'string') b.markPk(t, [pk])
      const fks = def.foreignKeys ?? def.foreign_keys ?? def.relations
      if (Array.isArray(fks)) {
        for (const fk of fks) {
          if (!isObj(fk)) continue
          const cols = fk.columns ?? fk.column ?? fk.fields ?? fk.from
          const fromColumns = Array.isArray(cols) ? cols.map(str) : str(cols) ? [str(cols)] : []
          const to = jsonEnd(fk.references ?? fk.to ?? fk.target ?? fk.ref)
          if (to && fromColumns.length)
            b.pending.push({ from: name.split('.'), fromColumns, to: to.table.split('.'), toColumns: to.columns })
        }
      }
    }
  }
  if (!b.tables.size) return null
  // 3) общий список связей
  const rels = root.relations ?? root.relationships ?? root.refs ?? root.references ?? root.links ?? root.foreignKeys
  if (Array.isArray(rels)) {
    for (const r of rels) {
      if (!isObj(r)) continue
      const from =
        jsonEnd(r.from ?? r.source) ??
        (str(r.fromTable ?? r.sourceTable)
          ? { table: str(r.fromTable ?? r.sourceTable), columns: [str(r.fromColumn ?? r.sourceColumn)].filter(Boolean) }
          : null)
      const to =
        jsonEnd(r.to ?? r.target) ??
        (str(r.toTable ?? r.targetTable)
          ? { table: str(r.toTable ?? r.targetTable), columns: [str(r.toColumn ?? r.targetColumn)].filter(Boolean) }
          : null)
      if (!from || !to) continue
      const type = str(r.type ?? r.kind ?? r.cardinality).toLowerCase()
      const kind: Cardinality | undefined = /many.*many|n:n|m:n|\*:\*/.test(type)
        ? 'many-to-many'
        : /one.*one|1:1/.test(type)
          ? 'one-to-one'
          : undefined
      b.pending.push({ from: from.table.split('.'), fromColumns: from.columns, to: to.table.split('.'), toColumns: to.columns, kind })
    }
  }
  return b.build('json')
}

// ── Общая точка входа ──────────────────────────────────────

/** Формат по расширению или содержимому. */
export function detectSchemaFormat(text: string, ext?: string): SchemaFormat | null {
  const e = (ext ?? '').toLowerCase()
  if (e === 'sql' || e === 'ddl' || e === 'psql' || e === 'mysql' || e === 'pgsql') return 'sql'
  if (e === 'dbml') return 'dbml'
  if (e === 'prisma') return 'prisma'
  if (e === 'json') return 'json'
  const head = text.slice(0, 200_000)
  if (/\bcreate\s+(?:\w+\s+)*table\b/i.test(head)) return 'sql'
  if (/^\s*model\s+\w+\s*\{/m.test(head) && /^\s*(datasource|generator|model)\b/m.test(head)) return 'prisma'
  if (/^\s*table\s+[\w".]+(?:\s+as\s+\w+)?\s*(?:\[[^\]]*\])?\s*\{/im.test(head)) return 'dbml'
  if (/^\s*[{[]/.test(head)) return 'json'
  return null
}

/** Разобрать текст схемы. null — если это не схема или таблиц не нашлось. */
export function parseSchema(text: string, ext?: string): SchemaModel | null {
  const format = detectSchemaFormat(text, ext)
  if (!format) return null
  let model: SchemaModel | null = null
  try {
    if (format === 'sql') model = parseSql(text)
    else if (format === 'dbml') model = parseDbml(text)
    else if (format === 'prisma') model = parsePrisma(text)
    else model = schemaFromJson(JSON.parse(text))
  } catch {
    return null
  }
  return model && model.tables.length ? model : null
}
