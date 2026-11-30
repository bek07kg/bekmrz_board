/**
 * Файлы дизайна: Photoshop (.psd/.psb через ag-psd) и контейнеры Figma/Sketch/XD (zip с картинкой-превью).
 * Модуль грузится лениво.
 */
import { strFromU8, unzipSync } from 'fflate'
import { isZip, listZip, type ZipEntry } from './zipdir'

// ── Photoshop ──────────────────────────────────────────────

export interface PsdInfo {
  canvas: HTMLCanvasElement | null
  /** true — показана только маленькая миниатюра из файла (полной картинки нет). */
  thumbOnly: boolean
  width: number
  height: number
  layers: { name: string; depth: number; hidden: boolean; group: boolean }[]
  layerCount: number
}

interface PsdLayer {
  name?: string
  hidden?: boolean
  children?: PsdLayer[]
}

export async function readPsdFile(buf: ArrayBuffer, composite = true): Promise<PsdInfo> {
  const { readPsd } = await import('ag-psd')
  const psd = readPsd(buf, {
    skipLayerImageData: true,
    skipCompositeImageData: !composite,
    skipThumbnail: false,
    throwForMissingFeatures: false,
    logMissingFeatures: false,
  })
  const layers: PsdInfo['layers'] = []
  let layerCount = 0
  const walk = (list: PsdLayer[] | undefined, depth: number) => {
    // в PSD слои снизу вверх — показываем как в Photoshop, сверху вниз
    for (const l of [...(list ?? [])].reverse()) {
      layerCount++
      if (layers.length < 500) layers.push({ name: l.name || 'Слой', depth, hidden: !!l.hidden, group: !!l.children })
      if (l.children) walk(l.children, depth + 1)
    }
  }
  walk(psd.children as PsdLayer[] | undefined, 0)
  const full = composite ? (psd.canvas ?? null) : null
  const thumb = (psd.imageResources?.thumbnail as HTMLCanvasElement | undefined) ?? null
  return {
    canvas: full ?? thumb,
    thumbOnly: !full && !!thumb,
    width: psd.width,
    height: psd.height,
    layers,
    layerCount,
  }
}

export function canvasToUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(URL.createObjectURL(b)) : reject(new Error('Не удалось получить картинку'))), 'image/png'),
  )
}

/** Уменьшенная копия canvas в data-URL (для превью). */
export function canvasThumb(canvas: HTMLCanvasElement, max = 480): string {
  const k = Math.min(1, max / Math.max(canvas.width, canvas.height))
  if (k >= 1) return canvas.toDataURL('image/png')
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(canvas.width * k))
  c.height = Math.max(1, Math.round(canvas.height * k))
  const ctx = c.getContext('2d')
  ctx?.drawImage(canvas, 0, 0, c.width, c.height)
  return c.toDataURL('image/png')
}

// ── Figma / Sketch / XD ────────────────────────────────────

export interface DesignPage {
  name: string
  artboards: string[]
}

export interface DesignInfo {
  zip: boolean
  /** blob-адрес встроенного превью или null */
  preview: string | null
  previewName: string | null
  pages: DesignPage[]
  title: string | null
  entries: number
  images: number
  /** Первые байты, если это не zip (например, старый .fig «fig-kiwi»). */
  signature: string
}

const PREFERRED = [
  'thumbnail.png',
  'thumbnail.jpg',
  'previews/preview.png',
  'previews/preview.jpg',
  'preview.png',
  'renditions/thumbnail.png',
  'thumbnails/thumbnail.png',
  'quicklook/thumbnail.png',
]

function pickPreview(entries: ZipEntry[]): ZipEntry | null {
  const imgs = entries.filter((e) => !e.dir && /\.(png|jpe?g|webp)$/i.test(e.name))
  for (const p of PREFERRED) {
    const hit = imgs.find((e) => e.name.toLowerCase() === p)
    if (hit) return hit
  }
  const named = imgs.filter((e) => /preview|thumb|rendition/i.test(e.name)).sort((a, b) => b.size - a.size)
  if (named.length) return named[0]
  return imgs.sort((a, b) => b.size - a.size)[0] ?? null
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

export function readDesignFile(buf: ArrayBuffer): DesignInfo {
  const b = new Uint8Array(buf)
  const signature = String.fromCharCode(...b.subarray(0, 8)).replace(/[^\x20-\x7e]/g, '.')
  if (!isZip(b)) return { zip: false, preview: null, previewName: null, pages: [], title: null, entries: 0, images: 0, signature }
  const entries = listZip(b)
  const pick = pickPreview(entries)
  const metaNames = new Set(['meta.json', 'manifest', 'document.json'])
  const files = unzipSync(b, {
    filter: (f) => f.name === pick?.name || (metaNames.has(f.name) && f.originalSize < 4_000_000),
  })
  let preview: string | null = null
  if (pick && files[pick.name]) {
    const ext = pick.name.split('.').pop()?.toLowerCase() ?? 'png'
    preview = URL.createObjectURL(new Blob([files[pick.name] as BlobPart], { type: MIME[ext] ?? 'image/png' }))
  }
  const pages: DesignPage[] = []
  let title: string | null = null
  const json = (name: string): Record<string, unknown> | null => {
    try {
      return files[name] ? (JSON.parse(strFromU8(files[name])) as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  // Sketch: meta.json → pagesAndArtboards
  const meta = json('meta.json')
  const pa = meta?.pagesAndArtboards as Record<string, { name?: string; artboards?: Record<string, { name?: string }> }> | undefined
  if (pa) {
    for (const p of Object.values(pa)) {
      pages.push({ name: p.name ?? 'Страница', artboards: Object.values(p.artboards ?? {}).map((a) => a.name ?? '') })
    }
  }
  // Figma: meta.json → file_name
  if (typeof meta?.file_name === 'string') title = meta.file_name
  // XD: manifest → name + артборды
  const manifest = json('manifest')
  if (manifest) {
    if (typeof manifest.name === 'string') title = manifest.name
    const children = manifest.children as { name?: string; path?: string; children?: { name?: string; path?: string }[] }[] | undefined
    const artwork = children?.find((c) => c.path === 'artwork' || c.name === 'artwork')
    const boards = (artwork?.children ?? children?.flatMap((c) => c.children ?? []) ?? [])
      .map((c) => c.name ?? '')
      .filter((n) => n && n !== 'pasteboard')
    if (boards.length) pages.push({ name: 'Артборды', artboards: boards })
  }
  return {
    zip: true,
    preview,
    previewName: pick?.name ?? null,
    pages,
    title,
    entries: entries.filter((e) => !e.dir).length,
    images: entries.filter((e) => /\.(png|jpe?g|webp|gif|svg)$/i.test(e.name)).length,
    signature,
  }
}
