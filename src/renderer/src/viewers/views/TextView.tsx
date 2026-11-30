/** Текст и код, Markdown, JSON, CSV/TSV, HTML и схемы БД (ER-диаграмма). */
import { useMemo, useState } from 'react'
import { Check, Copy, WrapText } from 'lucide-react'
import { extOf, langOf } from '../formats'
import { highlightHtml, langFromFence } from '../highlight'
import { fetchText, formatSize } from '../load'
import { markdownToHtml } from '../markdown'
import { detectDelimiter, parseCsv } from '../csv'
import { parseSchema, type SchemaModel } from '../schema/parse'
import { SchemaDiagram, SchemaWarnings, schemaSummary } from '../schema/SchemaDiagram'
import type { ViewProps } from '../store'
import { CodeView, ErrorNote, handleDocLinks, Loading, Pane, Seg, TableGrid, ToolBtn, ToolNote, useAsync } from '../ui'

type Mode = 'diagram' | 'render' | 'table' | 'pretty' | 'code'

const MAX_CSV_ROWS = 5000

export default function TextView({ file, kind }: ViewProps) {
  const st = useAsync(() => fetchText(file.url), [file.url])
  if (st.status === 'loading') return <Loading />
  if (st.status === 'error') return <ErrorNote text={st.error} />
  return <TextBody file={file} kind={kind} {...st.data} />
}

function TextBody({
  file,
  kind,
  text,
  truncated,
  size,
}: ViewProps & { text: string; truncated: boolean; size: number | null }) {
  const ext = extOf(file.name)

  // схема БД: для .sql/.dbml/.prisma, JSON-описаний и текстов, где нашлись CREATE TABLE
  const schema = useMemo<SchemaModel | null>(() => {
    if (text.length > 6_000_000) return null
    if (kind === 'schema') return parseSchema(text, ext)
    if (kind === 'json') return parseSchema(text, 'json')
    if (kind === 'text') return parseSchema(text, '')
    return null
  }, [text, kind, ext])

  const json = useMemo(() => {
    if (kind !== 'json') return null
    try {
      return { pretty: JSON.stringify(JSON.parse(text), null, 2), error: null as string | null }
    } catch (e) {
      return { pretty: null, error: e instanceof Error ? e.message : String(e) }
    }
  }, [kind, text])

  const modes: { value: Mode; label: string }[] = []
  // в коде (.ts, .py…) с CREATE TABLE схема — вторая вкладка, в .sql/.txt/JSON — первая
  const preferCode = kind === 'text' && !['plain', 'sql', 'log'].includes(langOf(file.name))
  if (schema && !preferCode) modes.push({ value: 'diagram', label: 'Схема' })
  if (kind === 'markdown') modes.push({ value: 'render', label: 'Документ' })
  if (kind === 'html') modes.push({ value: 'render', label: 'Страница' })
  if (kind === 'csv') modes.push({ value: 'table', label: 'Таблица' })
  if (json?.pretty) modes.push({ value: 'pretty', label: 'Форматированный' })
  modes.push({ value: 'code', label: kind === 'markdown' || kind === 'html' ? 'Исходник' : 'Текст' })
  if (schema && preferCode) modes.push({ value: 'diagram', label: 'Схема' })

  const [mode, setMode] = useState<Mode>(modes[0].value)
  const [wrap, setWrap] = useState(kind === 'markdown' || kind === 'text')
  const [copied, setCopied] = useState(false)
  const [header, setHeader] = useState(true)

  const lang = useMemo(() => {
    if (kind === 'json') return 'json'
    if (kind === 'markdown') return 'md'
    if (kind === 'html') return 'markup'
    if (kind === 'csv') return 'plain'
    const l = langOf(file.name)
    if (l === 'plain' && schema?.format === 'sql') return 'sql'
    return l
  }, [kind, file.name, schema])

  const csv = useMemo(() => {
    if (kind !== 'csv') return null
    return parseCsv(text, detectDelimiter(text, ext), MAX_CSV_ROWS + 1)
  }, [kind, text, ext])

  const mdHtml = useMemo(
    () => (kind === 'markdown' ? markdownToHtml(text, (code, info) => highlightHtml(code, langFromFence(info))) : ''),
    [kind, text],
  )

  const copy = () => {
    void navigator.clipboard.writeText(mode === 'pretty' && json?.pretty ? json.pretty : text).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    })
  }

  const isCode = mode === 'code' || mode === 'pretty'
  const tools = (
    <>
      {modes.length > 1 && <Seg value={mode} options={modes} onChange={setMode} />}
      {mode === 'diagram' && schema && (
        <>
          <ToolNote>{schemaSummary(schema)}</ToolNote>
          <SchemaWarnings model={schema} />
        </>
      )}
      {mode === 'table' && csv && (
        <>
          <label className="fv-check">
            <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} /> Первая строка — заголовки
          </label>
          <ToolNote>
            {Math.min(csv.rows.length, MAX_CSV_ROWS).toLocaleString('ru')}
            {csv.truncated || csv.rows.length > MAX_CSV_ROWS ? '+' : ''} строк
          </ToolNote>
        </>
      )}
      {json?.error && mode === 'code' && <ToolNote>JSON с ошибкой: {json.error}</ToolNote>}
      {kind === 'schema' && !schema && <ToolNote>Таблиц не найдено — показываю текст</ToolNote>}
      <div className="ml-auto flex items-center gap-1">
        {truncated && <ToolNote>Показано начало файла{size ? ` (из ${formatSize(size)})` : ''}</ToolNote>}
        {isCode && (
          <ToolBtn onClick={() => setWrap((w) => !w)} title="Перенос строк" active={wrap}>
            <WrapText size={15} />
          </ToolBtn>
        )}
        <ToolBtn onClick={copy} title="Копировать текст">
          {copied ? <Check size={15} className="text-emerald-300" /> : <Copy size={14} />}
        </ToolBtn>
      </div>
    </>
  )

  let body
  if (mode === 'diagram' && schema) body = <SchemaDiagram model={schema} />
  else if (mode === 'render' && kind === 'markdown')
    body = (
      <div className="fv-scroll">
        <article className="fv-md selectable" onClick={handleDocLinks} dangerouslySetInnerHTML={{ __html: mdHtml }} />
      </div>
    )
  else if (mode === 'render' && kind === 'html')
    body = <iframe className="fv-html-frame" sandbox="" srcDoc={text} title={file.name} />
  else if (mode === 'table' && csv)
    body = (
      <div className="fv-scroll">
        <TableGrid rows={csv.rows.slice(0, MAX_CSV_ROWS + (header ? 1 : 0))} header={header} letters={!header} />
      </div>
    )
  else
    body = (
      <div className="fv-scroll">
        <CodeView text={mode === 'pretty' && json?.pretty ? json.pretty : text} lang={lang} wrap={wrap} />
      </div>
    )

  return <Pane tools={tools}>{body}</Pane>
}
