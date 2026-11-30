/**
 * Данные для превью файлов (первая страница PDF, начало текста, мини-схема, кадр 3D-модели…).
 * Считаются лениво и кэшируются в памяти на время работы программы.
 */
import { detectDelimiter, parseCsv } from './csv'
import { extOf, langOf, plural, type ViewKind } from './formats'
import { markdownToHtml } from './markdown'
import { fetchBytes, fetchSize, fetchText } from './load'
import { parseSchema, type SchemaModel } from './schema/parse'
import { listZip } from './zipdir'

export type ThumbData =
  | { t: 'img'; src: string; bg: 'paper' | 'dark' | 'checker' }
  | { t: 'code'; text: string; lang: string }
  | { t: 'md'; html: string }
  | { t: 'table'; rows: string[][] }
  | { t: 'schema'; model: SchemaModel }
  | { t: 'doc'; title?: string; text: string }
  | { t: 'list'; items: string[] }

export interface Thumb {
  data: ThumbData | null
  /** Короткая подпись: «12 стр.», «7 таблиц», «3 листа». */
  meta?: string
}

const MB = 1024 * 1024
const cache = new Map<string, Promise<Thumb>>()

// не больше двух тяжёлых превью одновременно — чтобы папка с сотней файлов не подвешивала интерфейс
let running = 0
const queue: (() => void)[] = []
async function limited<T>(job: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((r) => queue.push(r))
  running++
  try {
    return await job()
  } finally {
    running--
    queue.shift()?.()
  }
}

export function getThumb(url: string, name: string, kind: ViewKind): Promise<Thumb> {
  const key = `${url}|${kind}`
  let p = cache.get(key)
  if (!p) {
    p = limited(() => compute(url, name, kind)).catch((e: unknown) => {
      console.warn('[viewer] превью не получилось:', name, e)
      return { data: null }
    })
    cache.set(key, p)
  }
  return p
}

const firstLines = (s: string, n: number) => s.split('\n', n).join('\n')

