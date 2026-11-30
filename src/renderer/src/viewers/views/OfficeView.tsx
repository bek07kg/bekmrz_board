/** Word (.docx), таблицы (.xlsx/.xls/.ods/.numbers) и PowerPoint (.pptx). */
import { useEffect, useMemo, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { fetchBytes } from '../load'
import type { ViewProps } from '../store'
import { plural } from '../formats'
import { ErrorNote, handleDocLinks, Loading, Pane, TableGrid, ToolNote, useAsync } from '../ui'

export default function OfficeView({ file, kind }: ViewProps) {
  if (kind === 'docx') return <DocxView url={file.url} />
  if (kind === 'sheet') return <SheetView url={file.url} />
  return <PptxView url={file.url} />
}

// ── Word ───────────────────────────────────────────────────

function DocxView({ url }: { url: string }) {
  const st = useAsync(async () => {
    const [office, buf] = await Promise.all([import('../office'), fetchBytes(url)])
    return office.docxToHtml(buf)
  }, [url])
  if (st.status === 'loading') return <Loading />
  if (st.status === 'error') return <ErrorNote text={`Не удалось открыть документ: ${st.error}`} />
  const { html, messages } = st.data
  return (
    <Pane
      tools={
        <>
          <ToolNote>Упрощённый вид: текст, заголовки, списки, таблицы и картинки</ToolNote>
          {messages.length > 0 && (
            <span className="fv-tool-note ml-auto" title={messages.slice(0, 30).join('\n')}>
              {plural(messages.length, 'замечание', 'замечания', 'замечаний')}
            </span>
          )}
        </>
      }
    >
      <div className="fv-scroll fv-paper-bg">
        <article
          className="fv-doc selectable"
          onClick={handleDocLinks}
          dangerouslySetInnerHTML={{ __html: html || '<p><em>Документ пуст</em></p>' }}
        />
      </div>
    </Pane>
  )
}

// ── Таблицы ────────────────────────────────────────────────

const MAX_ROWS = 3000
const MAX_COLS = 150

function SheetView({ url }: { url: string }) {
  const st = useAsync(async () => {
    const [office, buf] = await Promise.all([import('../office'), fetchBytes(url)])
    const { XLSX, wb } = await office.readWorkbook(buf)
    return { office, XLSX, wb }
  }, [url])
  const [sheet, setSheet] = useState(0)

  const data = useMemo(() => {
    if (st.status !== 'ok') return null
    const { office, XLSX, wb } = st.data
    return office.sheetRows(XLSX, wb.Sheets[wb.SheetNames[sheet]], MAX_ROWS, MAX_COLS)
  }, [st, sheet])

  if (st.status === 'loading') return <Loading />
  if (st.status === 'error') return <ErrorNote text={`Не удалось открыть таблицу: ${st.error}`} />
  const names = st.data.wb.SheetNames
  return (
    <Pane
      tools={
        <>
          {data && (
            <ToolNote>
              {plural(data.totalRows, 'строка', 'строки', 'строк')} × {plural(data.totalCols, 'столбец', 'столбца', 'столбцов')}
              {(data.totalRows > MAX_ROWS || data.totalCols > MAX_COLS) &&
                ` · показаны первые ${Math.min(data.totalRows, MAX_ROWS)} × ${Math.min(data.totalCols, MAX_COLS)}`}
            </ToolNote>
          )}
        </>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="fv-scroll">
          {data && data.rows.length ? (
            <TableGrid rows={data.rows} />
          ) : (
            <div className="fv-center text-[13px] text-white/40">Лист пуст</div>
          )}
        </div>
        {names.length > 1 && (
          <div className="fv-sheet-tabs">
            {names.map((n, i) => (
              <button key={n} className={i === sheet ? 'is-on' : ''} onClick={() => setSheet(i)}>
                {n}
              </button>
            ))}
          </div>
        )}
      </div>
    </Pane>
  )
}

// ── PowerPoint ─────────────────────────────────────────────

function PptxView({ url }: { url: string }) {
  const st = useAsync(async () => {
    const [office, buf] = await Promise.all([import('../office'), fetchBytes(url)])
    return office.parsePptx(buf, true)
  }, [url])

  useEffect(() => {
    if (st.status !== 'ok') return
    const revoke = st.data.revoke
    return revoke
  }, [st])

  if (st.status === 'loading') return <Loading />
  if (st.status === 'error') return <ErrorNote text={`Не удалось открыть презентацию: ${st.error}`} />
  const { slides, cover } = st.data
  return (
    <Pane
      tools={
        <>
          <ToolNote>{plural(slides.length, 'слайд', 'слайда', 'слайдов')}</ToolNote>
          <ToolNote>Текст и картинки слайдов · точная вёрстка — «Открыть в программе»</ToolNote>
        </>
      }
    >
      <div className="fv-scroll">
        <div className="fv-slides selectable">
          {cover && (
            <figure className="fv-slide-cover">
              <img src={cover} alt="Обложка презентации" />
              <figcaption>Обложка</figcaption>
            </figure>
          )}
          {slides.map((s) => (
            <section key={s.n} className="fv-slide">
              <div className="fv-slide-no">{s.n}</div>
              <div className="min-w-0 flex-1">
                {s.title ? <h3>{s.title}</h3> : <h3 className="text-white/35">Без заголовка</h3>}
                {s.paras.length > 0 && (
                  <ul>
                    {s.paras.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                )}
                {s.images.length > 0 && (
                  <div className="fv-slide-imgs">
                    {s.images.map((u) => (
                      <img key={u} src={u} alt="" loading="lazy" />
                    ))}
                  </div>
                )}
                {!s.title && !s.paras.length && !s.images.length && (
                  <div className="flex items-center gap-2 text-[12.5px] text-white/35">
                    <ImageOff size={14} /> На слайде нет текста
                  </div>
                )}
              </div>
            </section>
          ))}
        </div>
      </div>
    </Pane>
  )
}
