/**
 * Быстрый поиск по всему (Ctrl+K).
 * SQLite LIKE/lower() понимают только ASCII, поэтому кириллицу сравниваем в JS:
 * берём узлы (без тяжёлой картинки) и задачи с шагами, фильтруем toLocaleLowerCase('ru').
 */
import type { ApiMethods, SearchResult } from '../../shared/api'
import { db, type Row } from '../repo'
import { iconText } from '../../shared/icons'

const LIMIT = 30
const SNIPPET = 80

const low = (s: string) => s.toLocaleLowerCase('ru')
/** @-упоминания @[Название](space:id) → «@Название» (см. renderer/mentions). */
const plain = (s: string) => s.replace(/@\[([^\]\n]{1,200})\]\((?:space|task):[\w/-]+\)/g, '@$1')
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Кусочек текста вокруг первого совпадения (или начало текста). */
function snippet(text: string, terms: string[]): string {
  const t = oneLine(text)
  if (!t) return ''
  if (t.length <= SNIPPET) return t
  const l = low(t)
  let at = -1
  for (const term of terms) {
    const i = l.indexOf(term)
    if (i >= 0 && (at < 0 || i < at)) at = i
  }
  if (at < 0) return t.slice(0, SNIPPET - 1).trimEnd() + '…'
  const start = Math.max(0, at - 24)
  const end = Math.min(t.length, start + SNIPPET)
  return (start > 0 ? '…' : '') + t.slice(start, end).trim() + (end < t.length ? '…' : '')
}

function shortDate(iso: string): string {
  const months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
  const [, m, d] = iso.split('-').map(Number)
  return m && d ? `${d} ${months[m - 1]}` : iso
}

/** 0 — название начинается с запроса, 1 — содержит все слова в названии, 2 — где-то в тексте, -1 — нет совпадения. */
function rank(title: string, rest: string, terms: string[]): number {
  const t = low(title)
  const all = t + '\n' + low(rest)
  if (!terms.every((term) => all.includes(term))) return -1
  const inTitle = terms.every((term) => t.includes(term))
  if (inTitle && t.startsWith(terms[0])) return 0
  return inTitle ? 1 : 2
}

interface Hit {
  result: SearchResult
  rank: number
  done: boolean
  updatedAt: string
}

export const searchHandlers: Pick<ApiMethods, 'search.query'> = {
  'search.query': (q) => {
    const whole = low(oneLine(String(q ?? '')))
    if (!whole) return []
    const terms = whole.split(' ').filter(Boolean)

    const nodes = db()
      .prepare('SELECT id, kind, title, body, color, icon, updated_at FROM nodes')
      .all() as Row[]
    const nodeById = new Map<string, Row>()
    for (const n of nodes) nodeById.set(n.id as string, n)

    const hits: Hit[] = []

    for (const n of nodes) {
      const kind = n.kind as SearchResult['type']
      const title = String(n.title ?? '')
      const body = plain(String(n.body ?? ''))
      const r = rank(title, body, terms)
      if (r < 0) continue
      let subtitle: string
      if (kind === 'core') subtitle = 'Центральная карточка'
      else subtitle = snippet(body, terms) || (kind === 'space' ? 'Пространство' : 'Заметка')
      hits.push({
        rank: r,
        done: false,
        updatedAt: String(n.updated_at ?? ''),
        result: {
          type: kind,
          id: n.id as string,
          nodeId: n.id as string,
          title: title || (kind === 'note' ? oneLine(body).slice(0, 60) || 'Заметка' : 'Без названия'),
          subtitle,
          color: String(n.color ?? ''),
          icon: String(n.icon ?? ''),
        },
      })
    }

    const tasks = db()
      .prepare(
        `SELECT t.id, t.node_id, t.title, t.description, t.tags, t.due_date, t.updated_at,
                COALESCE(c.is_done, 0) AS is_done,
                (SELECT group_concat(s.title, ' ') FROM steps s WHERE s.task_id = t.id) AS steps
         FROM tasks t LEFT JOIN board_columns c ON c.id = t.column_id`,
      )
      .all() as Row[]

    for (const t of tasks) {
      const title = String(t.title ?? '')
      const description = plain(String(t.description ?? ''))
      const tags = String(t.tags ?? '').replace(/,/g, ' ')
      const steps = String(t.steps ?? '')
      const r = rank(title, [description, tags, steps].join('\n'), terms)
      if (r < 0) continue
      const space = nodeById.get(t.node_id as string)
      const spaceLabel = space ? oneLine(`${iconText(space.icon as string)} ${space.title ?? ''}`) : ''
      // Сниппет — из того поля, где нашлось; иначе срок
      let detail = ''
      if (r === 2) {
        const ld = low(description)
        if (terms.some((term) => ld.includes(term))) detail = snippet(description, terms)
        else if (terms.some((term) => low(tags).includes(term))) detail = '#' + String(t.tags).split(',').join(' #')
        else if (steps) detail = 'Шаг: ' + snippet(steps, terms)
      }
      if (!detail && t.due_date) detail = 'срок ' + shortDate(String(t.due_date))
      if (!detail && description) detail = snippet(description, terms)
      hits.push({
        rank: r,
        done: Boolean(t.is_done),
        updatedAt: String(t.updated_at ?? ''),
        result: {
          type: 'task',
          id: t.id as string,
          nodeId: t.node_id as string,
          title,
          subtitle: [spaceLabel, detail].filter(Boolean).join(' · '),
          color: String(space?.color ?? ''),
          icon: String(space?.icon ?? ''),
        },
      })
    }

    hits.sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(a.done) - Number(b.done) ||
        (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0),
    )
    return hits.slice(0, LIMIT).map((h) => h.result)
  },
}
