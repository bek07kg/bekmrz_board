/**
 * Напоминания: фоновая проверка задач и своих дел календаря с `remind_at` и системные уведомления.
 * Время напоминания хранится как ЛОКАЛЬНОЕ 'YYYY-MM-DDTHH:mm' — сравниваем строками
 * с локальным «сейчас» в том же формате (не toISOString — тот в UTC).
 */
import { BrowserWindow, Notification, powerMonitor } from 'electron'
import type { ApiMethods, ReminderItem } from '../../shared/api'
import { db, type Row } from '../repo'
import { emit } from '../events'
import { takeDueRoutineReminders } from './routines'
import icon from '../../../resources/icon.png?asset'

const CHECK_EVERY_MS = 20_000
const RECENT_DAYS = 3
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

const pad = (n: number) => String(n).padStart(2, '0')

/** Локальное время в формате 'YYYY-MM-DDTHH:mm'. */
export function localStamp(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// ── Окно ────────────────────────────────────────────────────

/** Как показать главное окно (index.ts может подменить — например, пересоздать окно на macOS). */
let showWindowImpl: () => BrowserWindow | null = () => {
  const w = BrowserWindow.getAllWindows()[0] ?? null
  if (!w) return null
  if (w.isMinimized()) w.restore()
  if (!w.isVisible()) w.show()
  w.focus()
  return w
}

/** Показать, развернуть и сфокусировать главное окно. */
export function showMainWindow(): BrowserWindow | null {
  return showWindowImpl()
}

// ── Список ──────────────────────────────────────────────────

const toItem = (r: Row): ReminderItem => ({
  kind: r.kind === 'event' ? 'event' : 'task',
  id: r.id as string,
  nodeId: (r.node_id as string | null) ?? null,
  date: r.kind === 'event' ? ((r.date as string | null) ?? null) : null,
  title: r.title as string,
  spaceTitle: (r.space_title as string | null) ?? '',
  spaceColor: (r.space_color as string | null) ?? '#a78bfa',
  spaceIcon: (r.space_icon as string | null) ?? '',
  remindAt: r.remind_at as string,
  reminded: Boolean(r.reminded),
})

export const reminderHandlers: Pick<ApiMethods, 'reminders.list'> = {
  'reminders.list': () => {
    const since = localStamp(new Date(Date.now() - RECENT_DAYS * 24 * 3600_000))
    // Задачи канбана + свои дела календаря (выполненные дела не напоминают)
    const rows = db()
      .prepare(
        `SELECT 'task' AS kind, t.id, t.node_id, NULL AS date, t.title, t.remind_at, t.reminded,
                n.title AS space_title, n.color AS space_color, n.icon AS space_icon
           FROM tasks t
           LEFT JOIN nodes n ON n.id = t.node_id
          WHERE t.remind_at IS NOT NULL AND t.remind_at <> ''
            AND (t.reminded = 0 OR t.remind_at >= ?)
         UNION ALL
         SELECT 'event' AS kind, e.id, e.node_id, e.date, e.title, e.remind_at, e.reminded,
                n.title AS space_title, n.color AS space_color, n.icon AS space_icon
           FROM events e
           LEFT JOIN nodes n ON n.id = e.node_id
          WHERE e.remind_at IS NOT NULL AND e.remind_at <> '' AND e.done = 0
            AND (e.reminded = 0 OR e.remind_at >= ?)
          ORDER BY remind_at`,
      )
      .all(since, since) as Row[]
    return rows.map(toItem)
  },
}

// ── Фоновая проверка ───────────────────────────────────────

/** Держим ссылки на уведомления, иначе GC соберёт их раньше клика. */
const alive = new Set<Notification>()
let timer: NodeJS.Timeout | null = null

function dueText(due: string | null): string {
  if (!due) return ''
  const today = localStamp().slice(0, 10)
  if (due === today) return 'срок сегодня'
  const [, m, d] = due.split('-').map(Number)
  if (!m || !d) return ''
  return `${due < today ? 'срок был' : 'срок'} ${d} ${MONTHS[m - 1]}`
}

function whenReady(send: () => void): void {
  const w = showMainWindow()
  if (!w) return
  if (w.webContents.isLoading()) {
    // Окно только что создано — ждём, пока интерфейс подпишется на события.
    w.webContents.once('did-finish-load', () => setTimeout(send, 600))
  } else {
    send()
  }
}

const openTask = (nodeId: string, taskId: string) => whenReady(() => emit('open-task', { nodeId, taskId }))
const openCalendarDay = (date: string) => whenReady(() => emit('open-calendar', { date }))
const openRoutine = (id: string) => whenReady(() => emit('open-routine', { id }))

/** '2026-11-30' → 'сегодня' / '30 ноя' */
function dayText(date: string): string {
  if (date === localStamp().slice(0, 10)) return 'сегодня'
  const [, m, d] = date.split('-').map(Number)
  return m && d ? `${d} ${MONTHS[m - 1]}` : date
}

function show(title: string, body: string, onClick: () => void): void {
  const n = new Notification({ title: title || 'Напоминание', body: body || 'Напоминание', icon, silent: false })
  const release = () => alive.delete(n)
  n.on('click', () => {
    release()
    onClick()
  })
  n.on('close', release)
  n.on('failed', release)
  alive.add(n)
  n.show()
}

function notifyTask(r: Row): void {
  const space = String(r.space_title ?? '')
  const body = [space, dueText((r.due_date as string | null) ?? null)].filter(Boolean).join(' · ')
  const nodeId = r.node_id as string
  const taskId = r.id as string
  show(r.title as string, body, () => openTask(nodeId, taskId))
}

function notifyEvent(r: Row): void {
  const date = r.date as string
  const when = [dayText(date), r.time as string | null].filter(Boolean).join(', ')
  const space = String(r.space_title ?? '')
  const note = String(r.note ?? '').trim().split(/\r?\n/)[0].slice(0, 120)
  const body = [`📅 ${when}`, space, note].filter(Boolean).join(' · ')
  show(r.title as string, body, () => openCalendarDay(date))
}

/** Показать все наступившие и ещё не показанные напоминания. */
function checkDue(): void {
  try {
    const d = db()
    const stamp = localStamp()
    const rows = d
      .prepare(
        `SELECT t.id, t.node_id, t.title, t.due_date,
                n.title AS space_title, n.icon AS space_icon
           FROM tasks t
           LEFT JOIN nodes n ON n.id = t.node_id
          WHERE t.remind_at IS NOT NULL AND t.remind_at <> ''
            AND t.reminded = 0 AND t.remind_at <= ?
          ORDER BY t.remind_at`,
      )
      .all(stamp) as Row[]
    const events = d
      .prepare(
        `SELECT e.id, e.title, e.date, e.time, e.note,
                n.title AS space_title, n.icon AS space_icon
           FROM events e
           LEFT JOIN nodes n ON n.id = e.node_id
          WHERE e.remind_at IS NOT NULL AND e.remind_at <> ''
            AND e.reminded = 0 AND e.done = 0 AND e.remind_at <= ?
          ORDER BY e.remind_at`,
      )
      .all(stamp) as Row[]
    const routines = takeDueRoutineReminders(stamp)
    const supported = Notification.isSupported()
    if (supported) {
      for (const r of routines) {
        const space = r.spaceTitle
        show(r.title, ['🔁 Регулярное дело — сегодня', space].filter(Boolean).join(' · '), () => openRoutine(r.id))
      }
    }
    if (rows.length === 0 && events.length === 0) return
    const markTask = d.prepare('UPDATE tasks SET reminded = 1 WHERE id = ?')
    for (const r of rows) {
      markTask.run(r.id as string)
      if (supported) notifyTask(r)
    }
    const markEvent = d.prepare('UPDATE events SET reminded = 1 WHERE id = ?')
    for (const r of events) {
      markEvent.run(r.id as string)
      if (supported) notifyEvent(r)
    }
  } catch (err) {
    console.error('[reminders]', err)
  }
}

/**
 * Запустить фоновую проверку напоминаний (вызывается из main/index.ts после создания окна).
 * showWindow — как показать главное окно (по умолчанию — первое открытое окно).
 */
export function startReminders(opts: { showWindow?: () => BrowserWindow | null } = {}): void {
  if (opts.showWindow) showWindowImpl = opts.showWindow
  if (timer) return
  checkDue()
  timer = setInterval(checkDue, CHECK_EVERY_MS)
  // После сна компьютера — проверить сразу, не дожидаясь таймера.
  powerMonitor.on('resume', checkDue)
  powerMonitor.on('unlock-screen', checkDue)
}

// ── Трей ───────────────────────────────────────────────────

/** Один раз за всю жизнь базы подсказать, что программа свернулась в трей. */
export function showTrayHintOnce(): void {
  try {
    const d = db()
    const shown = d.prepare(`SELECT value FROM app_meta WHERE key = 'tray_hint_shown'`).get()
    if (shown) return
    d.prepare(`INSERT OR REPLACE INTO app_meta (key, value) VALUES ('tray_hint_shown', '1')`).run()
    if (!Notification.isSupported()) return
    const n = new Notification({
      title: 'Spider',
      body: 'Spider работает в трее — напоминания придут вовремя',
      icon,
      silent: true,
    })
    const release = () => alive.delete(n)
    n.on('click', () => {
      release()
      showMainWindow()
    })
    n.on('close', release)
    n.on('failed', release)
    alive.add(n)
    n.show()
  } catch (err) {
    console.error('[tray-hint]', err)
  }
}
