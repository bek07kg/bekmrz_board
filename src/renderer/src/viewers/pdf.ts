/** pdf.js: открыть документ и нарисовать страницу. Модуль грузится лениво (import()). */
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export type { PDFDocumentProxy, PDFPageProxy }

// Вспомогательные файлы pdf.js: декодеры картинок (JBIG2 — сканы, JPEG 2000) и шрифты Symbol/ZapfDingbats.
// Отдаются сборщиком как обычные ресурсы; pdf.js получает их через свою фабрику ниже.
const WASM = import.meta.glob('../../../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg}.wasm', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
const FONTS = import.meta.glob('../../../../node_modules/pdfjs-dist/standard_fonts/Foxit{Symbol,Dingbats}.pfb', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>

const byName = (m: Record<string, string>) => new Map(Object.entries(m).map(([k, v]) => [k.split('/').pop() ?? k, v]))
const files = { wasmUrl: byName(WASM), standardFontDataUrl: byName(FONTS) } as Record<string, Map<string, string>>

class BinaryDataFactory {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const url = files[kind]?.get(filename)
    if (!url) throw new Error(`pdf.js: нет файла ${filename}`)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`pdf.js: ${filename} — ${res.status}`)
    return new Uint8Array(await res.arrayBuffer())
  }
}

/** Один воркер на все документы (превью в списке файлов не плодят потоки). */
let worker: InstanceType<typeof pdfjs.PDFWorker> | null = null

/** Открыть PDF из байтов (буфер копируется — pdf.js забирает его в воркер). */
export function openPdf(buf: ArrayBuffer): Promise<PDFDocumentProxy> {
  if (!worker || worker.destroyed) worker = new pdfjs.PDFWorker()
  return pdfjs.getDocument({
    data: new Uint8Array(buf.slice(0)),
    worker,
    useWorkerFetch: false,
    BinaryDataFactory,
    disableAutoFetch: true,
  } as Parameters<typeof pdfjs.getDocument>[0]).promise
}

/** Закрыть документ (общий воркер остаётся). */
export const closePdf = (doc: PDFDocumentProxy) => void doc.loadingTask.destroy().catch(() => {})

/** Нарисовать страницу в canvas с масштабом scale (с учётом плотности пикселей экрана). */
export function renderPage(page: PDFPageProxy, canvas: HTMLCanvasElement, scale: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const viewport = page.getViewport({ scale: scale * dpr })
  // не раздувать огромные страницы (чертежи A0) — ограничение по площади
  const maxPixels = 24_000_000
  const k = viewport.width * viewport.height > maxPixels ? Math.sqrt(maxPixels / (viewport.width * viewport.height)) : 1
  const vp = k < 1 ? page.getViewport({ scale: scale * dpr * k }) : viewport
  canvas.width = Math.floor(vp.width)
  canvas.height = Math.floor(vp.height)
  return page.render({ canvas, viewport: vp, background: '#ffffff' })
}

/** Первая страница картинкой (для превью). */
export async function pdfThumb(buf: ArrayBuffer, width = 420): Promise<{ src: string; pages: number }> {
  const doc = await openPdf(buf)
  try {
    const page = await doc.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const vp = page.getViewport({ scale: width / base.width })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(vp.width)
    canvas.height = Math.floor(vp.height)
    await page.render({ canvas, viewport: vp, background: '#ffffff' }).promise
    return { src: canvas.toDataURL('image/jpeg', 0.85), pages: doc.numPages }
  } finally {
    closePdf(doc)
  }
}
