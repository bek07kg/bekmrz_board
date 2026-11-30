/**
 * Небольшой и безопасный Markdown → HTML: заголовки, абзацы, списки (с вложенностью и чекбоксами),
 * цитаты, блоки кода с подсветкой, таблицы, ссылки, картинки, выделение.
 * Сырой HTML из документа не исполняется — экранируется. Чистый модуль (без React/DOM).
 */

export type CodeHighlighter = (code: string, info: string) => string

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const safeUrl = (u: string): string | null => {
  const url = u.trim().replace(/^<|>$/g, '')
  if (/^(https?:|mailto:|#)/i.test(url)) return url
  return null
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/&\w+;/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')

/** Встроенная разметка одной строки/абзаца. */
export function inline(src: string): string {
  const slots: string[] = []
  const keep = (html: string) => `\u0000${slots.push(html) - 1}\u0000`
  let s = src
  // код — первым, чтобы внутри него ничего не размечалось
  s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _t, code: string) => keep(`<code>${escapeHtml(code.trim())}</code>`))
  // картинки: внешние адреса не грузим (CSP), показываем ссылкой
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt: string, url: string) => {
    if (/^data:image\//i.test(url)) return keep(`<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}">`)
    const u = safeUrl(url)
    const label = `🖼 ${escapeHtml(alt || url)}`
    return keep(u ? `<a href="${escapeHtml(u)}" title="${escapeHtml(u)}">${label}</a>` : `<span class="md-img">${label}</span>`)
  })
  // ссылки [текст](адрес)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, text: string, url: string, title?: string) => {
    const u = safeUrl(url)
    const inner = inline(text)
    return keep(
      u ? `<a href="${escapeHtml(u)}"${title ? ` title="${escapeHtml(title)}"` : ''}>${inner}</a>` : inner,
    )
  })
  // автоссылки <https://…> и голые адреса
  s = s.replace(/<(https?:\/\/[^>\s]+)>/g, (_, url: string) => keep(`<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`))
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g, (_, pre: string, url: string) =>
    pre + keep(`<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`),
  )
  s = escapeHtml(s)
  s = s
    .replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w])__([^_]+)__(?!\w)/g, '$1<strong>$2</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/==([^=]+)==/g, '<mark>$1</mark>')
    .replace(/(?: {2,}|\\)\n/g, '<br>')
  // вернуть сохранённые куски (могут быть вложены)
  for (let i = 0; i < 3 && s.includes('\u0000'); i++) s = s.replace(/\u0000(\d+)\u0000/g, (_, n: string) => slots[+n])
  return s
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/
const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/
const TABLE_SEP = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/
const QUOTE = /^ {0,3}>\s?(.*)$/

const indentOf = (s: string) => {
  let n = 0
  for (const c of s) {
    if (c === ' ') n++
    else if (c === '\t') n += 4
    else break
  }
  return n
}

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  let code = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '`') code = !code
    if (c === '\\' && s[i + 1] === '|') {
      cur += '|'
      i++
      continue
    }
    if (c === '|' && !code) {
      cells.push(cur.trim())
      cur = ''
      continue
    }
    cur += c
  }
  cells.push(cur.trim())
  return cells
}

