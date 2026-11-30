import { Check } from 'lucide-react'
import { PALETTE } from '../lib/constants'

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {PALETTE.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          className="flex h-8 w-8 items-center justify-center rounded-full transition hover:scale-110"
          style={{
            background: c,
            boxShadow: value === c ? `0 0 0 2px #000, 0 0 0 4px ${c}` : undefined,
          }}
          aria-label={c}
        >
          {value === c && <Check size={15} strokeWidth={3} className="text-black/70" />}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/40">{label}</span>
      {children}
    </label>
  )
}
