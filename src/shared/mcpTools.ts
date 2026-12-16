/**
 * Инструменты MCP-сервера Spider (src/mcp/server.ts) — общий список для сервера и экрана «Агенты» в программе.
 * write: инструмент меняет данные (в режиме «только чтение» он недоступен).
 */
export interface McpToolInfo {
  name: string
  label: string
  write: boolean
}

export const MCP_TOOLS: McpToolInfo[] = [
  { name: 'list_spaces', label: 'Список пространств', write: false },
  { name: 'get_tree', label: 'Дерево пространств', write: false },
  { name: 'get_space', label: 'Открыть доску пространства', write: false },
  { name: 'get_task', label: 'Открыть задачу', write: false },
  { name: 'list_notes', label: 'Список заметок', write: false },
  { name: 'get_node', label: 'Открыть карточку на карте', write: false },
  { name: 'search', label: 'Поиск', write: false },
  { name: 'calendar_range', label: 'Календарь', write: false },
  { name: 'list_reminders', label: 'Напоминания', write: false },
  { name: 'list_library', label: 'Библиотека: список разделов', write: false },
  { name: 'read_library', label: 'Библиотека: чтение (без секретов)', write: false },
  { name: 'create_space', label: 'Создавать пространства', write: true },
  { name: 'create_note', label: 'Создавать заметки', write: true },
  { name: 'update_node', label: 'Менять пространства и заметки', write: true },
  { name: 'create_task', label: 'Создавать задачи', write: true },
  { name: 'update_task', label: 'Менять задачи', write: true },
  { name: 'move_task', label: 'Перемещать задачи по колонкам', write: true },
  { name: 'complete_task', label: 'Отмечать задачи выполненными', write: true },
  { name: 'delete_task', label: 'Удалять задачи', write: true },
  { name: 'add_step', label: 'Добавлять шаги', write: true },
  { name: 'toggle_step', label: 'Отмечать шаги', write: true },
  { name: 'set_day_mark', label: 'Отмечать дни в календаре', write: true },
  { name: 'create_event', label: 'Добавлять дела в календарь', write: true },
  { name: 'write_library', label: 'Библиотека: дописывать', write: true },
  { name: 'update_library_block', label: 'Библиотека: менять свои записи', write: true },
  { name: 'attach_file', label: 'Прикреплять файлы (фото, видео, документы)', write: true },
]

/** Режим доступа агентов: полный, только чтение, выключен. */
export type AgentMode = 'full' | 'read' | 'off'

export interface AgentAccess {
  mode: AgentMode
  /** Отдельно выключенные инструменты (имена из MCP_TOOLS). */
  disabled: string[]
}

export const DEFAULT_AGENT_ACCESS: AgentAccess = { mode: 'full', disabled: [] }

/** Ключ настроек в app_meta (читают и программа, и MCP-сервер). */
export const AGENT_ACCESS_KEY = 'mcp_access'

/** Разобрать сохранённые настройки (битые/старые значения → по умолчанию). */
export function parseAgentAccess(raw: string | null | undefined): AgentAccess {
  if (!raw) return DEFAULT_AGENT_ACCESS
  try {
    const v = JSON.parse(raw) as Partial<AgentAccess>
    const mode: AgentMode = v.mode === 'read' || v.mode === 'off' ? v.mode : 'full'
    const known = new Set(MCP_TOOLS.map((t) => t.name))
    const disabled = Array.isArray(v.disabled) ? v.disabled.filter((n) => typeof n === 'string' && known.has(n)) : []
    return { mode, disabled }
  } catch {
    return DEFAULT_AGENT_ACCESS
  }
}

/** Почему инструмент недоступен (текст для агента) или null — доступен. */
export function agentDenial(access: AgentAccess, tool: string): string | null {
  const info = MCP_TOOLS.find((t) => t.name === tool)
  if (access.mode === 'off') return 'Доступ агентов к Spider выключен пользователем (программа Spider → «Данные» → «Агенты»).'
  if (access.mode === 'read' && info?.write !== false) {
    return 'Spider открыт агентам только для чтения — изменять данные нельзя (настройка пользователя).'
  }
  if (access.disabled.includes(tool)) return `Инструмент ${tool} выключен пользователем в настройках Spider.`
  return null
}
