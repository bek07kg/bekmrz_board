/**
 * Резервные копии, экспорт и импорт данных.
 *
 * Снимок базы делается через `VACUUM INTO` — это согласованная копия даже при открытой базе в режиме WAL,
 * один самодостаточный файл без `-wal`/`-shm`.
 *
 * Формат переноса `.spider` — архив «база + все прикреплённые файлы» (см. writeArchive).
 * Загрузить можно и архив, и голую базу SQLite (старые `.spider`/`.bekmrz`, файлы `.db`).
 *
 * Папка копий: `<папка данных>/backups`
 *  - `auto-YYYY-MM-DD.db`             — автокопия раз в день (хранятся последние 14), только база:
 *                                       файлы не меняются, а удалённые 15 дней лежат в корзине (attachments.ts);
 *  - `before-import-…db`, `before-restore-…db`, `before-wipe-…db` — копия перед заменой/удалением данных (не удаляются автоматически).
 */
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { app, BrowserWindow, dialog, shell } from 'electron'
import type { ApiMethods, BackupInfo } from '../../shared/api'
import { closeDatabase, dataDir, dbPath, getDb, openDatabase, schemaVersion } from '../db'
import { emit } from '../events'
import { ensureTreeLayout } from './tree'
import { attachmentFilesForExport, filesDir, isSafeAttachmentFile, reconcileFiles } from './attachments'
import { extractArchive, sniff, writeArchive } from './archive'

const AUTO_KEEP = 14
const AUTO_CHECK_INTERVAL = 60 * 60 * 1000 // раз в час проверяем, не наступил ли новый день

const pad = (n: number) => String(n).padStart(2, '0')

/** Локальная дата 'YYYY-MM-DD'. */
function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Локальные дата и время 'YYYY-MM-DD_HH-mm-ss' (подходит для имени файла). */
function localStamp(d = new Date()): string {
  return `${localDate(d)}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
}

function backupsDir(): string {
  const dir = join(dataDir(), 'backups')
  mkdirSync(dir, { recursive: true })
  return dir
}

function removeIfExists(file: string): void {
  if (existsSync(file)) rmSync(file, { force: true })
}

/** Удалить файл базы вместе со служебными `-wal`/`-shm`. */
function removeDbFiles(file: string): void {
  for (const suffix of ['', '-wal', '-shm']) removeIfExists(file + suffix)
}

/**
 * Согласованный снимок базы в файл. Пишем во временный файл и переименовываем —
 * недописанная копия никогда не выглядит готовой, а существующий файл заменяется только при успехе.
 */
function snapshotTo(target: string, d: DatabaseSync = getDb()): void {
  const tmp = `${target}.tmp`
  removeIfExists(tmp)
  try {
    d.prepare('VACUUM INTO ?').run(tmp)
    renameSync(tmp, target)
  } finally {
    removeIfExists(tmp)
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Окно, к которому привязать системный диалог. */
function parentWindow(): BrowserWindow | undefined {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
}

// ── Проверка файла перед загрузкой ─────────────────────────

/**
 * Проверить, что открытая база — база Spider, которую эта версия программы умеет открыть.
 * Бросает Error с понятным текстом, если нет.
 */
function validate(d: DatabaseSync, currentVersion: number): void {
  let version: number
  try {
    version = schemaVersion(d)
  } catch {
    throw new Error('Файл не является базой данных Spider.')
  }
  if (version < 1) throw new Error('Файл не является базой данных Spider.')
  if (version > currentVersion) {
    throw new Error(
      `Файл создан более новой версией программы (схема ${version}, у вас ${currentVersion}). Обновите Spider и попробуйте снова.`,
    )
  }
  const hasNodes = d.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'nodes'`).get()
  if (!hasNodes) throw new Error('В файле нет данных Spider (таблица nodes не найдена).')
  const rows = d.prepare('PRAGMA integrity_check').all() as Record<string, unknown>[]
  const result = rows.map((r) => String(Object.values(r)[0])).join('; ')
  if (result !== 'ok') throw new Error(`Файл повреждён: ${result.slice(0, 200)}`)
}

/**
 * Подготовить файл к загрузке: скопировать к себе (вместе с `-wal`, если он есть — например, взяли
 * рабочую базу с другого компьютера как есть), проверить и сделать из него чистый снимок.
 * Исходный файл не трогаем: он может быть на флешке, в «облачной» папке или совпадать с рабочей базой.
 * Возвращает путь к готовому файлу в папке копий.
 */
