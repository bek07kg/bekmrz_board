/**
 * Вложения: файлы, картинки и видео у задач и пространств.
 *
 * Сами файлы лежат в папке рядом с базой — `<папка данных>/files` (у dev-версии `files-dev`),
 * имя файла — `<id>.<расширение>`. В базе (таблица attachments) — только описание.
 * Так база остаётся маленькой, а видео любого размера не тормозит программу.
 *
 * Удалённые файлы не стираются сразу, а уходят в `files/.trash` на 15 дней — столько же живут автокопии базы,
 * поэтому восстановление любой автокопии находит свои файлы (см. reconcileFiles).
 *
 * Показ в программе — через свой протокол `spider-file://f/<id>` с поддержкой Range (перемотка видео).
 */
import { randomUUID } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
} from 'node:fs'
import { copyFile, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { app, BrowserWindow, dialog, protocol, shell } from 'electron'
import type { ApiMethods, Attachment, AttachmentKind, AttachmentOwner } from '../../shared/api'
import { dataDir } from '../db'
import { db, now, type Row } from '../repo'

export const FILE_SCHEME = 'spider-file'
const TRASH_DAYS = 15

// ── Папки ──────────────────────────────────────────────────

export function filesDir(): string {
  const dir = join(dataDir(), app.isPackaged ? 'files' : 'files-dev')
  mkdirSync(dir, { recursive: true })
  return dir
}

function trashDir(): string {
  const dir = join(filesDir(), '.trash')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Имя файла в папке: только id и безопасное расширение. */
const SAFE_FILE = /^[0-9a-f-]{36}(\.[a-z0-9]{1,10})?$/

// ── Типы файлов ────────────────────────────────────────────

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/opus',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
  csv: 'text/csv',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

const MIME_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
}

function safeExt(name: string): string {
  const ext = extname(name).toLowerCase()
  return /^\.[a-z0-9]{1,10}$/.test(ext) ? ext : ''
}

function mimeOf(name: string): string {
  return MIME[safeExt(name).slice(1)] ?? 'application/octet-stream'
}

function kindOf(mime: string): AttachmentKind {
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime === 'application/pdf') return 'pdf'
  return 'other'
}

// ── Строки базы ────────────────────────────────────────────

const toAttachment = (r: Row): Attachment => {
  const mime = r.mime as string
  return {
    id: r.id as string,
    taskId: (r.task_id as string | null) ?? null,
    nodeId: (r.node_id as string | null) ?? null,
    name: r.name as string,
    mime,
    kind: kindOf(mime),
    size: Number(r.size),
    createdAt: r.created_at as string,
    url: `${FILE_SCHEME}://f/${r.id as string}`,
    missing: !existsSync(join(filesDir(), r.file as string)),
  }
}

function getRow(id: string): Row {
  const r = db().prepare('SELECT * FROM attachments WHERE id = ?').get(String(id)) as Row | undefined
  if (!r) throw new Error('Файл не найден.')
  return r
}

/** Путь к файлу вложения; ошибка, если файла нет на диске. */
function pathOf(r: Row): string {
  const file = String(r.file)
  if (!SAFE_FILE.test(file)) throw new Error('Некорректное имя файла.')
  const path = join(filesDir(), file)
  if (!existsSync(path)) throw new Error(`Файл «${r.name as string}» отсутствует в папке данных.`)
  return path
}

function checkOwner(owner: AttachmentOwner): { taskId: string | null; nodeId: string | null } {
  if ('taskId' in owner && owner.taskId) {
    if (!db().prepare('SELECT 1 FROM tasks WHERE id = ?').get(owner.taskId)) throw new Error('Задача не найдена.')
    return { taskId: owner.taskId, nodeId: null }
  }
  if ('nodeId' in owner && owner.nodeId) {
    if (!db().prepare('SELECT 1 FROM nodes WHERE id = ?').get(owner.nodeId)) throw new Error('Пространство не найдено.')
    return { taskId: null, nodeId: owner.nodeId }
  }
  throw new Error('Не указано, к чему прикрепить файл.')
}

function cleanName(name: string): string {
  const n = basename(String(name)).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200)
  return n || 'файл'
}

