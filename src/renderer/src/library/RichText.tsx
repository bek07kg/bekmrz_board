import type { ReactNode } from 'react'

/**
 * Лёгкое оформление текста библиотеки (без markdown-библиотек):
 *  - пустая строка — новый абзац;
 *  - строки «- », «* », «• » — маркированный список, «1. » — нумерованный;
 *  - **жирный**, `код`;
 *  - ссылки http(s):// кликабельны (открываются в браузере).
 */
export function RichText({ text, className = '' }: { text: string; className?: string }) {
  return <div className={`lib-rich ${className}`}>{blocksOf(text)}</div>
}

type Chunk = { kind: 'p'; lines: string[] } | { kind: 'ul' | 'ol'; items: string[] }

const BULLET = /^\s*[-*•]\s+(.*)$/
const NUMBER = /^\s*\d{1,3}[.)]\s+(.*)$/

function blocksOf(text: string): ReactNode[] {
  const chunks: Chunk[] = []
  let cur: Chunk | null = null
  const flush = () => {
    if (cur) chunks.push(cur)
    cur = null
  }
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const b = BULLET.exec(line)
    const n = b ? null : NUMBER.exec(line)
    if (b || n) {
      const kind = b ? 'ul' : 'ol'
      if (!cur || cur.kind !== kind) {
        flush()
        cur = { kind, items: [] }
      }
      ;(cur as { items: string[] }).items.push((b ?? n)![1])
    } else if (!line.trim()) {
      flush()
    } else {
      if (!cur || cur.kind !== 'p') {
        flush()
        cur = { kind: 'p', lines: [] }
      }
      cur.lines.push(line)
    }
  }
  flush()

  return chunks.map((c, i) => {
    if (c.kind === 'p') {
      return (
        <p key={i}>
          {c.lines.map((l, j) => (
            <span key={j}>
              {j > 0 && <br />}
              {inline(l)}
            </span>
          ))}
        </p>
      )
    }
    const List = c.kind
    return (
      <List key={i}>
        {c.items.map((it, j) => (
          <li key={j}>{inline(it)}</li>
        ))}
      </List>
    )
  })
}

const INLINE = /(\*\*[^*\n]+?\*\*)|(`[^`\n]+`)|(https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}])/g

function inline(s: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let k = 0
  for (const m of s.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push(s.slice(last, at))
    if (m[1]) out.push(<strong key={k++}>{inline(m[1].slice(2, -2))}</strong>)
    else if (m[2]) out.push(<code key={k++}>{m[2].slice(1, -1)}</code>)
    else if (m[3]) out.push(<ExtLink key={k++} href={m[3]} />)
    last = at + m[0].length
  }
  if (last < s.length) out.push(s.slice(last))
  return out
}

function ExtLink({ href, children }: { href: string; children?: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="lib-link"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {children ?? href}
    </a>
  )
}

/** Адрес для открытия: без схемы — https://. Только http(s), остальное программа не откроет. */
export function normalizeUrl(raw: string): string {
  const u = raw.trim()
  if (!u) return ''
  if (/^https?:\/\//i.test(u)) return u
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u // ssh:, mailto: и т. п. — как есть
  return `https://${u}`
}

export const isWebUrl = (u: string) => /^https?:\/\//i.test(u)

export function hostOf(u: string): string {
  try {
    return new URL(u).host.replace(/^www\./, '')
  } catch {
    return u
  }
}
