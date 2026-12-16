import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

/**
 * Миграции схемы. Каждая строка — один шаг, применяется ровно один раз.
 * Номер применённого шага хранится в `PRAGMA user_version`.
 * ПРАВИЛО: старые шаги никогда не меняем, только добавляем новые в конец.
 */
const MIGRATIONS: string[] = [
  // 1 — служебная таблица «ключ → значение»
  `CREATE TABLE app_meta (
     key   TEXT PRIMARY KEY,
     value TEXT NOT NULL
   );`,

  // 2 — ментальная карта (узлы + связи) и доски внутри пространств
  `CREATE TABLE nodes (
     id         TEXT PRIMARY KEY,
     kind       TEXT NOT NULL CHECK (kind IN ('core', 'space', 'note')),
     title      TEXT NOT NULL DEFAULT '',
     body       TEXT NOT NULL DEFAULT '',
     color      TEXT NOT NULL DEFAULT '#a78bfa',
     icon       TEXT NOT NULL DEFAULT '',
     image      TEXT,
     x          REAL NOT NULL DEFAULT 0,
     y          REAL NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE edges (
     id            TEXT PRIMARY KEY,
     source        TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
     target        TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
     source_handle TEXT,
     target_handle TEXT,
     created_at    TEXT NOT NULL
   );
   CREATE TABLE board_columns (
     id       TEXT PRIMARY KEY,
     node_id  TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
     title    TEXT NOT NULL,
     color    TEXT NOT NULL,
     is_done  INTEGER NOT NULL DEFAULT 0,
     position REAL NOT NULL
   );
   CREATE TABLE tasks (
     id          TEXT PRIMARY KEY,
     node_id     TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
     column_id   TEXT NOT NULL REFERENCES board_columns(id) ON DELETE CASCADE,
     title       TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     due_date    TEXT,
     position    REAL NOT NULL,
     created_at  TEXT NOT NULL,
     updated_at  TEXT NOT NULL
   );
   CREATE TABLE steps (
     id       TEXT PRIMARY KEY,
     task_id  TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
     title    TEXT NOT NULL,
     done     INTEGER NOT NULL DEFAULT 0,
     position REAL NOT NULL
   );
   CREATE INDEX idx_edges_source  ON edges(source);
   CREATE INDEX idx_edges_target  ON edges(target);
   CREATE INDEX idx_columns_node  ON board_columns(node_id);
   CREATE INDEX idx_tasks_node    ON tasks(node_id);
   CREATE INDEX idx_tasks_column  ON tasks(column_id);
   CREATE INDEX idx_steps_task    ON steps(task_id);`,

  // 3 — напоминания, приоритет и теги задач; отметки дней календаря
  `ALTER TABLE tasks ADD COLUMN remind_at TEXT;
   ALTER TABLE tasks ADD COLUMN reminded  INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE tasks ADD COLUMN priority  INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE tasks ADD COLUMN tags      TEXT    NOT NULL DEFAULT '';
   CREATE INDEX idx_tasks_due    ON tasks(due_date);
   CREATE INDEX idx_tasks_remind ON tasks(remind_at);
   CREATE TABLE day_marks (
     date       TEXT PRIMARY KEY,
     important  INTEGER NOT NULL DEFAULT 0,
     note       TEXT    NOT NULL DEFAULT '',
     updated_at TEXT    NOT NULL
   );`,

  // 4 — вложения: файлы, картинки, видео у задач и пространств (сами файлы — в папке files рядом с базой)
  `CREATE TABLE attachments (
     id         TEXT PRIMARY KEY,
     task_id    TEXT REFERENCES tasks(id) ON DELETE CASCADE,
     node_id    TEXT REFERENCES nodes(id) ON DELETE CASCADE,
     name       TEXT    NOT NULL,
     mime       TEXT    NOT NULL DEFAULT '',
     size       INTEGER NOT NULL DEFAULT 0,
     file       TEXT    NOT NULL,
     created_at TEXT    NOT NULL,
     CHECK ((task_id IS NULL) <> (node_id IS NULL))
   );
   CREATE INDEX idx_attachments_task ON attachments(task_id);
   CREATE INDEX idx_attachments_node ON attachments(node_id);`,

  // 5 — «скрыто от агентов» (MCP): пространства, заметки и задачи
  `ALTER TABLE nodes ADD COLUMN agent_hidden INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE tasks ADD COLUMN agent_hidden INTEGER NOT NULL DEFAULT 0;`,

  // 6 — паутина в паутине (parent_id), роли пауков, библиотека (разделы + блоки), свои дела в календаре
  `ALTER TABLE nodes ADD COLUMN parent_id TEXT REFERENCES nodes(id) ON DELETE CASCADE;
   ALTER TABLE nodes ADD COLUMN role TEXT NOT NULL DEFAULT 'section';
   CREATE INDEX idx_nodes_parent ON nodes(parent_id);

   CREATE TABLE lib_sections (
     id           TEXT PRIMARY KEY,
     node_id      TEXT    NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
     title        TEXT    NOT NULL,
     icon         TEXT    NOT NULL DEFAULT '',
     position     REAL    NOT NULL,
     agent_hidden INTEGER NOT NULL DEFAULT 0,
     created_at   TEXT    NOT NULL,
     updated_at   TEXT    NOT NULL
   );
   CREATE INDEX idx_lib_sections_node ON lib_sections(node_id);

   CREATE TABLE lib_blocks (
     id         TEXT PRIMARY KEY,
     section_id TEXT NOT NULL REFERENCES lib_sections(id) ON DELETE CASCADE,
     type       TEXT NOT NULL CHECK (type IN ('heading', 'text', 'image', 'link', 'file', 'secret')),
     text       TEXT NOT NULL DEFAULT '',
     url        TEXT NOT NULL DEFAULT '',
     data       TEXT NOT NULL DEFAULT '',
     position   REAL NOT NULL,
     author     TEXT NOT NULL DEFAULT 'user' CHECK (author IN ('user', 'agent')),
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE INDEX idx_lib_blocks_section ON lib_blocks(section_id);

   CREATE TABLE events (
     id         TEXT PRIMARY KEY,
     node_id    TEXT REFERENCES nodes(id) ON DELETE CASCADE,
     title      TEXT    NOT NULL,
     date       TEXT    NOT NULL,
     time       TEXT,
     note       TEXT    NOT NULL DEFAULT '',
     remind_at  TEXT,
     reminded   INTEGER NOT NULL DEFAULT 0,
     done       INTEGER NOT NULL DEFAULT 0,
     created_at TEXT    NOT NULL,
     updated_at TEXT    NOT NULL
   );
   CREATE INDEX idx_events_date   ON events(date);
   CREATE INDEX idx_events_node   ON events(node_id);
   CREATE INDEX idx_events_remind ON events(remind_at);`,

  // 7 — регулярные дела (повтор по дням/неделям/месяцам, отметка — на текущий период) и цели
  `CREATE TABLE routines (
     id          TEXT PRIMARY KEY,
     node_id     TEXT REFERENCES nodes(id) ON DELETE SET NULL,
     title       TEXT    NOT NULL,
     description TEXT    NOT NULL DEFAULT '',
     priority    INTEGER NOT NULL DEFAULT 0,
     tags        TEXT    NOT NULL DEFAULT '',
     unit        TEXT    NOT NULL DEFAULT 'day' CHECK (unit IN ('day', 'week', 'month')),
     every       INTEGER NOT NULL DEFAULT 1,
     weekdays    TEXT    NOT NULL DEFAULT '',
     month_day   INTEGER,
     start_date  TEXT    NOT NULL,
     time        TEXT,
     reminded_key TEXT,
     position    REAL    NOT NULL,
     created_at  TEXT    NOT NULL,
     updated_at  TEXT    NOT NULL
   );
   CREATE INDEX idx_routines_node ON routines(node_id);
   CREATE TABLE routine_steps (
     id         TEXT PRIMARY KEY,
     routine_id TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
     title      TEXT NOT NULL,
     done_key   TEXT,
     position   REAL NOT NULL
   );
   CREATE INDEX idx_routine_steps_routine ON routine_steps(routine_id);
   CREATE TABLE routine_log (
     routine_id TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
     period     TEXT NOT NULL,
     done_at    TEXT NOT NULL,
     PRIMARY KEY (routine_id, period)
   );
   CREATE TABLE goals (
     id          TEXT PRIMARY KEY,
     title       TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     due_date    TEXT,
     status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'achieved', 'postponed')),
     position    REAL NOT NULL,
     created_at  TEXT NOT NULL,
     updated_at  TEXT NOT NULL
   );`,
]

