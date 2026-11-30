/**
 * Доступ агентов (MCP-сервер src/mcp/server.ts) к данным Spider.
 * Настройки лежат в app_meta (ключ AGENT_ACCESS_KEY) — MCP-сервер читает их перед каждым вызовом,
 * поэтому изменения действуют сразу, без перезапуска.
 * Метка «скрыто от агентов» — колонка agent_hidden у nodes/tasks (меняется через nodes.update / tasks.update).
 */
import type { ApiMethods } from '../../shared/api'
import { AGENT_ACCESS_KEY, parseAgentAccess } from '../../shared/mcpTools'
import { db } from '../repo'

function read() {
  const r = db().prepare('SELECT value FROM app_meta WHERE key = ?').get(AGENT_ACCESS_KEY) as { value: string } | undefined
  return parseAgentAccess(r?.value)
}

type AgentMethods = Extract<keyof ApiMethods, `agents.${string}`>

export const agentHandlers: Pick<ApiMethods, AgentMethods> = {
  'agents.getAccess': () => read(),

  'agents.setAccess': (access) => {
    const clean = parseAgentAccess(JSON.stringify(access ?? {}))
    db()
      .prepare(`INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(AGENT_ACCESS_KEY, JSON.stringify(clean))
    return clean
  },
}
