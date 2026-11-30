import { ArrowLeft, CalendarDays } from 'lucide-react'
import { useNavigate } from '../nav'
import { CalendarView } from './CalendarView'

/** Общий календарь: задачи всех досок со сроком + свои дела из всех модулей и общие. */
export function CalendarScreen({ date }: { date?: string }) {
  const navigate = useNavigate()
  return (
    <div className="flex h-full flex-col">
      <div className="cal-glow" />
      <CalendarView
        initialDate={date}
        leading={
          <>
            <button className="btn" onClick={() => navigate({ screen: 'map' })}>
              <ArrowLeft size={16} /> Карта
            </button>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/[0.09] bg-gradient-to-b from-white/[0.08] to-white/[0.02] shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]">
              <CalendarDays size={20} className="text-white/85" />
            </div>
          </>
        }
      />
    </div>
  )
}