let db: DatabaseSync | null = null

/** На Windows данные лежат на диске D (на C мало места). */
const WINDOWS_DATA_DIR = 'D:\\spider_db'
/** Старое имя папки (до переименования проекта Bekmrz Board → Spider). */
const LEGACY_WINDOWS_DATA_DIR = 'D:\\bekmrz_db'
/** Старые имена файлов базы → новые. */
const LEGACY_DB_FILES: [string, string][] = [
  ['bekmrz.db', 'spider.db'],
  ['bekmrz-dev.db', 'spider-dev.db'],
]

let resolvedDataDir: string | null = null

/**
 * Папка с данными. Windows — `D:\spider_db` (если диска D нет — «Документы/Spider»).
 * macOS и прочие — «Документы/Spider».
 * Если осталась старая папка `D:\bekmrz_db` — один раз переименовывается; не вышло (занята) — работаем в старой.
 */
export function dataDir(): string {
  if (resolvedDataDir) return resolvedDataDir
  if (process.platform === 'win32' && existsSync('D:\\')) {
    resolvedDataDir = WINDOWS_DATA_DIR
    if (!existsSync(WINDOWS_DATA_DIR) && existsSync(LEGACY_WINDOWS_DATA_DIR)) {
      try {
        renameSync(LEGACY_WINDOWS_DATA_DIR, WINDOWS_DATA_DIR)
      } catch (err) {
        console.error('[db] не удалось переименовать D:\\bekmrz_db → D:\\spider_db, работаем в старой папке:', err)
        resolvedDataDir = LEGACY_WINDOWS_DATA_DIR
      }
    }
  } else {
    resolvedDataDir = join(app.getPath('documents'), 'Spider')
  }
  return resolvedDataDir
}

