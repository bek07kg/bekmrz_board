/** PDF (и .ai — PDF-совместимые файлы Illustrator) через pdf.js: прокрутка страниц, переход, масштаб. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ChevronDown, ChevronUp, Maximize, Minus, MoveHorizontal, Plus } from 'lucide-react'
import { extOf } from '../formats'
import { fetchBytes } from '../load'
import type { PDFDocumentProxy } from '../pdf'
import type { ViewProps } from '../store'
import { ErrorNote, Loading, Pane, ToolBtn, ToolNote, useAsync } from '../ui'

type PdfMod = typeof import('../pdf')

export default function PdfView({ file }: ViewProps) {
  const st = useAsync(async () => {
    const [pdf, buf] = await Promise.all([import('../pdf'), fetchBytes(file.url)])
    const doc = await pdf.openPdf(buf)
    const p1 = await doc.getPage(1)
    const vp = p1.getViewport({ scale: 1 })
    return { pdf, doc, w: vp.width, h: vp.height }
  }, [file.url])

  useEffect(() => {
    if (st.status !== 'ok') return
    const doc = st.data.doc
    const close = st.data.pdf.closePdf
    return () => close(doc)
  }, [st])

  if (st.status === 'loading') return <Loading />
  if (st.status === 'error') {
    const ai = extOf(file.name) === 'ai'
    return (
      <ErrorNote
        text={
          ai
            ? 'Этот файл Illustrator сохранён без PDF-совместимости — показать его внутри программы нельзя. Откройте его в Illustrator.'
            : `Не удалось открыть PDF: ${st.error}`
        }
      />
    )
  }
  return <PdfDoc {...st.data} ai={extOf(file.name) === 'ai'} />
}

type FitMode = 'width' | 'page' | 'custom'

function PdfDoc({ pdf, doc, w, h, ai }: { pdf: PdfMod; doc: PDFDocumentProxy; w: number; h: number; ai: boolean }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<FitMode>('width')
  const [scale, setScale] = useState(1)
  const [page, setPage] = useState(1)
  const [pageInput, setPageInput] = useState('1')
  const keepRatio = useRef<number | null>(null)
  const total = doc.numPages

  const fitScale = useCallback(
    (m: FitMode) => {
      const el = scroller.current
      if (!el) return 1
      const cw = el.clientWidth - 48
      const ch = el.clientHeight - 32
      const sw = cw / w
      return m === 'page' ? Math.min(sw, ch / h) : Math.min(sw, 3)
    },
    [w, h],
  )

  const applyScale = (s: number) => {
    const el = scroller.current
    if (el && el.scrollHeight > 0) keepRatio.current = el.scrollTop / el.scrollHeight
    setScale(Math.max(0.1, Math.min(6, s)))
  }

  // вписать при открытии и при изменении размера окна
  useLayoutEffect(() => {
    if (mode === 'custom') return
    const el = scroller.current
    if (!el) return
    const update = () => applyScale(fitScale(mode))
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, fitScale])

  // после смены масштаба — остаться на том же месте документа
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && keepRatio.current !== null) {
      el.scrollTop = keepRatio.current * el.scrollHeight
      keepRatio.current = null
    }
  }, [scale])

  // ctrl + колесо — масштаб
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setMode('custom')
      setScale((s) => Math.max(0.1, Math.min(6, s * Math.exp(-e.deltaY * 0.002))))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const mark = el.scrollTop + el.clientHeight * 0.35
    let current = 1
    for (const child of Array.from(el.children) as HTMLElement[]) {
      const n = Number(child.dataset.page)
      if (!n) continue
      if (child.offsetTop <= mark) current = n
      else break
    }
    if (current !== page) {
      setPage(current)
      setPageInput(String(current))
    }
  }

  const goTo = (n: number) => {
    const el = scroller.current
    const p = Math.max(1, Math.min(total, n))
    const child = el?.querySelector<HTMLElement>(`[data-page="${p}"]`)
    if (el && child) el.scrollTo({ top: child.offsetTop - 16, behavior: 'smooth' })
    setPageInput(String(p))
  }

  const zoom = (k: number) => {
    setMode('custom')
    applyScale(scale * k)
  }

  return (
    <Pane
      tools={
        <>
          <ToolBtn onClick={() => goTo(page - 1)} title="Предыдущая страница" disabled={page <= 1}>
            <ChevronUp size={15} />
          </ToolBtn>
          <ToolBtn onClick={() => goTo(page + 1)} title="Следующая страница" disabled={page >= total}>
            <ChevronDown size={15} />
          </ToolBtn>
          <input
            className="fv-page-input selectable"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && goTo(Number(pageInput) || 1)}
            onBlur={() => setPageInput(String(page))}
          />
          <ToolNote>из {total}</ToolNote>
          {ai && <ToolNote>PDF-часть файла Illustrator</ToolNote>}
          <div className="ml-auto flex items-center gap-1">
            <ToolBtn onClick={() => zoom(1 / 1.2)} title="Уменьшить">
              <Minus size={15} />
            </ToolBtn>
            <ToolNote>{Math.round(scale * 100)}%</ToolNote>
            <ToolBtn onClick={() => zoom(1.2)} title="Увеличить">
              <Plus size={15} />
            </ToolBtn>
            <ToolBtn onClick={() => setMode('width')} title="По ширине" active={mode === 'width'}>
              <MoveHorizontal size={15} />
            </ToolBtn>
            <ToolBtn onClick={() => setMode('page')} title="Страница целиком" active={mode === 'page'}>
              <Maximize size={14} />
            </ToolBtn>
          </div>
        </>
      }
    >
      <div ref={scroller} className="fv-scroll fv-pdf" onScroll={onScroll}>
        {Array.from({ length: total }, (_, i) => (
          <PdfPage key={i} pdf={pdf} doc={doc} n={i + 1} scale={scale} estW={w} estH={h} root={scroller} />
        ))}
      </div>
    </Pane>
  )
}

function PdfPage({
  pdf,
  doc,
  n,
  scale,
  estW,
  estH,
  root,
}: {
  pdf: PdfMod
  doc: PDFDocumentProxy
  n: number
  scale: number
  estW: number
  estH: number
  root: RefObject<HTMLDivElement | null>
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: estW, h: estH })
  const [near, setNear] = useState(false)
  const [error, setError] = useState(false)

  // рисуем только страницы рядом с видимой областью — иначе большие PDF съедят память
  useEffect(() => {
    const el = box.current
    if (!el) return
    const io = new IntersectionObserver((es) => setNear(es.some((e) => e.isIntersecting)), {
      root: root.current,
      rootMargin: '1200px 0px',
    })
    io.observe(el)
    return () => io.disconnect()
  }, [root])

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    if (!near) {
      c.width = 0
      c.height = 0
      return
    }
    let task: ReturnType<PdfMod['renderPage']> | null = null
    let alive = true
    void doc
      .getPage(n)
      .then((page) => {
        if (!alive) return
        const vp = page.getViewport({ scale: 1 })
        setSize((s) => (s.w === vp.width && s.h === vp.height ? s : { w: vp.width, h: vp.height }))
        task = pdf.renderPage(page, c, scale)
        return task.promise
      })
      .catch((e: unknown) => {
        if (alive && !(e instanceof Error && e.name === 'RenderingCancelledException')) setError(true)
      })
    return () => {
      alive = false
      task?.cancel()
    }
  }, [near, scale, doc, n, pdf])

  return (
    <div ref={box} className="fv-pdf-page" data-page={n} style={{ width: size.w * scale, height: size.h * scale }}>
      <canvas ref={canvas} />
      {error && <div className="fv-pdf-err">Страница {n} не отрисовалась</div>}
      <span className="fv-pdf-no">{n}</span>
    </div>
  )
}
