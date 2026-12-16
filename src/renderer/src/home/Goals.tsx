/**
 * Цели — самые приоритетные цели на главном экране.
 * Статус: не достигнуто / перенесено / достигнуто; срок — по желанию.
 * GoalsCard — список на главном экране, GoalsBoard — доска с тремя колонками (перетаскивание), GoalEditor — карточка цели.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { CalendarClock, Check, Columns3, Plus, Trash2, X } from 'lucide-react'
import type { Goal, GoalPatch, GoalStatus } from '@shared/api'
import { rpc } from '../lib/api'
import { dueTone, relativeDay } from '../space/taskMeta'
import { Modal, useConfirm } from '../ui/Modal'

export const GOAL_STATUS: Record<GoalStatus, { label: string; color: string }> = {
  pending: { label: 'Не достигнуто', color: '#a1a1aa' },
  postponed: { label: 'Перенесено', color: '#f59e0b' },
  achieved: { label: 'Достигнуто', color: '#34d399' },
}
const ORDER: GoalStatus[] = ['pending', 'postponed', 'achieved']

/** Цели + перечитывание при изменениях снаружи. */
export function useGoals() {
  const [goals, setGoals] = useState<Goal[] | null>(null)
  const load = useCallback(() => void rpc('goals.list').then(setGoals).catch(() => {}), [])
  useEffect(() => {
    load()
    return window.api.on('data-changed', load)
  }, [load])
  const patch = useCallback(async (id: string, p: GoalPatch) => {
    const g = await rpc('goals.update', id, p)
    setGoals((cur) => cur?.map((x) => (x.id === id ? g : x)) ?? cur)
    return g
  }, [])
  const create = useCallback(async (title: string) => {
    const g = await rpc('goals.create', title)
    setGoals((cur) => [g, ...(cur ?? [])])
    return g
  }, [])
  const remove = useCallback(async (id: string) => {
    await rpc('goals.remove', id)
    setGoals((cur) => cur?.filter((x) => x.id !== id) ?? cur)
  }, [])
  return { goals, setGoals, patch, create, remove, reload: load }
}
type GoalsApi = ReturnType<typeof useGoals>