function stageFile(source: string, dir: string, currentVersion: number): string {
  const id = `${process.pid}-${Date.now()}`
  const raw = join(dir, `.incoming-${id}.db`)
  const staged = join(dir, `.staging-${id}.db`)
  try {
    try {
      copyFileSync(source, raw)
      if (existsSync(`${source}-wal`)) copyFileSync(`${source}-wal`, `${raw}-wal`)
    } catch (err) {
      throw new Error(`Не удалось прочитать файл: ${errorText(err)}`)
    }
    let d: DatabaseSync
    try {
      d = new DatabaseSync(raw, { readOnly: true })
    } catch (err) {
      throw new Error(`Не удалось открыть файл: ${errorText(err)}`)
    }
    try {
      validate(d, currentVersion)
      snapshotTo(staged, d)
    } finally {
      d.close()
    }
    return staged
  } catch (err) {
    removeDbFiles(staged)
    throw err
  } finally {
    removeDbFiles(raw)
  }
}

/** Центральная карточка должна быть всегда (как ensureCore в handlers.ts). */
function ensureCoreNode(): void {
  const d = getDb()
  if (d.prepare(`SELECT 1 FROM nodes WHERE kind = 'core'`).get()) return
  const t = new Date().toISOString()
  d.prepare(
    `INSERT INTO nodes (id, kind, title, body, color, x, y, created_at, updated_at)
     VALUES (?, 'core', ?, ?, '#ffffff', 0, 0, ?, ?)`,
  ).run(randomUUID(), 'Bekmrz', 'Нажмите ✎, чтобы поставить фото и написать свой текст.', t, t)
}

/** Положить файл на место рабочей базы (база должна быть закрыта). */
function putInPlace(file: string): void {
  const target = dbPath()
  removeIfExists(`${target}-wal`)
  removeIfExists(`${target}-shm`)
  copyFileSync(file, target)
}

/**
 * Заменить все данные содержимым файла.
 * Порядок: проверка → копия текущих данных → закрыть базу → подменить файл → открыть (миграции) → оповестить.
 * При сбое после закрытия базы возвращаем исходные данные, чтобы программа продолжила работать.
 */
function replaceData(source: string, reason: 'import' | 'restore'): void {
  const dir = backupsDir()
  const currentVersion = schemaVersion()

  const staging = stageFile(source, dir, currentVersion)
  try {
    const safety = join(dir, `before-${reason}-${localStamp()}.db`)
    try {
      snapshotTo(safety)
    } catch (err) {
      throw new Error(`Не удалось сохранить копию текущих данных, загрузка отменена: ${errorText(err)}`)
    }

    closeDatabase()
    try {
      putInPlace(staging)
      openDatabase()
      ensureCoreNode()
    } catch (err) {
      // Возвращаем как было.
      try {
        closeDatabase()
        putInPlace(safety)
        openDatabase()
      } catch (restoreErr) {
        console.error('[backup] не удалось вернуть исходные данные', restoreErr)
        try {
          openDatabase()
        } catch {
          /* ничего не поделать — сообщим пользователю ниже */
        }
      }
      throw new Error(`Не удалось загрузить данные: ${errorText(err)}. Текущие данные сохранены в «${basename(safety)}».`)
    }
  } finally {
    removeDbFiles(staging)
  }

  // Файлы — под новую базу: ненужные в корзину, нужные из корзины обратно.
  reconcileFiles()
  // старые копии — с вложенными паутинами: детей раскладываем вокруг родителя (один раз)
  ensureTreeLayout()
  emit('data-replaced', {})
}

/**
 * Удалить все данные: пауков, задачи, заметки, календарь, библиотеки, файлы (в корзину на 15 дней).
 * Остаются центральная карточка (вы — фото и текст) и настройки программы. Сначала — копия всего,
 * её можно вернуть в «Резервных копиях».
 */
function wipeData(): string {
  const safety = join(backupsDir(), `before-wipe-${localStamp()}.db`)
  try {
    snapshotTo(safety)
  } catch (err) {
    throw new Error(`Не удалось сохранить копию данных, удаление отменено: ${errorText(err)}`)
  }
  const d = getDb()
  const tables = (
    d
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'app_meta'`)
      .all() as { name: string }[]
  ).map((r) => r.name)
  d.exec('PRAGMA foreign_keys = OFF')
  try {
    d.exec('BEGIN IMMEDIATE')
    try {
      for (const t of tables) {
        const q = `"${t.replace(/"/g, '""')}"`
        d.exec(t === 'nodes' ? `DELETE FROM ${q} WHERE kind <> 'core'` : `DELETE FROM ${q}`)
      }
      // положение экрана у паутин, которых больше нет
      d.prepare(`DELETE FROM app_meta WHERE key LIKE 'viewport:%'`).run()
      d.exec('COMMIT')
    } catch (err) {
      d.exec('ROLLBACK')
      throw err
    }
  } catch (err) {
    throw new Error(`Не удалось удалить данные: ${errorText(err)}. Копия: «${basename(safety)}».`)
  } finally {
    d.exec('PRAGMA foreign_keys = ON')
  }
  ensureCoreNode()
  // файлы вложений — в корзину (15 дней), как при обычном удалении
  reconcileFiles()
  emit('data-replaced', {})
  return basename(safety)
}

