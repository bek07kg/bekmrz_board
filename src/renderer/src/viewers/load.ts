/**
 * Чтение файлов вложений через протокол spider-file:// (fetch + Range) с небольшим кэшем.
 */
import { kindOf, sniffKind, type ViewKind } from './formats'

export class ReadError extends Error {}

const explain = (e: unknown): Error => {
  if (e instanceof ReadError) return e
  const msg = e instanceof Error ? e.message : String(e)
  if (/failed to fetch|network|cors|not allowed/i.test(msg)) {
    return new ReadError('Не удалось прочитать файл. Если программа только что обновилась — перезапустите её.')
  }
  return new ReadError(msg)
}

async function get(url: string, init?: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (e) {
    throw explain(e)
  }
  if (res.status === 404) throw new ReadError('Файл не найден в папке данных.')
  if (!res.ok) throw new ReadError(`Не удалось прочитать файл (${res.status}).`)
  return res
}

// ── Целиком ────────────────────────────────────────────────

const MAX_CACHE_BYTES = 96 * 1024 * 1024
const bytesCache = new Map<string, { p: Promise<ArrayBuffer>; size: number }>()

function trimCache() {
  let total = 0
  for (const v of bytesCache.values()) total += v.size
  for (const [k, v] of bytesCache) {
    if (total <= MAX_CACHE_BYTES || bytesCache.size <= 1) break
    total -= v.size
    bytesCache.delete(k)
  }
}

/** Всё содержимое файла (результат кэшируется; не изменяйте полученный буфер — делайте копию). */
export function fetchBytes(url: string): Promise<ArrayBuffer> {
  const hit = bytesCache.get(url)
  if (hit) {
    bytesCache.delete(url)
    bytesCache.set(url, hit) // свежий в конец очереди
    return hit.p
  }
  const entry = { p: Promise.resolve(new ArrayBuffer(0)), size: 0 }
  entry.p = get(url)
    .then((r) => r.arrayBuffer())
    .then((buf) => {
      entry.size = buf.byteLength
      trimCache()
      return buf
    })
    .catch((e) => {
      bytesCache.delete(url)
      throw explain(e)
    })
  bytesCache.set(url, entry)
  return entry.p
}

// ── Кусок и размер ─────────────────────────────────────────

/** Первые байты файла (Range). total — полный размер, если сервер сообщил. */
export async function fetchHead(url: string, length: number): Promise<{ bytes: Uint8Array; total: number | null }> {
  const cached = bytesCache.get(url)
  if (cached && cached.size) {
    const buf = await cached.p
    return { bytes: new Uint8Array(buf, 0, Math.min(length, buf.byteLength)), total: buf.byteLength }
  }
  const res = await get(url, { headers: { Range: `bytes=0-${Math.max(0, length - 1)}` } })
  const total = totalFrom(res)
  const buf = await res.arrayBuffer()
  // сервер мог проигнорировать Range и отдать всё
  return { bytes: new Uint8Array(buf, 0, Math.min(length, buf.byteLength)), total: total ?? (res.status === 200 ? buf.byteLength : null) }
}

function totalFrom(res: Response): number | null {
  const cr = /\/(\d+)\s*$/.exec(res.headers.get('content-range') ?? '')
  if (cr) return Number(cr[1])
  if (res.status === 200) {
    const len = Number(res.headers.get('content-length'))
    if (Number.isFinite(len) && len >= 0 && res.headers.has('content-length')) return len
  }
  return null
}

const sizeCache = new Map<string, Promise<number | null>>()

/** Размер файла в байтах (или null). */
export function fetchSize(url: string): Promise<number | null> {
  let p = sizeCache.get(url)
  if (!p) {
    p = get(url, { headers: { Range: 'bytes=0-0' } })
      .then((res) => {
        const t = totalFrom(res)
        void res.body?.cancel().catch(() => {})
        return t
      })
      .catch(() => {
        sizeCache.delete(url)
        return null
      })
    sizeCache.set(url, p)
  }
  return p
}

// ── Текст ──────────────────────────────────────────────────

/** Декодировать текст: UTF-8 / UTF-16 по BOM, иначе UTF-8, а если он не сходится — Windows-1251. */
export function decodeText(input: ArrayBuffer | Uint8Array): string {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b)
  } catch {
    // обрезанный на середине символа кусок — тоже UTF-8; проверяем без хвоста
    try {
      const s = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, Math.max(0, b.length - 4)))
      return s + new TextDecoder('utf-8').decode(b.subarray(Math.max(0, b.length - 4)))
    } catch {
      return new TextDecoder('windows-1251').decode(b)
    }
  }
}

/** Текст файла; если файл больше limit байт — только начало (truncated = true). */
export async function fetchText(url: string, limit = 8 * 1024 * 1024): Promise<{ text: string; truncated: boolean; size: number | null }> {
  const { bytes, total } = await fetchHead(url, limit)
  const truncated = total !== null ? total > bytes.length : bytes.length >= limit
  let b = bytes
  if (truncated) {
    // не резать посреди строки
    const nl = b.lastIndexOf(10)
    if (nl > b.length * 0.8) b = b.subarray(0, nl)
  }
  return { text: decodeText(b), truncated, size: total }
}

// ── Вид файла ──────────────────────────────────────────────

const kindCache = new Map<string, Promise<ViewKind>>()

/** Вид файла: по имени/MIME, а если неизвестно — по первым байтам. */
export function resolveKind(url: string, name: string, mime: string): Promise<ViewKind> {
  const k = kindOf(name, mime)
  if (k !== 'unknown') return Promise.resolve(k)
  let p = kindCache.get(url)
  if (!p) {
    p = fetchHead(url, 4096)
      .then(({ bytes }) => sniffKind(bytes))
      .catch(() => 'unknown' as ViewKind)
    kindCache.set(url, p)
  }
  return p
}

// ── Размер для подписи ─────────────────────────────────────

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  const units = ['КБ', 'МБ', 'ГБ', 'ТБ']
  let v = bytes / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)} ${units[i]}`
}

/** Blob-адрес для байтов (не забывайте URL.revokeObjectURL). */
export const blobUrl = (data: BlobPart, type = '') => URL.createObjectURL(new Blob([data], { type }))
