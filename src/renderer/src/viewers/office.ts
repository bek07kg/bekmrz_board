/**
 * Офисные форматы: Word (mammoth), таблицы (SheetJS), PowerPoint (zip + XML).
 * Модуль грузится лениво; тяжёлые библиотеки — ещё одним import() внутри.
 */
import { strFromU8, unzipSync } from 'fflate'
import type { WorkBook, WorkSheet } from 'xlsx'

// ── Word ───────────────────────────────────────────────────

async function mammoth() {
  const mod = await import('mammoth/mammoth.browser.js')
  return (mod.default ?? mod) as typeof import('mammoth')
}

export async function docxToHtml(buf: ArrayBuffer): Promise<{ html: string; messages: string[] }> {
  const m = await mammoth()
  const r = await m.convertToHtml({ arrayBuffer: buf.slice(0) })
  return { html: r.value, messages: r.messages.map((x) => x.message) }
}

export async function docxText(buf: ArrayBuffer): Promise<string> {
  const m = await mammoth()
  const r = await m.extractRawText({ arrayBuffer: buf.slice(0) })
  return r.value
}

// ── Таблицы ────────────────────────────────────────────────

export type XLSXModule = typeof import('xlsx')

export async function readWorkbook(buf: ArrayBuffer): Promise<{ XLSX: XLSXModule; wb: WorkBook }> {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true, dense: true })
  return { XLSX, wb }
}

export function sheetRows(
  XLSX: XLSXModule,
  ws: WorkSheet | undefined,
  maxRows: number,
  maxCols: number,
): { rows: string[][]; totalRows: number; totalCols: number } {
  const ref = ws?.['!ref']
  if (!ws || !ref) return { rows: [], totalRows: 0, totalCols: 0 }
  const range = XLSX.utils.decode_range(ref)
  const totalRows = range.e.r - range.s.r + 1
  const totalCols = range.e.c - range.s.c + 1
  const limited = {
    s: { r: range.s.r, c: range.s.c },
    e: { r: Math.min(range.e.r, range.s.r + maxRows - 1), c: Math.min(range.e.c, range.s.c + maxCols - 1) },
  }
  const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: '', blankrows: true, range: limited })
  return { rows: rows.map((r) => r.map((v) => (v == null ? '' : String(v)))), totalRows, totalCols }
}

// ── PowerPoint ─────────────────────────────────────────────

export interface Slide {
  n: number
  title: string
  paras: string[]
  images: string[]
}

const xml = (data: Uint8Array) => new DOMParser().parseFromString(strFromU8(data), 'application/xml')

/** Путь относительно папки файла: ('ppt/slides', '../media/a.png') → 'ppt/media/a.png'. */
function resolvePath(dir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = dir.split('/').filter(Boolean)
  for (const p of target.split('/')) {
    if (p === '..') parts.pop()
    else if (p !== '.') parts.push(p)
  }
  return parts.join('/')
}

function rels(data: Uint8Array | undefined, dir: string): Map<string, string> {
  const out = new Map<string, string>()
  if (!data) return out
  for (const r of Array.from(xml(data).getElementsByTagName('Relationship'))) {
    const id = r.getAttribute('Id')
    const target = r.getAttribute('Target')
    if (id && target && r.getAttribute('TargetMode') !== 'External') out.set(id, resolvePath(dir, target))
  }
  return out
}

const IMG_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

/** Разобрать презентацию: тексты слайдов, картинки (blob-адреса), обложка. revoke() — освободить картинки. */
export function parsePptx(buf: ArrayBuffer, withImages: boolean): { slides: Slide[]; cover: string | null; revoke: () => void } {
  const files = unzipSync(new Uint8Array(buf), {
    filter: (f) =>
      /^ppt\/slides\/slide\d+\.xml$/.test(f.name) ||
      /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(f.name) ||
      f.name === 'ppt/presentation.xml' ||
      f.name === 'ppt/_rels/presentation.xml.rels' ||
      /^docProps\/thumbnail\.(jpe?g|png)$/.test(f.name) ||
      (withImages && /^ppt\/media\/[^/]+\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(f.name) && f.originalSize < 25_000_000),
  })
  const urls: string[] = []
  const urlOf = new Map<string, string>()
  const imageUrl = (path: string): string | null => {
    const hit = urlOf.get(path)
    if (hit) return hit
    const data = files[path]
    if (!data) return null
    const ext = path.split('.').pop()?.toLowerCase() ?? ''
    const u = URL.createObjectURL(new Blob([data as BlobPart], { type: IMG_MIME[ext] ?? '' }))
    urls.push(u)
    urlOf.set(path, u)
    return u
  }

  // порядок слайдов — из presentation.xml
  let order: string[] = []
  const pres = files['ppt/presentation.xml']
  if (pres) {
    const pr = rels(files['ppt/_rels/presentation.xml.rels'], 'ppt')
    order = Array.from(xml(pres).getElementsByTagName('p:sldId'))
      .map((s) => pr.get(s.getAttribute('r:id') ?? '') ?? '')
      .filter((p) => !!files[p])
  }
  if (!order.length) {
    order = Object.keys(files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1]) - Number(/(\d+)\.xml$/.exec(b)?.[1]))
  }

  const slides: Slide[] = order.map((path, i) => {
    const doc = xml(files[path])
    const name = path.split('/').pop() ?? ''
    const r = rels(files[`ppt/slides/_rels/${name}.rels`], 'ppt/slides')
    let title = ''
    const paras: string[] = []
    for (const sp of Array.from(doc.getElementsByTagName('p:sp'))) {
      const ph = sp.getElementsByTagName('p:ph')[0]
      const type = ph?.getAttribute('type') ?? ''
      const texts = Array.from(sp.getElementsByTagName('a:p'))
        .map((p) =>
          Array.from(p.getElementsByTagName('a:t'))
            .map((t) => t.textContent ?? '')
            .join(''),
        )
        .map((s) => s.trim())
        .filter(Boolean)
      if (!title && (type === 'title' || type === 'ctrTitle')) title = texts.join(' ')
      else paras.push(...texts)
    }
    // текст в таблицах и группах, не попавший в p:sp
    if (!paras.length && !title) {
      paras.push(
        ...Array.from(doc.getElementsByTagName('a:p'))
          .map((p) =>
            Array.from(p.getElementsByTagName('a:t'))
              .map((t) => t.textContent ?? '')
              .join('')
              .trim(),
          )
          .filter(Boolean),
      )
    }
    if (!title && paras.length) title = paras.shift() as string
    const images = withImages
      ? Array.from(doc.getElementsByTagName('a:blip'))
          .map((b) => r.get(b.getAttribute('r:embed') ?? '') ?? '')
          .map((p) => (p ? imageUrl(p) : null))
          .filter((u): u is string => !!u)
      : []
    return { n: i + 1, title, paras, images: [...new Set(images)] }
  })

  const coverPath = Object.keys(files).find((k) => k.startsWith('docProps/thumbnail.'))
  const cover = coverPath ? imageUrl(coverPath) : null
  return { slides, cover, revoke: () => urls.forEach((u) => URL.revokeObjectURL(u)) }
}
