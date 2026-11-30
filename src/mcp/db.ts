/**
 * Подключение MCP-сервера к базе Spider — без Electron (обычный Node / electron.exe с ELECTRON_RUN_AS_NODE=1).
 * Миграции здесь НЕ выполняются никогда: схему ведёт только сама программа (src/main/db.ts).
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** Минимальная версия схемы, с которой умеет работать сервер (напоминания, приоритеты, теги, day_marks). */
export const MIN_SCHEMA = 3

export type Row = Record<string, unknown>

/** Папка данных — как dataDir() в src/main/db.ts. */
export function defaultDataDir(): string {
  if (process.platform === 'win32' && existsSync('D:\\')) {
    // старое имя папки — пока программа не запускалась после переименования проекта
    return !existsSync('D:\\spider_db') && existsSync('D:\\bekmrz_db') ? 'D:\\bekmrz_db' : 'D:\\spider_db'
  }
  return join(homedir(), 'Documents', 'Spider')
}

/** Файл базы с учётом старого имени (bekmrz*.db до переименования проекта). */
function existing(dir: string, name: string, legacy: string): string | null {
  for (const n of [name, legacy]) if (existsSync(join(dir, n))) return join(dir, n)
  return null
}

/** --db <путь> → SPIDER_DB → установленная программа (spider.db) → режим разработки (spider-dev.db). */
export function resolveDbPath(argv: string[] = process.argv.slice(2)): string {
  const i = argv.findIndex((a) => a === '--db' || a.startsWith('--db='))
  if (i >= 0) {
    const v = argv[i].startsWith('--db=') ? argv[i].slice(5) : argv[i + 1]
    if (!v) throw new Error('После --db нужен путь к файлу базы')
    return resolve(v)
  }
  if (process.env.SPIDER_DB) return resolve(process.env.SPIDER_DB)
  const dir = defaultDataDir()
  return (
    existing(dir, 'spider.db', 'bekmrz.db') ??
    existing(dir, 'spider-dev.db', 'bekmrz-dev.db') ??
    join(dir, 'spider-dev.db')
  )
}

export function openDb(path: string): DatabaseSync {
  if (!existsSync(path)) {
    throw new Error(`База Spider не найдена: ${path}. Запустите программу хотя бы раз или укажите --db <путь>.`)
  }
  const db = new DatabaseSync(path, { timeout: 5000 })
  db.exec('PRAGMA busy_timeout = 5000;')
  db.exec('PRAGMA foreign_keys = ON;')
  const { user_version: v } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  if (v < MIN_SCHEMA) {
    db.close()
    throw new Error(
      `Схема базы устарела (версия ${v}, нужна ≥ ${MIN_SCHEMA}). Откройте программу Spider — она обновит базу.`,
    )
  }
  return db
}

/**
 * Запись в транзакции. BEGIN IMMEDIATE — сразу берём блокировку записи,
 * чтобы не упереться в SQLITE_BUSY посреди транзакции, если программа пишет одновременно.
 */
export function writeTx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