async function compute(url: string, name: string, kind: ViewKind): Promise<Thumb> {
  const ext = extOf(name)
  const sizeLimit = async (limit: number) => {
    const size = await fetchSize(url)
    return size !== null && size > limit
  }

  switch (kind) {
    case 'pdf': {
      if (await sizeLimit(120 * MB)) return { data: null }
      const [pdf, buf] = await Promise.all([import('./pdf'), fetchBytes(url)])
      const { src, pages } = await pdf.pdfThumb(buf)
      return { data: { t: 'img', src, bg: 'paper' }, meta: `${pages} стр.` }
    }

    case 'schema':
    case 'json':
    case 'text': {
      const { text, truncated } = await fetchText(url, kind === 'text' ? 256 * 1024 : 4 * MB)
      const codeFile = kind === 'text' && !['plain', 'sql', 'log'].includes(langOf(name))
      const model = truncated || codeFile ? null : parseSchema(text, kind === 'schema' ? ext : kind === 'json' ? 'json' : '')
      if (model) {
        return {
          data: { t: 'schema', model },
          meta: `${plural(model.tables.length, 'таблица', 'таблицы', 'таблиц')} · ${plural(model.relations.length, 'связь', 'связи', 'связей')}`,
        }
      }
      if (kind === 'json') {
        try {
          const pretty = JSON.stringify(JSON.parse(text), null, 2)
          return { data: { t: 'code', text: firstLines(pretty, 40), lang: 'json' } }
        } catch {
          /* показать как есть */
        }
      }
      const lines = text.split('\n').length
      return {
        data: { t: 'code', text: firstLines(text, 40).slice(0, 6000), lang: kind === 'json' ? 'json' : langOf(name) },
        meta: truncated ? undefined : plural(lines, 'строка', 'строки', 'строк'),
      }
    }

    case 'html': {
      const { text } = await fetchText(url, 64 * 1024)
      return { data: { t: 'code', text: firstLines(text, 40).slice(0, 6000), lang: 'markup' } }
    }

    case 'markdown': {
      const { text } = await fetchText(url, 32 * 1024)
      return { data: { t: 'md', html: markdownToHtml(firstLines(text, 60).slice(0, 5000)) } }
    }

    case 'csv': {
      const { text, truncated } = await fetchText(url, 128 * 1024)
      const { rows } = parseCsv(text, detectDelimiter(text, ext), 16)
      const total = truncated ? undefined : text.split('\n').filter((l) => l.trim()).length
      return {
        data: { t: 'table', rows: rows.map((r) => r.slice(0, 10)) },
        meta: total ? plural(total, 'строка', 'строки', 'строк') : undefined,
      }
    }

    case 'docx': {
      if (await sizeLimit(60 * MB)) return { data: null }
      const [office, buf] = await Promise.all([import('./office'), fetchBytes(url)])
      const text = (await office.docxText(buf)).trim()
      const [title, ...rest] = text.split(/\n+/)
      return { data: { t: 'doc', title, text: rest.join('\n').slice(0, 1500) } }
    }

    case 'sheet': {
      if (await sizeLimit(40 * MB)) return { data: null }
      const [office, buf] = await Promise.all([import('./office'), fetchBytes(url)])
      const { XLSX, wb } = await office.readWorkbook(buf)
      const { rows } = office.sheetRows(XLSX, wb.Sheets[wb.SheetNames[0]], 16, 10)
      return {
        data: { t: 'table', rows },
        meta: wb.SheetNames.length > 1 ? plural(wb.SheetNames.length, 'лист', 'листа', 'листов') : undefined,
      }
    }

    case 'pptx': {
      if (await sizeLimit(150 * MB)) return { data: null }
      const [office, buf] = await Promise.all([import('./office'), fetchBytes(url)])
      const { slides, cover } = office.parsePptx(buf, false)
      const meta = plural(slides.length, 'слайд', 'слайда', 'слайдов')
      if (cover) return { data: { t: 'img', src: cover, bg: 'paper' }, meta }
      const s = slides[0]
      return { data: s ? { t: 'doc', title: s.title, text: s.paras.join('\n') } : null, meta }
    }

    case 'psd': {
      const big = await sizeLimit(60 * MB)
      const [design, buf] = await Promise.all([import('./design'), fetchBytes(url)])
      const info = await design.readPsdFile(buf, !big)
      if (!info.canvas) return { data: null }
      return {
        data: { t: 'img', src: design.canvasThumb(info.canvas), bg: 'checker' },
        meta: `${info.width}×${info.height}`,
      }
    }

    case 'design': {
      if (await sizeLimit(300 * MB)) return { data: null }
      const [design, buf] = await Promise.all([import('./design'), fetchBytes(url)])
      const info = design.readDesignFile(buf)
      if (!info.preview) return { data: null }
      return { data: { t: 'img', src: info.preview, bg: 'dark' }, meta: info.title ?? undefined }
    }

    case 'model': {
      if (await sizeLimit(80 * MB)) return { data: null }
      const [m, buf] = await Promise.all([import('./model3d'), fetchBytes(url)])
      const { src, stats } = await m.modelSnapshot(buf, ext || 'glb')
      return {
        data: { t: 'img', src, bg: 'dark' },
        meta: stats.triangles ? `${stats.triangles.toLocaleString('ru')} треуг.` : undefined,
      }
    }

    case 'zip': {
      if (await sizeLimit(100 * MB)) return { data: null }
      const entries = listZip(new Uint8Array(await fetchBytes(url))).filter((e) => !e.dir)
      return {
        data: { t: 'list', items: entries.slice(0, 12).map((e) => e.name) },
        meta: plural(entries.length, 'файл', 'файла', 'файлов'),
      }
    }

    default:
      return { data: null }
  }
}