function DueLabel({ goal }: { goal: Goal }) {
  if (!goal.dueDate) return null
  const tone = dueTone(goal.dueDate, goal.status === 'achieved')
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 text-[11px] ${
        tone === 'overdue' ? 'text-rose-400' : tone === 'today' ? 'text-amber-300' : 'text-white/40'
      }`}
    >
      <CalendarClock size={11} />
      {relativeDay(goal.dueDate)}
    </span>
  )
}

/** Переключатель статуса: три кнопки. */
function StatusSeg({ value, onChange, small }: { value: GoalStatus; onChange: (s: GoalStatus) => void; small?: boolean }) {
  return (
    <div className={`goal-seg ${small ? 'is-small' : ''}`}>
      {ORDER.map((s) => (
        <button
          key={s}
          type="button"
          className={value === s ? 'is-on' : ''}
          style={{ '--c': GOAL_STATUS[s].color } as CSSProperties}
          onClick={(e) => {
            e.stopPropagation()
            if (value !== s) onChange(s)
          }}
        >
          {GOAL_STATUS[s].label}
        </button>
      ))}
    </div>
  )
}

/** Строка ввода «Новая цель…». */
function AddGoal({ onAdd, autoFocus }: { onAdd: (title: string) => Promise<unknown>; autoFocus?: boolean }) {
  const [title, setTitle] = useState('')
  const submit = async () => {
    const t = title.trim()
    if (!t) return
    setTitle('')
    await onAdd(t)
  }
  return (
    <div className="dock-add">
      <Plus size={15} className="shrink-0 text-white/35" />
      <input
        autoFocus={autoFocus}
        value={title}
        placeholder="Новая цель… (Enter)"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void submit()}
      />
    </div>
  )
}

// ── Главный экран ──────────────────────────────────────────

export function GoalsCard({ api, onOpenBoard, onEdit }: { api: GoalsApi; onOpenBoard: () => void; onEdit: (g: Goal) => void }) {
  const { goals, patch, create } = api
  const [showDone, setShowDone] = useState(false)
  const active = (goals ?? []).filter((g) => g.status !== 'achieved')
  const done = (goals ?? []).filter((g) => g.status === 'achieved')
  return (
    <div>
      <AddGoal onAdd={create} />
      <div className="mt-2 space-y-1">
        {goals && goals.length === 0 && (
          <p className="px-1 py-2 text-[12.5px] leading-relaxed text-white/40">
            Впишите самые важные цели — они всегда будут перед глазами.
          </p>
        )}
        {active.map((g) => (
          <GoalRow key={g.id} goal={g} onEdit={() => onEdit(g)} onStatus={(s) => void patch(g.id, { status: s })} />
        ))}
        {done.length > 0 && (
          <button type="button" className="dock-more" onClick={() => setShowDone((v) => !v)}>
            {showDone ? 'Скрыть достигнутые' : `Достигнуто: ${done.length}`}
          </button>
        )}
        {showDone &&
          done.map((g) => (
            <GoalRow key={g.id} goal={g} onEdit={() => onEdit(g)} onStatus={(s) => void patch(g.id, { status: s })} />
          ))}
      </div>
      <button type="button" className="dock-link mt-2" onClick={onOpenBoard}>
        <Columns3 size={13} /> Доска целей
      </button>
    </div>
  )
}

function GoalRow({ goal, onEdit, onStatus }: { goal: Goal; onEdit: () => void; onStatus: (s: GoalStatus) => void }) {
  const st = GOAL_STATUS[goal.status]
  const achieved = goal.status === 'achieved'
  return (
    <div className="dock-row group" onClick={onEdit} style={{ '--c': st.color } as CSSProperties}>
      <button
        type="button"
        className={`goal-check ${achieved ? 'is-on' : ''}`}
        title={achieved ? 'Вернуть в «не достигнуто»' : 'Отметить «достигнуто»'}
        onClick={(e) => {
          e.stopPropagation()
          onStatus(achieved ? 'pending' : 'achieved')
        }}
      >
        {achieved && <Check size={11} strokeWidth={3.5} />}
      </button>
      <span className={`min-w-0 flex-1 truncate ${achieved ? 'text-white/40 line-through' : ''}`}>{goal.title}</span>
      {goal.status === 'postponed' && <span className="goal-pill">перенесено</span>}
      <DueLabel goal={goal} />
    </div>
  )
}

// ── Доска целей ────────────────────────────────────────────

export function GoalsBoard({
  open,
  onClose,
  api,
  onEdit,
}: {
  open: boolean
  onClose: () => void
  api: GoalsApi
  onEdit: (g: Goal) => void
}) {
  const { goals, patch, create } = api
  const [over, setOver] = useState<GoalStatus | null>(null)
  const dragId = useRef<string | null>(null)
  return (
    <Modal open={open} onClose={onClose} width={1040} title="Доска целей">
      <div className="mb-4 max-w-md">
        <AddGoal onAdd={create} autoFocus />
      </div>
      <div className="grid grid-cols-3 gap-3">
        {ORDER.map((s) => {
          const list = (goals ?? []).filter((g) => g.status === s)
          return (
            <section
              key={s}
              className={`goal-col ${over === s ? 'is-over' : ''}`}
              style={{ '--c': GOAL_STATUS[s].color } as CSSProperties}
              onDragOver={(e) => {
                if (!dragId.current) return
                e.preventDefault()
                setOver(s)
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null)
              }}
              onDrop={(e) => {
                e.preventDefault()
                setOver(null)
                const id = dragId.current
                dragId.current = null
                const g = goals?.find((x) => x.id === id)
                if (g && g.status !== s) void patch(g.id, { status: s })
              }}
            >
              <div className="goal-col-head">
                <span className="h-2 w-2 rounded-full" style={{ background: GOAL_STATUS[s].color }} />
                {GOAL_STATUS[s].label}
                <span className="ml-auto tabular-nums text-white/35">{list.length}</span>
              </div>
              <div className="flex min-h-24 flex-col gap-2">
                {list.map((g) => (
                  <div
                    key={g.id}
                    draggable
                    className="goal-card m-pop"
                    onDragStart={(e) => {
                      dragId.current = g.id
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragEnd={() => {
                      dragId.current = null
                      setOver(null)
                    }}
                    onClick={() => onEdit(g)}
                  >
                    <div className={`text-[14px] font-medium leading-snug ${s === 'achieved' ? 'text-white/60' : ''}`}>
                      {g.title}
                    </div>
                    {g.description && <div className="mt-1 line-clamp-2 text-[12.5px] text-white/45">{g.description}</div>}
                    {g.dueDate && (
                      <div className="mt-2">
                        <DueLabel goal={g} />
                      </div>
                    )}
                  </div>
                ))}
                {list.length === 0 && <div className="goal-empty">Перетащите цель сюда</div>}
              </div>
            </section>
          )
        })}
      </div>
    </Modal>
  )
}

// ── Карточка цели ──────────────────────────────────────────

export function GoalEditor({ goal, api, onClose }: { goal: Goal | null; api: GoalsApi; onClose: () => void }) {
  const confirm = useConfirm()
  const { patch, remove } = api
  const [g, setG] = useState<Goal | null>(goal)
  const [title, setTitle] = useState(goal?.title ?? '')
  const [desc, setDesc] = useState(goal?.description ?? '')
  useEffect(() => {
    setG(goal)
    setTitle(goal?.title ?? '')
    setDesc(goal?.description ?? '')
  }, [goal])
  if (!g) return <Modal open={false} onClose={onClose}>{null}</Modal>

  const save = async (p: GoalPatch) => setG(await patch(g.id, p))
  const close = () => {
    const p: GoalPatch = {}
    if (title.trim() && title.trim() !== g.title) p.title = title.trim()
    if (desc !== g.description) p.description = desc
    if (Object.keys(p).length) void patch(g.id, p)
    onClose()
  }

  return (
    <Modal
      open={!!goal}
      onClose={close}
      width={560}
      title={
        <input
          className="w-full bg-transparent text-[19px] font-semibold tracking-tight outline-none"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title.trim() !== g.title && void save({ title: title.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      }
      footer={
        <>
          <button
            className="btn btn-ghost-danger"
            onClick={async () => {
              if (await confirm({ title: 'Удалить цель?', text: `«${g.title}»`, okText: 'Удалить', danger: true })) {
                await remove(g.id)
                onClose()
              }
            }}
          >
            <Trash2 size={15} /> Удалить
          </button>
          <div className="flex-1" />
          <button className="btn btn-primary" onClick={close}>
            Готово
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/40">Статус</span>
          <StatusSeg value={g.status} onChange={(s) => void save({ status: s })} />
        </div>
        <div>
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/40">
            Срок <span className="normal-case tracking-normal text-white/25">— по желанию</span>
          </span>
          <div className="flex items-center gap-2">
            <input
              type="date"
              className="input !w-auto [color-scheme:dark]"
              value={g.dueDate ?? ''}
              onChange={(e) => void save({ dueDate: e.target.value || null })}
            />
            {g.dueDate && (
              <button className="icon-btn" onClick={() => void save({ dueDate: null })} title="Без срока">
                <X size={15} />
              </button>
            )}
          </div>
          {g.status === 'postponed' && (
            <p className="mt-1.5 text-[12px] text-white/35">Перенесли — поставьте новый срок, если он есть.</p>
          )}
        </div>
        <div>
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/40">Описание</span>
          <textarea
            className="input selectable min-h-[110px] resize-y leading-relaxed"
            value={desc}
            placeholder="Зачем эта цель, как пойму, что достиг…"
            onChange={(e) => setDesc(e.target.value)}
            onBlur={() => desc !== g.description && void save({ description: desc })}
          />
        </div>
      </div>
    </Modal>
  )
}
