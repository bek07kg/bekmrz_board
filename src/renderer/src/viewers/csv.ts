/** Разбор CSV/TSV (RFC 4180: кавычки, переводы строк в ячейках). Чистый модуль. */

/** Разделитель по первым строкам: запятая, точка с запятой (русский Excel), табуляция или |. */
export function detectDelimiter(text: string, ext = ''): string {
  if (ext === 'tsv' || ext === 'tab') return '\t'
  const sample = text.slice(0, 20_000).split('\n').slice(0, 20)
  let best = ','
  let bestScore = -1
  for (const d of [',', ';', '\t', '|']) {
    const counts = sample.map((l) => countOutsideQuotes(l, d)).filter((c, i) => c > 0 || i === 0)
    if (!counts.length || counts[0] === 0) continue
    // одинаковое число разделителей в строках — хороший знак
    const same = counts.filter((c) => c === counts[0]).length
    const score = same * 10 + counts[0]
    if (score > bestScore) {
      bestScore = score
      best = d
    }
  }
  return best
}

function countOutsideQuotes(line: string, d: string): number {
  let n = 0
  let q = false
  for (const c of line) {
    if (c === '"') q = !q
    else if (c === d && !q) n++
  }
  return n
}

/** Строки таблицы. maxRows — сколько строк максимум разобрать (остальное отбрасывается). */
export function parseCsv(text: string, delimiter = ',', maxRows = Infinity): { rows: string[][]; truncated: boolean } {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  let i = 0
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const n = src.length
  while (i < src.length) {
    const c = src[i]
    if (q) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i += 2
          continue
        }
        q = false
        i++
        continue
      }
      cell += c
      i++
      continue
    }
    if (c === '"' && cell === '') {
      q = true
      i++
      continue
    }
    if (c === delimiter) {
      row.push(cell)
      cell = ''
      i++
      continue
    }
    if (c === '\r' || c === '\n') {
      row.push(cell)
      cell = ''
      rows.push(row)
      row = []
      if (c === '\r' && src[i + 1] === '\n') i++
      i++
      if (rows.length >= maxRows) return { rows, truncated: i < n }
      continue
    }
    cell += c
    i++
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return { rows, truncated: false }
}
