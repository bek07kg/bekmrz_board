import { useEffect, useState } from 'react'
import { Bot, Eye, Lock, Power } from 'lucide-react'
import { MCP_TOOLS, type AgentAccess, type AgentMode } from '@shared/mcpTools'
import { rpc } from '../lib/api'

const MODES: { value: AgentMode; label: string; hint: string; icon: typeof Bot }[] = [
  { value: 'full', label: 'Полный доступ', hint: 'Агенты читают и меняют данные', icon: Bot },
  { value: 'read', label: 'Только чтение', hint: 'Смотрят, но ничего не меняют', icon: Eye },
  { value: 'off', label: 'Выключен', hint: 'Агенты не видят Spider совсем', icon: Power },
]

/** «Агенты»: что могут делать агенты Claude Code через MCP-сервер Spider. Действует сразу, без перезапуска. */
export function AgentsPanel() {
  const [access, setAccess] = useState<AgentAccess | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void rpc('agents.getAccess').then(setAccess)
  }, [])

  const save = async (next: AgentAccess) => {
    setAccess(next)
    setError(null)
    try {
      setAccess(await rpc('agents.setAccess', next))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  if (!access) return null

  const toggleTool = (name: string) =>
    void save({
      ...access,
      disabled: access.disabled.includes(name)
        ? access.disabled.filter((n) => n !== name)
        : [...access.disabled, name],
    })

  const group = (write: boolean) => (
    <div>
      <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-white/30">
        {write ? 'Изменения' : 'Чтение'}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
        {MCP_TOOLS.filter((t) => t.write === write).map((t) => {
          const blockedByMode = access.mode === 'off' || (access.mode === 'read' && t.write)
          const on = !blockedByMode && !access.disabled.includes(t.name)
          return (
            <label
              key={t.name}
              className={`flex items-center gap-2 rounded-lg px-1.5 py-1 text-[12.5px] ${
                blockedByMode ? 'cursor-default text-white/25' : 'cursor-pointer text-white/75 hover:bg-white/[0.03]'
              }`}
              title={t.name}
            >
              <input
                type="checkbox"
                className="accent-white"
                checked={on}
                disabled={blockedByMode}
                onChange={() => toggleTool(t.name)}
              />
              {t.label}
            </label>
          )
        })}
      </div>
    </div>
  )

  return (
    <section>
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-white/40">Агенты (MCP)</h3>
      <div className="space-y-4 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
        <div className="grid grid-cols-3 gap-1.5">
          {MODES.map((m) => {
            const active = access.mode === m.value
            const Icon = m.icon
            return (
              <button
                key={m.value}
                onClick={() => !active && void save({ ...access, mode: m.value })}
                className={`rounded-xl border px-2.5 py-2 text-left transition ${
                  active
                    ? 'border-white/25 bg-white/[0.08]'
                    : 'border-white/[0.06] hover:border-white/15 hover:bg-white/[0.03]'
                }`}
              >
                <div className={`flex items-center gap-1.5 text-[12.5px] font-medium ${active ? 'text-white' : 'text-white/65'}`}>
                  <Icon size={13} /> {m.label}
                </div>
                <div className="mt-0.5 text-[11px] leading-snug text-white/35">{m.hint}</div>
              </button>
            )
          })}
        </div>

        {access.mode !== 'off' && (
          <>
            {group(false)}
            {group(true)}
          </>
        )}

        <div className="flex gap-2 border-t border-white/[0.06] pt-3 text-[11.5px] leading-snug text-white/40">
          <Lock size={13} className="mt-0.5 shrink-0 text-amber-300/80" />
          <span>
            Отдельные пространства, заметки и задачи можно скрыть: откройте ✎ и включите «Скрыть от агентов». Скрытое агенты
            не видят нигде — ни в списках, ни в поиске, ни в календаре. Настройки действуют сразу.
          </span>
        </div>
        {error && <div className="text-[12px] text-rose-300">{error}</div>}
      </div>
    </section>
  )
}
