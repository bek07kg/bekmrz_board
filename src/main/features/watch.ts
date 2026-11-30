/**
 * Слежение за изменениями базы извне (например, агент через MCP-сервер src/mcp/server.ts).
 * `PRAGMA data_version` меняется только после коммитов ДРУГИХ соединений — наши собственные
 * записи его не трогают, поэтому событие приходит ровно тогда, когда данные поменял кто-то ещё.
 */
import type { DatabaseSync } from 'node:sqlite'
import { getDb } from '../db'
import { emit } from '../events'

const POLL_MS = 1500

let timer: NodeJS.Timeout | null = null
let watched: DatabaseSync | null = null
let lastVersion = 0

function check(): void {
  let d: DatabaseSync
  try {
    d = getDb()
  } catch {
    return // база закрыта (например, во время восстановления из копии)
  }
  try {
    const { data_version: v } = d.prepare('PRAGMA data_version').get() as { data_version: number }
    // новое соединение (после восстановления) — просто запоминаем отправную точку
    if (d !== watched) {
      watched = d
      lastVersion = v
      return
    }
    if (v !== lastVersion) {
      lastVersion = v
      emit('data-changed', {})
    }
  } catch (err) {
    console.error('[watch]', err)
  }
}

/** Начать опрос базы (вызывать после openDatabase). */
export function startDataWatch(): void {
  if (timer) return
  check()
  timer = setInterval(check, POLL_MS)
  timer.unref()
}

export function stopDataWatch(): void {
  if (timer) clearInterval(timer)
  timer = null
  watched = null
}
