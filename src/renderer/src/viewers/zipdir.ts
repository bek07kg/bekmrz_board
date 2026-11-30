/**
 * Оглавление ZIP-архива по центральному каталогу — без распаковки содержимого.
 * Подходит и для контейнеров на основе zip: docx/xlsx/pptx, .sketch, .fig, .xd, .epub, .jar…
 * Чистый модуль (без React/DOM).
 */

export interface ZipEntry {
  name: string
  size: number
  compressedSize: number
  dir: boolean
  /** Дата изменения (из DOS-времени) или null. */
  date: Date | null
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

export const isZip = (b: Uint8Array) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5) && (b[3] === 4 || b[3] === 6)

function decodeName(bytes: Uint8Array, utf8Flag: boolean): string {
  if (utf8Flag) return new TextDecoder('utf-8').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // архивы из Проводника Windows с русскими именами — в кодировке OEM (cp866)
    try {
      return new TextDecoder('ibm866').decode(bytes)
    } catch {
      return new TextDecoder('latin1').decode(bytes)
    }
  }
}

function dosDate(time: number, date: number): Date | null {
  if (!date) return null
  const d = new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Список файлов архива. Бросает ошибку, если это не zip. */
export function listZip(b: Uint8Array): ZipEntry[] {
  // конец центрального каталога: сигнатура 0x06054b50 в последних 64 КБ
  let eocd = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Не похоже на zip-архив')
  let count = u16(b, eocd + 10)
  let offset = u32(b, eocd + 16)
  // ZIP64
  if (offset === 0xffffffff || count === 0xffff) {
    const loc = eocd - 20
    if (loc >= 0 && u32(b, loc) === 0x07064b50) {
      const z64 = Number(new DataView(b.buffer, b.byteOffset + loc + 8, 8).getBigUint64(0, true))
      if (u32(b, z64) === 0x06064b50) {
        const dv = new DataView(b.buffer, b.byteOffset + z64, 56)
        count = Number(dv.getBigUint64(32, true))
        offset = Number(dv.getBigUint64(48, true))
      }
    }
  }
  const out: ZipEntry[] = []
  let p = offset
  for (let k = 0; k < count && p + 46 <= b.length; k++) {
    if (u32(b, p) !== 0x02014b50) break
    const flags = u16(b, p + 8)
    const time = u16(b, p + 12)
    const date = u16(b, p + 14)
    let csize = u32(b, p + 20)
    let size = u32(b, p + 24)
    const nlen = u16(b, p + 28)
    const xlen = u16(b, p + 30)
    const clen = u16(b, p + 32)
    const name = decodeName(b.subarray(p + 46, p + 46 + nlen), (flags & 0x800) !== 0)
    // ZIP64-размеры в extra-поле
    if (size === 0xffffffff || csize === 0xffffffff) {
      let x = p + 46 + nlen
      const xend = x + xlen
      while (x + 4 <= xend) {
        const id = u16(b, x)
        const len = u16(b, x + 2)
        if (id === 1) {
          const dv = new DataView(b.buffer, b.byteOffset + x + 4, len)
          let o = 0
          if (size === 0xffffffff && o + 8 <= len) {
            size = Number(dv.getBigUint64(o, true))
            o += 8
          }
          if (csize === 0xffffffff && o + 8 <= len) csize = Number(dv.getBigUint64(o, true))
          break
        }
        x += 4 + len
      }
    }
    out.push({ name, size, compressedSize: csize, dir: name.endsWith('/'), date: dosDate(time, date) })
    p += 46 + nlen + xlen + clen
  }
  return out
}
