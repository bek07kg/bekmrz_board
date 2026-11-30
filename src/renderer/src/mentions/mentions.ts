/**
 * @-упоминания в тексте. Формат хранения:
 *   @[Название](space:<nodeId>)
 *   @[Название](task:<nodeId>/<taskId>)
 * В интерфейсе показываются как кликабельные чипы, в превью — как «@Название».
 */

export type MentionTarget = { kind: 'space'; nodeId: string } | { kind: 'task'; nodeId: string; taskId: string }

export type Segment = { type: 'text'; text: string } | { type: 'mention'; title: string; target: MentionTarget }

const RE = /@\[([^\]\n]{1,200})\]\((space|task):([\w-]+)(?:\/([\w-]+))?\)/g

/** Безопасное название для токена: без ] и переводов строки. */
const clean = (title: string) => title.replace(/[\]\n]/g, ' ').trim() || 'без названия'

export function mentionToken(title: string, target: MentionTarget): string {
  return target.kind === 'space'
    ? `@[${clean(title)}](space:${target.nodeId})`
    : `@[${clean(title)}](task:${target.nodeId}/${target.taskId})`
}

export function parseMentions(text: string): Segment[] {
  const out: Segment[] = []
  let last = 0
  for (const m of text.matchAll(RE)) {
    const i = m.index ?? 0
    if (i > last) out.push({ type: 'text', text: text.slice(last, i) })
    const [, title, kind, a, b] = m
    if (kind === 'task' && b) out.push({ type: 'mention', title, target: { kind: 'task', nodeId: a, taskId: b } })
    else out.push({ type: 'mention', title, target: { kind: 'space', nodeId: a } })
    last = i + m[0].length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}

/** Текст для превью/поиска: токены → «@Название». */
export function mentionsToPlain(text: string): string {
  return text.replace(RE, (_, title: string) => `@${title}`)
}

export const hasMentions = (text: string) => new RegExp(RE.source).test(text)
