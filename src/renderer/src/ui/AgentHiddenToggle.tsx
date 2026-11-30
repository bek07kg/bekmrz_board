import { Lock, LockOpen } from 'lucide-react'

/** Переключатель «Скрыть от агентов» (MCP): агенты не видят и не меняют этот элемент. */
export function AgentHiddenToggle({
  value,
  onChange,
  what,
  inheritedFrom,
}: {
  value: boolean
  onChange: (v: boolean) => void
  /** «пространство», «заметку», «задачу» */
  what: string
  /** Скрыто уже из-за родителя (задача в скрытом пространстве) */
  inheritedFrom?: string
}) {
  const on = value || !!inheritedFrom
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={!!inheritedFrom}
      onClick={() => onChange(!value)}
      className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
        on
          ? 'border-amber-400/30 bg-amber-400/[0.07]'
          : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15'
      } ${inheritedFrom ? 'cursor-default opacity-80' : ''}`}
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
          on ? 'bg-amber-400/15 text-amber-300' : 'bg-white/[0.05] text-white/45'
        }`}
      >
        {on ? <Lock size={15} /> : <LockOpen size={15} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] text-white/85">Скрыть от агентов</span>
        <span className="block text-[11.5px] leading-snug text-white/40">
          {inheritedFrom
            ? `Скрыто вместе с пространством «${inheritedFrom}»`
            : on
              ? `Агенты Claude Code не видят ${what} и не могут его менять`
              : `Агенты Claude Code через MCP видят ${what}`}
        </span>
      </span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${on ? 'bg-amber-400' : 'bg-white/15'}`}>
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`}
        />
      </span>
    </button>
  )
}