/**
 * Переименовать старые файлы базы (bekmrz*.db вместе с -wal/-shm) в spider*.db.
 * Только пока база закрыта; если новый файл уже есть — ничего не трогаем.
 */
function migrateLegacyDbFiles(dir: string): void {
  for (const [oldName, newName] of LEGACY_DB_FILES) {
    const from = join(dir, oldName)
    const to = join(dir, newName)
    if (!existsSync(from) || existsSync(to)) continue
    try {
      renameSync(from, to)
      for (const s of ['-wal', '-shm']) if (existsSync(from + s)) renameSync(from + s, to + s)
    } catch (err) {
      // откатываем, чтобы база и её журнал не оказались под разными именами
      try {
        if (existsSync(to) && !existsSync(from)) renameSync(to, from)
        for (const s of ['-wal', '-shm']) if (existsSync(to + s) && !existsSync(from + s)) renameSync(to + s, from + s)
      } catch {
        /* оставляем как есть — ниже dbPath() найдёт старое имя */
      }
      console.error(`[db] не удалось переименовать ${oldName} → ${newName}:`, err)
    }
  }
}

/** В режиме разработки — отдельный файл, чтобы эксперименты не трогали рабочие данные. */
export function dbPath(): string {
  const [legacy, name] = LEGACY_DB_FILES[app.isPackaged ? 0 : 1]
  const path = join(dataDir(), name)
  // переименование не удалось — продолжаем работать со старым файлом
  const old = join(dataDir(), legacy)
  return !existsSync(path) && existsSync(old) ? old : path
}

export function openDatabase(): DatabaseSync {
  if (db) return db
  mkdirSync(dataDir(), { recursive: true })
  migrateLegacyDbFiles(dataDir())
  db = new DatabaseSync(dbPath())
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')
  // удалённое и перезаписанное затирается нулями — после шифрования в файле не остаётся старого открытого текста
  db.exec('PRAGMA secure_delete = ON;')
  migrate(db)
  db.prepare(`INSERT OR IGNORE INTO app_meta (key, value) VALUES ('created_at', ?)`).run(
    new Date().toISOString(),
  )
  return db
}

export function getDb(): DatabaseSync {
  if (!db) throw new Error('База данных ещё не открыта')
  return db
}

export function closeDatabase(): void {
  db?.close()
  db = null
}

export function schemaVersion(d: DatabaseSync = getDb()): number {
  return (d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
}

function migrate(d: DatabaseSync): void {
  for (let v = schemaVersion(d); v < MIGRATIONS.length; v++) {
    d.exec('BEGIN')
    try {
      d.exec(MIGRATIONS[v])
      d.exec(`PRAGMA user_version = ${v + 1}`)
      d.exec('COMMIT')
    } catch (err) {
      d.exec('ROLLBACK')
      throw err
    }
  }
}
