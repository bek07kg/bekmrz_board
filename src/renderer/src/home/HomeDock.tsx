/**
 * Панель главного экрана под логотипом Spider: сводка задач, цели, регулярные дела.
 * Каждый блок сворачивается (запоминается); вся панель тоже прячется кнопкой.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChartColumn, Repeat, Target } from 'lucide-react'
import type { Goal, Routine } from '@shared/api'
import { GOAL_STATUS, GoalEditor, GoalsBoard, GoalsCard, useGoals } from './Goals'
import { RoutineEditor, RoutinesCard, RoutinesList, useRoutines } from './Routines'
import { STAT_META, StatsCard, useStats } from './StatsCard'
import './home.css'

type CardId = 'stats' | 'goals' | 'routines'
const KEY = 'spider:dock-closed'

function readClosed(): Set<CardId> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(v) ? (v as CardId[]) : [])
  } catch {
    return new Set()
  }
}

function Card({
  id,
  icon,
  title,
  summary,
  closed,
  onToggle,
  children,
  delay,
}: {
  id: CardId
  icon: ReactNode
  title: string
  summary?: ReactNode
  closed: boolean
  onToggle: (id: CardId) => void
  children: ReactNode
  delay: number
}) {
  return (
    <section className={`dock-card glass-bar m-bar ${closed ? 'is-closed' : ''}`} style={{ animationDelay: `${delay}ms` }}>
      <button type="button" className="dock-head" onClick={() => onToggle(id)} aria-expanded={!closed}>
        <span className="dock-head-icon">{icon}</span>
        <span className="dock-head-title">{title}</span>
        <span className="dock-head-summary">{summary}</span>
        <ChevronDown size={15} className="dock-head-chev" />
      </button>
      {!closed && <div className="dock-body m-fade">{children}</div>}
    </section>
  )
}

export function HomeDock({ routineId }: { routineId?: string }) {
  const [closed, setClosed] = useState<Set<CardId>>(readClosed)
  const toggle = (id: CardId) =>
    setClosed((cur) => {
      const next = new Set(cur)
      if (!next.delete(id)) next.add(id)
      try {
        localStorage.setItem(KEY, JSON.stringify([...next]))
      } catch {
        /* ignore */
      }
      return next
    })

  const stats = useStats()
  const goalsApi = useGoals()
  const routinesApi = useRoutines()
  const [goal, setGoal] = useState<Goal | null>(null)
  const [board, setBoard] = useState(false)
  const [routine, setRoutine] = useState<Routine | null>(null)
  const [allRoutines, setAllRoutines] = useState(false)

  // клик по уведомлению о регулярном деле — открыть его
  useEffect(() => {
    if (!routineId || !routinesApi.routines) return
    const r = routinesApi.routines.find((x) => x.id === routineId)
    if (r) setRoutine(r)
    // только при первом появлении списка
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routineId, !!routinesApi.routines])

  const totals = stats?.spaces.reduce(
    (a, s) => ({ total: a.total + s.own.total, overdue: a.overdue + s.own.overdue }),
    { total: 0, overdue: 0 },
  )
  const goals = goalsApi.goals ?? []
  const goalsOpen = goals.filter((g) => g.status !== 'achieved').length
  const goalsDone = goals.length - goalsOpen
  const routines = (routinesApi.routines ?? []).filter((r) => r.period)
  const routinesDone = routines.filter((r) => r.done).length

  return (
    <div className="dock nowheel nodrag nopan">
      <Card
        id="stats"
        icon={<ChartColumn size={14} />}
        title="Задачи"
        closed={closed.has('stats')}
        onToggle={toggle}
        delay={90}
        summary={
          totals && (
            <>
              {totals.total}
              {totals.overdue > 0 && (
                <span style={{ color: STAT_META.overdue.color }}> · {totals.overdue} просроч.</span>
              )}
            </>
          )
        }
      >
        <StatsCard data={stats} />
      </Card>

      <Card
        id="goals"
        icon={<Target size={14} />}
        title="Цели"
        closed={closed.has('goals')}
        onToggle={toggle}
        delay={130}
        summary={
          goals.length > 0 && (
            <>
              {goalsOpen}
              {goalsDone > 0 && <span style={{ color: GOAL_STATUS.achieved.color }}> · ✓ {goalsDone}</span>}
            </>
          )
        }
      >
        <GoalsCard api={goalsApi} onOpenBoard={() => setBoard(true)} onEdit={setGoal} />
      </Card>

      <Card
        id="routines"
        icon={<Repeat size={14} />}
        title="Регулярные"
        closed={closed.has('routines')}
        onToggle={toggle}
        delay={170}
        summary={routines.length > 0 && `${routinesDone} из ${routines.length}`}
      >
        <RoutinesCard api={routinesApi} onEdit={setRoutine} onOpenAll={() => setAllRoutines(true)} />
      </Card>

      <GoalsBoard open={board} onClose={() => setBoard(false)} api={goalsApi} onEdit={setGoal} />
      <GoalEditor goal={goal} api={goalsApi} onClose={() => setGoal(null)} />
      <RoutinesList open={allRoutines} onClose={() => setAllRoutines(false)} api={routinesApi} onEdit={setRoutine} />
      <RoutineEditor routine={routine} api={routinesApi} onClose={() => setRoutine(null)} />
    </div>
  )
}