function blocks(lines: string[], hl: CodeHighlighter): string {
  const out: string[] = []
  let i = 0
  const isBlank = (l: string | undefined) => l === undefined || !l.trim()
  const startsBlock = (l: string, next?: string) =>
    FENCE.test(l) ||
    HEADING.test(l) ||
    HR.test(l) ||
    QUOTE.test(l) ||
    LIST.test(l) ||
    (l.includes('|') && next !== undefined && TABLE_SEP.test(next) && next.includes('-'))

  while (i < lines.length) {
    const line = lines[i]
    if (isBlank(line)) {
      i++
      continue
    }
    // блок кода ``` / ~~~
    const fence = FENCE.exec(line)
    if (fence) {
      const mark = fence[1]
      const body: string[] = []
      i++
      while (i < lines.length && !new RegExp(`^ {0,3}${mark[0]}{${mark.length},}\\s*$`).test(lines[i])) body.push(lines[i++])
      i++
      const info = fence[2].trim()
      out.push(
        `<pre class="md-code"${info ? ` data-lang="${escapeHtml(info.split(/\s+/)[0])}"` : ''}><code>${hl(body.join('\n'), info)}</code></pre>`,
      )
      continue
    }
    // отступ 4 пробела — тоже код
    if (indentOf(line) >= 4) {
      const body: string[] = []
      while (i < lines.length && (indentOf(lines[i]) >= 4 || isBlank(lines[i]))) body.push(lines[i++].replace(/^( {4}|\t)/, ''))
      while (body.length && !body[body.length - 1].trim()) body.pop()
      out.push(`<pre class="md-code"><code>${escapeHtml(body.join('\n'))}</code></pre>`)
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      const lvl = h[1].length
      const html = inline(h[2] ?? '')
      out.push(`<h${lvl} id="${escapeHtml(slug(html))}">${html}</h${lvl}>`)
      i++
      continue
    }
    if (HR.test(line)) {
      out.push('<hr>')
      i++
      continue
    }
    if (QUOTE.test(line)) {
      const body: string[] = []
      while (i < lines.length && !isBlank(lines[i])) {
        const q = QUOTE.exec(lines[i])
        body.push(q ? q[1] : lines[i])
        i++
      }
      out.push(`<blockquote>${blocks(body, hl)}</blockquote>`)
      continue
    }
    // таблица
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = splitRow(line)
      const aligns = splitRow(lines[i + 1]).map((c) =>
        c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : '',
      )
      i += 2
      const rows: string[][] = []
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) rows.push(splitRow(lines[i++]))
      const cell = (tag: string, c: string, k: number) =>
        `<${tag}${aligns[k] ? ` style="text-align:${aligns[k]}"` : ''}>${inline(c)}</${tag}>`
      out.push(
        `<div class="md-table"><table><thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead><tbody>${rows
          .map((r) => `<tr>${head.map((_, k) => cell('td', r[k] ?? '', k)).join('')}</tr>`)
          .join('')}</tbody></table></div>`,
      )
      continue
    }
    // список
    const li = LIST.exec(line)
    if (li) {
      const baseIndent = li[1].length
      const ordered = /\d/.test(li[2])
      const start = ordered ? parseInt(li[2], 10) : 1
      const items: { lines: string[]; blankAfter: boolean }[] = []
      let loose = false
      while (i < lines.length) {
        const m = LIST.exec(lines[i])
        if (!m || m[1].length !== baseIndent || /\d/.test(m[2]) !== ordered) break
        const contentIndent = m[1].length + m[2].length + Math.max(1, m[3].length)
        const item: string[] = [m[4]]
        i++
        let blank = false
        while (i < lines.length) {
          const l = lines[i]
          if (isBlank(l)) {
            blank = true
            i++
            continue
          }
          const ind = indentOf(l)
          if (ind >= Math.min(contentIndent, baseIndent + 2)) {
            if (blank) item.push('')
            item.push(l.slice(Math.min(ind, contentIndent)))
            blank = false
            i++
            continue
          }
          if (!blank && !startsBlock(l, lines[i + 1])) {
            item.push(l.trim()) // ленивое продолжение абзаца
            i++
            continue
          }
          break
        }
        if (blank) {
          // пустая строка между пунктами одного списка — «просторный» список с абзацами
          const next = LIST.exec(lines[i] ?? '')
          if (next && next[1].length === baseIndent && /\d/.test(next[2]) === ordered) loose = true
        }
        items.push({ lines: item, blankAfter: blank })
      }
      const tag = ordered ? 'ol' : 'ul'
      const html = items
        .map(({ lines: it }) => {
          let first = it[0]
          let check = ''
          const task = /^\[([ xX])\]\s+/.exec(first)
          if (task) {
            check = `<input type="checkbox" disabled${task[1] !== ' ' ? ' checked' : ''}> `
            first = first.slice(task[0].length)
          }
          const rest = it.slice(1)
          const simple = !loose && rest.every((l) => !startsBlock(l) && l.trim())
          const body = simple
            ? inline([first, ...rest].join('\n'))
            : blocks([first, ...rest], hl).replace(/^<p>([\s\S]*?)<\/p>/, loose ? '<p>$1</p>' : '$1')
          return `<li${task ? ' class="md-task"' : ''}>${check}${body}</li>`
        })
        .join('')
      out.push(`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>${html}</${tag}>`)
      continue
    }
    // абзац (+ заголовок Setext)
    const para: string[] = []
    while (i < lines.length && !isBlank(lines[i])) {
      if (para.length && /^ {0,3}=+\s*$/.test(lines[i])) {
        const html = inline(para.join('\n'))
        out.push(`<h1 id="${escapeHtml(slug(html))}">${html}</h1>`)
        para.length = 0
        i++
        break
      }
      if (para.length && /^ {0,3}-+\s*$/.test(lines[i])) {
        const html = inline(para.join('\n'))
        out.push(`<h2 id="${escapeHtml(slug(html))}">${html}</h2>`)
        para.length = 0
        i++
        break
      }
      if (para.length && startsBlock(lines[i], lines[i + 1])) break
      para.push(lines[i].replace(/^\s+/, ''))
      i++
    }
    if (para.length) out.push(`<p>${inline(para.join('\n'))}</p>`)
  }
  return out.join('\n')
}

/** Markdown → HTML. hl — подсветка блоков кода (по умолчанию просто экранирование). */
export function markdownToHtml(src: string, hl: CodeHighlighter = (c) => escapeHtml(c)): string {
  // front matter (--- yaml ---) показываем как код
  let text = src.replace(/\r\n?/g, '\n')
  let front = ''
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(text)
  if (fm) {
    front = `<pre class="md-code md-front"><code>${hl(fm[1], 'yaml')}</code></pre>\n`
    text = text.slice(fm[0].length)
  }
  return front + blocks(text.split('\n'), hl)
}