/** Положить файл в папку и записать в базу. `write` копирует/пишет данные в указанный путь. */
async function store(
  owner: AttachmentOwner,
  name: string,
  mime: string,
  write: (target: string) => Promise<void>,
): Promise<Attachment> {
  const o = checkOwner(owner)
  const id = randomUUID()
  const display = cleanName(name)
  const ext = safeExt(display) || MIME_EXT[mime] || ''
  const file = `${id}${ext}`
  const target = join(filesDir(), file)
  const tmp = `${target}.part`
  try {
    await write(tmp)
    renameSync(tmp, target)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw new Error(`Не удалось сохранить «${display}»: ${err instanceof Error ? err.message : String(err)}`)
  }
  const size = statSync(target).size
  db()
    .prepare(
      `INSERT INTO attachments (id, task_id, node_id, name, mime, size, file, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, o.taskId, o.nodeId, display, mime || mimeOf(display), size, file, now())
  return toAttachment(getRow(id))
}

/**
 * Скопировать вложение к другому владельцу (копирование задач/библиотеки между пауками):
 * новый файл в папке и новая строка в базе. null — исходного вложения или файла нет.
 */
export async function cloneAttachment(id: string, owner: AttachmentOwner): Promise<Attachment | null> {
  const r = db().prepare('SELECT * FROM attachments WHERE id = ?').get(String(id)) as Row | undefined
  if (!r) return null
  let src: string
  try {
    src = pathOf(r)
  } catch {
    return null
  }
  return store(owner, String(r.name), String(r.mime), (t) => copyFile(src, t))
}

async function addPaths(owner: AttachmentOwner, paths: string[]): Promise<Attachment[]> {
  const added: Attachment[] = []
  for (const p of paths) {
    const src = String(p)
    let st
    try {
      st = statSync(src)
    } catch {
      throw new Error(`Файл не найден: ${src}`)
    }
    if (st.isDirectory()) throw new Error(`«${basename(src)}» — это папка. Перетащите сами файлы.`)
    added.push(await store(owner, basename(src), mimeOf(src), (t) => copyFile(src, t)))
  }
  return added
}

function parentWindow(): BrowserWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
}

/** Переместить файл в корзину (с отметкой времени удаления). */
function toTrash(file: string): void {
  const from = join(filesDir(), file)
  if (!existsSync(from)) return
  const to = join(trashDir(), file)
  rmSync(to, { force: true })
  renameSync(from, to)
  const t = new Date()
  utimesSync(to, t, t)
}

/**
 * Привести папку файлов в порядок с базой (при запуске и после замены данных):
 *  - файлы, на которые нет ссылок (удалили задачу/пространство) → в корзину;
 *  - файлы, которые нужны базе, но лежат в корзине (восстановили копию) → обратно;
 *  - из корзины удалить всё старше TRASH_DAYS дней.
 */
export function reconcileFiles(): void {
  try {
    const dir = filesDir()
    const trash = trashDir()
    const wanted = new Set(
      (db().prepare('SELECT file FROM attachments').all() as Row[]).map((r) => String(r.file)),
    )
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.')) continue
      if (name.endsWith('.part')) {
        rmSync(join(dir, name), { force: true }) // недописанная копия
        continue
      }
      if (!wanted.has(name) && SAFE_FILE.test(name)) toTrash(name)
    }
    for (const name of wanted) {
      if (SAFE_FILE.test(name) && !existsSync(join(dir, name)) && existsSync(join(trash, name))) {
        renameSync(join(trash, name), join(dir, name))
      }
    }
    const limit = Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000
    for (const name of readdirSync(trash)) {
      const p = join(trash, name)
      if (statSync(p).mtimeMs < limit) rmSync(p, { force: true })
    }
  } catch (err) {
    console.error('[attachments] не удалось навести порядок в папке файлов:', err)
  }
}

/** Все файлы для экспорта: имя в папке → полный путь. */
export function attachmentFilesForExport(): { file: string; path: string }[] {
  return (db().prepare('SELECT file FROM attachments').all() as Row[])
    .map((r) => String(r.file))
    .filter((f) => SAFE_FILE.test(f))
    .map((file) => ({ file, path: join(filesDir(), file) }))
    .filter((f) => existsSync(f.path))
}

export const isSafeAttachmentFile = (name: string) => SAFE_FILE.test(name)

// ── Протокол spider-file:// ────────────────────────────────

/** Вызывать до app.whenReady. */
export function registerFileScheme(): void {
  protocol.registerSchemesAsPrivileged([
    // corsEnabled + Access-Control-Allow-Origin — чтобы просмотрщик файлов мог читать их через fetch()
    {
      scheme: FILE_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
    },
  ])
}

/** Вызывать после app.whenReady. Отдаёт файл вложения по id, с поддержкой Range (перемотка видео). */
export function registerFileProtocol(): void {
  protocol.handle(FILE_SCHEME, (req) => {
    try {
      const id = new URL(req.url).pathname.replace(/^\/+/, '')
      const r = db().prepare('SELECT * FROM attachments WHERE id = ?').get(id) as Row | undefined
      if (!r) return new Response('Not found', { status: 404 })
      const path = pathOf(r)
      const size = statSync(path).size
      const headers: Record<string, string> = {
        'Content-Type': String(r.mime) || 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length',
      }
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '')
      let start = 0
      let end = size - 1
      let status = 200
      if (range && size > 0) {
        if (range[1] === '') {
          start = Math.max(0, size - Number(range[2])) // последние N байт
        } else {
          start = Number(range[1])
          if (range[2] !== '') end = Math.min(end, Number(range[2]))
        }
        if (start > end || start >= size) {
          return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
        }
        status = 206
        headers['Content-Range'] = `bytes ${start}-${end}/${size}`
      }
      headers['Content-Length'] = String(size === 0 ? 0 : end - start + 1)
      if (size === 0) return new Response(null, { status: 200, headers })
      const body = Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream
      return new Response(body, { status, headers })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

// ── API ────────────────────────────────────────────────────

type AttachmentMethods = Extract<keyof ApiMethods, `attachments.${string}`>

export const attachmentHandlers: Pick<ApiMethods, AttachmentMethods> = {
  'attachments.list': (owner) => {
    const o = checkOwner(owner)
    const rows = (
      o.taskId
        ? db().prepare('SELECT * FROM attachments WHERE task_id = ? ORDER BY created_at').all(o.taskId)
        : db().prepare('SELECT * FROM attachments WHERE node_id = ? ORDER BY created_at').all(o.nodeId)
    ) as Row[]
    return rows.map(toAttachment)
  },

  'attachments.pick': async (owner) => {
    checkOwner(owner)
    const options: Electron.OpenDialogSyncOptions = {
      title: 'Прикрепить файлы',
      buttonLabel: 'Прикрепить',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Все файлы', extensions: ['*'] },
        { name: 'Картинки', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'] },
        { name: 'Видео', extensions: ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi'] },
        { name: 'Документы', extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md'] },
      ],
    }
    const win = parentWindow()
    const files = win ? dialog.showOpenDialogSync(win, options) : dialog.showOpenDialogSync(options)
    if (!files?.length) return []
    return addPaths(owner, files)
  },

  'attachments.addPaths': (owner, paths) => addPaths(owner, Array.isArray(paths) ? paths : []),

  'attachments.addData': (owner, name, mime, data) => {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayLike<number>)
    return store(owner, name, String(mime || mimeOf(name)), (t) => writeFile(t, bytes))
  },

  'attachments.rename': (id, name) => {
    const r = getRow(id)
    let n = cleanName(name)
    // Если расширение потеряли — вернуть старое, чтобы файл открывался.
    const oldExt = extname(r.name as string)
    if (oldExt && !extname(n)) n += oldExt
    db().prepare('UPDATE attachments SET name = ? WHERE id = ?').run(n, r.id as string)
    return toAttachment(getRow(id))
  },

  'attachments.remove': (id) => {
    const r = getRow(id)
    db().prepare('DELETE FROM attachments WHERE id = ?').run(r.id as string)
    try {
      toTrash(String(r.file))
    } catch (err) {
      console.error('[attachments] файл не перенесён в корзину:', err)
    }
  },

  'attachments.open': (id) => {
    void shell.openPath(pathOf(getRow(id))).then((err) => {
      if (err) console.error('[attachments] не удалось открыть:', err)
    })
  },

  'attachments.reveal': (id) => {
    shell.showItemInFolder(pathOf(getRow(id)))
  },

  'attachments.saveAs': async (id) => {
    const r = getRow(id)
    const src = pathOf(r)
    const options: Electron.SaveDialogSyncOptions = {
      title: 'Сохранить копию файла',
      defaultPath: join(app.getPath('downloads'), r.name as string),
      buttonLabel: 'Сохранить',
    }
    const win = parentWindow()
    const target = win ? dialog.showSaveDialogSync(win, options) : dialog.showSaveDialogSync(options)
    if (!target) return null
    await copyFile(src, target)
    return target
  },
}
