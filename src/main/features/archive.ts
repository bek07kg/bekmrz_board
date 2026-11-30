/**
 * Архив переноса `.spider`: база + все прикреплённые файлы в одном файле.
 * Без зависимостей от Electron — поэтому модуль можно проверить обычным Node.
 *
 * Простой потоковый формат без ограничений на размер (видео по несколько ГБ — не проблема):
 *   'SPIDERA1'                                   — 8 байт, признак архива
 *   записи: [u8 тип][u16 длина имени][имя UTF-8][u64 размер][данные]
 *     тип 1 — база (data.db), тип 2 — прикреплённый файл (имя как в папке files)
 *   [u8 0]                                       — конец архива
 */
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

const removeIfExists = (file: string) => rmSync(file, { force: true })
const ARCHIVE_MAGIC = Buffer.from('SPIDERA1', 'ascii')

const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'ascii')
const ENTRY_END = 0
const ENTRY_DB = 1
const ENTRY_FILE = 2

function entryHeader(type: number, name: string, size: number): Buffer {
  const nameBuf = Buffer.from(name, 'utf8')
  const h = Buffer.alloc(1 + 2 + nameBuf.length + 8)
  h.writeUInt8(type, 0)
  h.writeUInt16LE(nameBuf.length, 1)
  nameBuf.copy(h, 3)
  h.writeBigUInt64LE(BigInt(size), 3 + nameBuf.length)
  return h
}

function writeChunk(ws: NodeJS.WritableStream, buf: Buffer): Promise<void> {
  return new Promise((resolve, reject) => ws.write(buf, (err) => (err ? reject(err) : resolve())))
}

/** Записать архив во временный файл и переименовать — недописанный архив никогда не выглядит готовым. */
export async function writeArchive(target: string, dbFile: string, files: { file: string; path: string }[]): Promise<void> {
  const tmp = `${target}.tmp`
  removeIfExists(tmp)
  const ws = createWriteStream(tmp)
  const finished = new Promise<void>((resolve, reject) => {
    ws.on('finish', resolve)
    ws.on('error', reject)
  })
  try {
    await writeChunk(ws, ARCHIVE_MAGIC)
    const put = async (type: number, name: string, path: string) => {
      const size = statSync(path).size
      await writeChunk(ws, entryHeader(type, name, size))
      if (size > 0) await pipeline(createReadStream(path, { start: 0, end: size - 1 }), ws, { end: false })
    }
    await put(ENTRY_DB, 'data.db', dbFile)
    for (const f of files) await put(ENTRY_FILE, f.file, f.path)
    await writeChunk(ws, Buffer.from([ENTRY_END]))
    ws.end()
    await finished
    renameSync(tmp, target)
  } catch (err) {
    ws.destroy()
    removeIfExists(tmp)
    throw err
  }
}

/** Что за файл: архив Spider, голая база SQLite или что-то другое. */
export async function sniff(file: string): Promise<'archive' | 'sqlite' | 'unknown'> {
  const fh = await open(file, 'r')
  try {
    const buf = Buffer.alloc(16)
    const { bytesRead } = await fh.read(buf, 0, 16, 0)
    if (bytesRead >= 8 && buf.subarray(0, 8).equals(ARCHIVE_MAGIC)) return 'archive'
    if (bytesRead >= 16 && buf.equals(SQLITE_MAGIC)) return 'sqlite'
    return 'unknown'
  } finally {
    await fh.close()
  }
}

/**
 * Распаковать архив: базу — в dbOut, файлы — прямо в папку файлов (имена — уникальные id,
 * уже существующие с тем же размером пропускаем). Лишние файлы, если загрузка не удастся,
 * потом уберёт reconcileFiles.
 */
export async function extractArchive(
  source: string,
  dbOut: string,
  dir: string,
  isSafeName: (name: string) => boolean,
): Promise<void> {
  const total = statSync(source).size

  const fh = await open(source, 'r')
  let gotDb = false
  try {
    let pos = ARCHIVE_MAGIC.length
    const read = async (n: number): Promise<Buffer> => {
      const buf = Buffer.alloc(n)
      const { bytesRead } = await fh.read(buf, 0, n, pos)
      if (bytesRead < n) throw new Error('Архив обрезан или повреждён.')
      pos += n
      return buf
    }
    for (;;) {
      const type = (await read(1)).readUInt8(0)
      if (type === ENTRY_END) break
      if (type !== ENTRY_DB && type !== ENTRY_FILE) throw new Error('Архив повреждён (неизвестная запись).')
      const name = (await read((await read(2)).readUInt16LE(0))).toString('utf8')
      const size = Number((await read(8)).readBigUInt64LE(0))
      if (pos + size > total) throw new Error('Архив обрезан или повреждён.')
      const copy = async (to: string) => {
        const part = `${to}.part`
        if (size > 0) await pipeline(createReadStream(source, { start: pos, end: pos + size - 1 }), createWriteStream(part))
        else await (await open(part, 'w')).close()
        renameSync(part, to)
      }
      if (type === ENTRY_DB) {
        await copy(dbOut)
        gotDb = true
      } else {
        if (!isSafeName(name)) throw new Error('Архив повреждён (недопустимое имя файла).')
        const to = join(dir, name)
        if (!(existsSync(to) && statSync(to).size === size)) await copy(to)
      }
      pos += size
    }
  } finally {
    await fh.close()
  }
  if (!gotDb) throw new Error('В архиве нет базы данных Spider.')
}

