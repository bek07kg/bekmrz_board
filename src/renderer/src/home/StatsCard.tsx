/**
 * Сводка задач на главном экране: всего / в работе / на проверке / просрочено
 * и дерево — на каких разделах и подразделах лежат эти задачи.
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Flag } from 'lucide-react'
import type { StatsOverview, StatsTask, TaskCounts } from '@shared/api'
import { rpc } from '../lib/api'
import { useNavigate } from '../nav'
import { relativeDay, priorityMeta } from '../space/taskMeta'
import { SpaceTree } from '../ui/SpaceTree'

export type StatsKind = 'total' | 'work' | 'review' | 'overdue'

export const STAT_META: Record<StatsKind, { label: string; color: string; empty: string }> = {
  total: { label: 'Всего', color: '#e4e4e7', empty: 'Задач пока нет' },
  work: { label: 'В работе', color: '#60a5fa', empty: 'Сейчас ничего не в работе' },
  review: { label: 'На проверке', color: '#f59e0b', empty: 'На проверке пусто' },
  overdue: { label: 'Просрочено', color: '#fb7185', empty: 'Просроченных нет 🎉' },
}
const KINDS: StatsKind[] = ['total', 'work', 'review', 'overdue']

const add = (a: TaskCounts, b: TaskCounts): TaskCounts => ({
  total: a.total + b.total,
  done: a.done + b.done,
  new: a.new + b.new,
  work: a.work + b.work,
  review: a.review + b.review,
  overdue: a.overdue + b.overdue,
})
const zero = (): TaskCounts => ({ total: 0, done: 0, new: 0, work: 0, review: 0, overdue: 0 })

/** Задача попадает в выбранный срез? */
const inKind = (t: StatsTask, k: StatsKind) => (k === 'overdue' ? t.overdue : k === 'total' ? true : t.stage === k)

/** Загрузка сводки + тихое обновление, когда данные поменялись снаружи (агент). */
export function useStats(): StatsOverview | null {
  const [data, setData] = useState<StatsOverview | null>(null)
  const load = useCallback(() => void rpc('stats.overview').then(setData).catch(() => {}), [])
  useEffect(() => {
    load()
    const off = window.api.on('data-changed', load)
    window.addEventListener('focus', load)
    return () => {
      off()
      window.removeEventListener('focus', load)
    }
  }, [load])
  return data
}

export function StatsCard({ data }: { data: StatsOverview | null }) {
  const navigate = useNavigate()
  const [kind, setKind] = useState<StatsKind>(() => (localStorage.getItem('spider:stats-kind') as StatsKind) || 'total')
  const choose = (k: StatsKind) => {
    setKind(k)
    try {
      localStorage.setItem('spider:stats-kind', k)
    } catch {
      /* ignore */
    }
  }

  // сумма по дереву: паук = свои задачи + все подразделы
  const { agg, totals, ownTasks } = useMemo(() => {
    const agg = new Map<string, TaskCounts>()
    const ownTasks = new Map<string, StatsTask[]>()
    if (!data) return { agg, totals: zero(), ownTasks }
    const byId = new Map(data.spaces.map((s) => [s.id, s]))
    let totals = zero()
    for (const s of data.spaces) {
      totals = add(totals, s.own)
      for (let cur: typeof s | undefined = s, g = 0; cur && g < 50; g++) {
        agg.set(cur.id, add(agg.get(cur.id) ?? zero(), s.own))
        cur = cur.parentId ? byId.get(cur.parentId) : undefined
      }
    }
    for (const t of data.tasks) ownTasks.set(t.nodeId, [...(ownTasks.get(t.nodeId) ?? []), t])
    return { agg, totals, ownTasks }
  }, [data])

  const count = (c: TaskCounts | undefined, k: StatsKind) => (c ? c[k] : 0)
  const color = STAT_META[kind].color
  // в срезах «в работе / на проверке / просрочено» под пауком видны сами задачи
  const tasksOf = (id: string) => (kind === 'total' ? [] : (ownTasks.get(id) ?? []).filter((t) => inKind(t, kind)))

  return (
    <div>
      <div className="grid grid-cols-4 gap-1.5">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            className={`dock-stat ${kind === k ? 'is-on' : ''}`}
            style={{ '--c': STAT_META[k].color } as CSSProperties}
            onClick={() => choose(k)}
          >
            <span className={`dock-stat-n ${k === 'overdue' && totals.overdue > 0 ? 'is-alert' : ''}`}>
              {data ? totals[k] : '–'}
            </span>
            <span className="dock-stat-label">{STAT_META[k].label}</span>
          </button>
        ))}
      </div>
      {data && totals.total > 0 && (
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-white/[0.05]" title="Новые · в работе · на проверке · готово">
          {(['new', 'work', 'review', 'done'] as const).map((s) =>
            totals[s] ? (
              <span
                key={s}
                style={{
                  width: `${(totals[s] / totals.total) * 100}%`,
                  background: { new: '#94a3b8', work: '#60a5fa', review: '#f59e0b', done: '#34d399' }[s],
                }}
              />
            ) : null,
          )}
        </div>
      )}
      {data && kind === 'total' && totals.total > 0 && (
        <div className="mt-1.5 flex justify-between text-[11px] text-white/35">
          <span>новые {totals.new}</span>
          <span>готово {totals.done}</span>
        </div>
      )}

      <div className="mt-3">
        {data && (
          <SpaceTree
            items={data.spaces}
            canSelect={(s) => count(agg.get(s.id), kind) > 0}
            onSelect={(id) => navigate({ screen: 'space', nodeId: id })}
            storageKey="stats"
            emptyText={STAT_META[kind].empty}
            showRole={false}
            badge={(s) => (
              <span className="dock-count" style={{ '--c': color } as CSSProperties}>
                {count(agg.get(s.id), kind)}
              </span>
            )}
            hasExtra={(s) => tasksOf(s.id).length > 0}
            extra={(s) =>
              tasksOf(s.id).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="dock-task"
                  onClick={() => navigate({ screen: 'space', nodeId: t.nodeId, taskId: t.id })}
                >
                  <span className="dock-task-dot" style={{ background: STAT_META[t.overdue ? 'overdue' : kind].color }} />
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  {t.priority > 0 && <Flag size={11} style={{ color: priorityMeta(t.priority).color ?? undefined }} />}
                  {t.dueDate && (
                    <span className={`shrink-0 text-[11px] ${t.overdue ? 'text-rose-400' : 'text-white/35'}`}>
                      {relativeDay(t.dueDate)}
                    </span>
                  )}
                </button>
              ))
            }
          />
        )}
      </div>
    </div>
  )
}