// ── Автокопии ──────────────────────────────────────────────

function autoBackupNow(): void {
  const dir = backupsDir()
  const file = join(dir, `auto-${localDate()}.db`)
  if (!existsSync(file)) snapshotTo(file)
  // Храним только последние AUTO_KEEP автокопий; копии «перед импортом» и ручные не трогаем.
  const autos = readdirSync(dir)
    .filter((n) => /^auto-\d{4}-\d{2}-\d{2}\.db$/.test(n))
    .sort()
    .reverse()
  for (const old of autos.slice(AUTO_KEEP)) removeIfExists(join(dir, old))
}

let autoTimer: NodeJS.Timeout | null = null

/** Автокопия при запуске (вызывается из main/index.ts после открытия базы) и далее раз в день. */
export function runAutoBackup(): void {
  // Остатки прерванной загрузки/копирования (например, программу закрыли посреди операции).
  try {
    const dir = backupsDir()
    for (const n of readdirSync(dir)) {
      if (/^\.(incoming|staging)-/.test(n) || n.endsWith('.db.tmp')) removeIfExists(join(dir, n))
    }
  } catch (err) {
    console.error('[backup] не удалось убрать временные файлы:', err)
  }
  const tick = () => {
    try {
      autoBackupNow()
    } catch (err) {
      console.error('[backup] автокопия не создана:', err)
    }
  }
  tick()
  if (!autoTimer) {
    autoTimer = setInterval(tick, AUTO_CHECK_INTERVAL)
    autoTimer.unref()
  }
}

// ── API ────────────────────────────────────────────────────

export const backupHandlers: Pick<
  ApiMethods,
  'backup.export' | 'backup.import' | 'backup.list' | 'backup.restore' | 'backup.openFolder' | 'backup.wipe'
> = {
  'backup.export': async () => {
    const options: Electron.SaveDialogSyncOptions = {
      title: 'Сохранить все данные',
      defaultPath: join(app.getPath('documents'), `spider-${localDate()}.spider`),
      buttonLabel: 'Сохранить',
      filters: [{ name: 'Spider', extensions: ['spider'] }],
    }
    const win = parentWindow()
    const file = win ? dialog.showSaveDialogSync(win, options) : dialog.showSaveDialogSync(options)
    if (!file) return null
    const snap = join(backupsDir(), `.staging-export-${process.pid}-${Date.now()}.db`)
    try {
      snapshotTo(snap)
      await writeArchive(file, snap, attachmentFilesForExport())
    } catch (err) {
      throw new Error(`Не удалось сохранить файл: ${errorText(err)}`)
    } finally {
      removeDbFiles(snap)
    }
    return file
  },

  'backup.import': async () => {
    const options: Electron.OpenDialogSyncOptions = {
      title: 'Загрузить данные из файла',
      defaultPath: app.getPath('documents'),
      buttonLabel: 'Загрузить',
      properties: ['openFile'],
      filters: [
        { name: 'Spider', extensions: ['spider', 'bekmrz', 'db'] },
        { name: 'Все файлы', extensions: ['*'] },
      ],
    }
    const win = parentWindow()
    const files = win ? dialog.showOpenDialogSync(win, options) : dialog.showOpenDialogSync(options)
    if (!files?.length) return false
    const source = files[0]
    let kind: Awaited<ReturnType<typeof sniff>>
    try {
      kind = await sniff(source)
    } catch (err) {
      throw new Error(`Не удалось прочитать файл: ${errorText(err)}`)
    }
    if (kind === 'unknown') throw new Error('Файл не является данными Spider.')
    if (kind === 'sqlite') {
      replaceData(source, 'import')
      return true
    }
    // Архив: сначала распаковать (файлы — сразу в папку файлов), потом заменить базу.
    const extracted = join(backupsDir(), `.incoming-archive-${process.pid}-${Date.now()}.db`)
    try {
      await extractArchive(source, extracted, filesDir(), isSafeAttachmentFile)
      replaceData(extracted, 'import')
    } finally {
      removeDbFiles(extracted)
      removeIfExists(`${extracted}.part`)
    }
    return true
  },

  'backup.list': () => {
    const dir = backupsDir()
    const list: BackupInfo[] = []
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.db') || name.startsWith('.')) continue
      try {
        const st = statSync(join(dir, name))
        if (!st.isFile()) continue
        list.push({ name, size: st.size, createdAt: st.mtime.toISOString() })
      } catch {
        /* файл исчез между чтением папки и stat — пропускаем */
      }
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name))
  },

  'backup.restore': (name: string) => {
    const safeName = basename(String(name))
    const file = join(backupsDir(), safeName)
    if (!safeName.endsWith('.db') || !existsSync(file)) throw new Error('Резервная копия не найдена.')
    replaceData(file, 'restore')
    return true
  },

  'backup.openFolder': () => {
    void shell.openPath(backupsDir())
  },

  'backup.wipe': () => wipeData(),
}
