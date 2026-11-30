import { useEffect, useRef, useState } from 'react'
import { Check, Flag, Plus, Trash2, X } from 'lucide-react'
import type { Column, Priority, Step, Task, TaskPatch } from '@shared/api'
import { rpc } from '../lib/api'
import { MentionText } from '../mentions/MentionText'
import { MentionTextarea } from '../mentions/MentionTextarea'
import { AttachmentsPanel } from '../attachments/Attachments'
import { AgentHiddenToggle } from '../ui/AgentHiddenToggle'
import { ReminderField } from '../reminders/ReminderField'
import { Modal, useConfirm } from '../ui/Modal'
import { Field } from '../ui/pickers'
import { useFileTabs } from '../viewers/store'
import { TagInput } from './TagInput'
import { PRIORITIES } from './taskMeta'
import './space.css'

const NEW_TASK_TITLE = 'Новая задача'

/** Подпись секции. Не <label>: внутри кнопки, а клик по метке «нажал» бы первую из них. */
function Section({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-white/40">{label}</span>
        {hint}
      </div>
      {children}
    </div>
  )
}

/**
 * Карточка задачи: название, статус (колонка), приоритет, теги, срок, описание, шаги.
 * Всё сохраняется сразу. Ctrl+Enter — закрыть.
 */
export function TaskModal({
  task,
  columns,
  allTags = [],
  onClose,
  onChange,
  onMove,
  onAllStepsDone,
  onDelete,
}: {
  task: Task | null
  columns: Column[]
  /** Теги, уже используемые на доске — для подсказок. */
  allTags?: string[]
  onClose: () => void
  onChange: (t: Task) => void
  onMove: (columnId: string) => void
  onAllStepsDone: () => void
  onDelete: () => void
}) {
  const confirm = useConfirm()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [editingDesc, setEditingDesc] = useState(false)
  const [newStep, setNewStep] = useState('')
  const [tags, setTags] = useState<string[]>([])
  /** Название пространства, если оно скрыто от агентов (тогда задача скрыта вместе с ним). */
  const [hiddenSpace, setHiddenSpace] = useState<string | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  const spaceId = task?.nodeId
  useEffect(() => {
    setHiddenSpace(null)
    if (!spaceId) return
    let alive = true
    void rpc('nodes.get', spaceId)
      .then((n) => alive && setHiddenSpace(n.agentHidden ? n.title || 'без названия' : null))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [spaceId])

  useEffect(() => {
    if (!task) return
    setTitle(task.title)
    setDescription(task.description)
    setTags(task.tags ?? [])
    setNewStep('')
    if (task.title === NEW_TASK_TITLE) requestAnimationFrame(() => titleRef.current?.select())
    // только при открытии другой задачи
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id])

  // Актуальные значения для закрытия по Ctrl+Enter / Esc (сохранить несохранённое).
  const latest = useRef({ task, title, description, onClose, onChange })
  latest.current = { task, title, description, onClose, onChange }

  const close = useRef(() => {
    const { task: t, title: ti, description: de, onClose: oc, onChange: ch } = latest.current
    if (t) {
      const p: TaskPatch = {}
      if (ti.trim() && ti.trim() !== t.title) p.title = ti.trim()
      if (de !== t.description) p.description = de
      if (Object.keys(p).length) void rpc('tasks.update', t.id, p).then(ch)
    }
    oc()
  }).current

  const open = !!task
  // открыли файл задачи — он показывается вкладкой на экране паука, карточка закрывается (с сохранением)
  const fileSeq = useFileTabs(spaceId ?? '').seq
  const seen = useRef({ space: spaceId, seq: fileSeq })
  useEffect(() => {
    const was = seen.current
    seen.current = { space: spaceId, seq: fileSeq }
    // открыли другую задачу (другого паука) — это не «открыли файл»
    if (was.space === spaceId && was.seq !== fileSeq && open) close()
  }, [spaceId, fileSeq, open, close])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        // поверх открыт диалог подтверждения — не закрываем карточку под ним
        if (document.querySelectorAll('.modal-panel').length > 1 || document.querySelector('.att-lightbox')) return
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, close])

  if (!task) return null

  const patch = async (p: TaskPatch) => onChange(await rpc('tasks.update', task.id, p))

  const changeTags = (next: string[]) => {
    setTags(next)
    void patch({ tags: next })
  }

  const setSteps = (steps: Step[]) => onChange({ ...task, steps })

  const addStep = async () => {
    const t = newStep.trim()
    if (!t) return
    const s = await rpc('steps.create', task.id, t)
    setSteps([...task.steps, s])
    setNewStep('')
  }

  const toggleStep = async (s: Step) => {
    const updated = await rpc('steps.update', s.id, { done: !s.done })
    const steps = task.steps.map((x) => (x.id === s.id ? updated : x))
    setSteps(steps)
    if (steps.length > 0 && steps.every((x) => x.done)) onAllStepsDone()
  }

  const renameStep = async (s: Step, t: string) => {
    if (!t.trim() || t === s.title) return
    const updated = await rpc('steps.update', s.id, { title: t.trim() })
    setSteps(task.steps.map((x) => (x.id === s.id ? updated : x)))
  }

  const removeStep = (s: Step) => {
    setSteps(task.steps.filter((x) => x.id !== s.id))
    void rpc('steps.remove', s.id)
  }

  const done = task.steps.filter((s) => s.done).length
  const pct = task.steps.length ? Math.round((done / task.steps.length) * 100) : 0

  return (
    <Modal
      open
      onClose={close}
      width={620}
      title={
        <input
          ref={titleRef}
          autoFocus={task.title === NEW_TASK_TITLE}
          className="w-full bg-transparent text-[19px] font-semibold tracking-tight outline-none"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== task.title && void patch({ title: title.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      }
      footer={
        <>
          <button
            className="btn btn-ghost-danger"
            onClick={async () => {
              const ok = await confirm({ title: 'Удалить задачу?', text: `«${task.title}»`, okText: 'Удалить', danger: true })
              if (ok) onDelete()
            }}
          >
            <Trash2 size={15} /> Удалить
          </button>
          <div className="flex-1" />
          <span className="mr-1 hidden text-[11px] text-white/25 sm:inline">Ctrl+Enter</span>
          <button className="btn btn-primary" onClick={close}>
            Готово
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Section label="Статус">
          <div className="flex flex-wrap gap-1.5">
            {columns.map((c) => {
              const active = c.id === task.columnId
              return (
                <button
                  key={c.id}
                  onClick={() => !active && onMove(c.id)}
                  className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition"
                  style={{
                    borderColor: active ? c.color : 'rgba(255,255,255,.08)',
                    background: active ? `${c.color}22` : 'transparent',
                    color: active ? c.color : 'rgba(255,255,255,.55)',
                  }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                  {c.title}
                </button>
              )
            })}
          </div>
        </Section>

        <Section label="Приоритет">
          <div className="seg">
            {PRIORITIES.map((p) => {
              const active = (task.priority ?? 0) === p.value
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => !active && void patch({ priority: p.value as Priority })}
                  style={
                    active
                      ? p.color
                        ? { color: p.color, background: `${p.color}1f`, borderColor: `${p.color}55` }
                        : { color: '#fff', background: 'rgba(255,255,255,.09)', borderColor: 'rgba(255,255,255,.12)' }
                      : undefined
                  }
                >
                  {p.color ? (
                    <Flag size={13} style={{ color: p.color }} fill={active && p.value === 3 ? 'currentColor' : 'none'} />
                  ) : null}
                  {p.label}
                </button>
              )
            })}
          </div>
        </Section>

        <Section label="Теги">
          <TagInput value={tags} onChange={changeTags} suggestions={allTags} />
        </Section>

        <Field label="Срок">
          <div className="flex items-center gap-2">
            <input
              type="date"
              className="input !w-auto [color-scheme:dark]"
              value={task.dueDate ?? ''}
              onChange={(e) => void patch({ dueDate: e.target.value || null })}
            />
            {task.dueDate && (
              <button className="icon-btn" onClick={() => void patch({ dueDate: null })} title="Убрать срок">
                <X size={15} />
              </button>
            )}
          </div>
        </Field>

        <ReminderField task={task} onPatch={(p) => void patch(p)} />

        <div>
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/40">Описание</span>
          {editingDesc || !description ? (
            <MentionTextarea
              autoFocus={editingDesc}
              className="input selectable min-h-[90px] resize-y leading-relaxed"
              value={description}
              placeholder="Подробности, мысли… Наберите @, чтобы упомянуть пространство или задачу"
              onChange={setDescription}
              onFocus={() => setEditingDesc(true)}
              onBlur={() => {
                setEditingDesc(false)
                if (description !== task.description) void patch({ description })
              }}
            />
          ) : (
            <div
              className="min-h-[52px] cursor-text rounded-[0.8rem] border border-white/[0.08] bg-white/[0.04] px-[0.85rem] py-[0.65rem] text-[14px] leading-relaxed text-white/90 transition hover:border-white/15"
              onClick={() => setEditingDesc(true)}
              title="Нажмите, чтобы редактировать"
            >
              <MentionText text={description} />
            </div>
          )}
        </div>

        <AttachmentsPanel
          owner={{ taskId: task.id }}
          onCountChange={(n) => n !== task.attachments && onChange({ ...latest.current.task!, attachments: n })}
        />

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-white/40">Шаги</span>
            {task.steps.length > 0 && (
              <span className={`text-xs tabular-nums ${pct === 100 ? 'text-emerald-400' : 'text-white/45'}`}>
                {done} из {task.steps.length} · {pct}%
              </span>
            )}
          </div>
          {task.steps.length > 0 && (
            <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${pct}%`, background: pct === 100 ? '#34d399' : '#fff' }}
              />
            </div>
          )}

          <div className="space-y-1">
            {task.steps.map((s) => (
              <div key={s.id} className="group flex items-center gap-2.5 rounded-xl px-1.5 py-1 hover:bg-white/[0.03]">
                <button
                  onClick={() => void toggleStep(s)}
                  className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition ${
                    s.done ? 'border-emerald-400 bg-emerald-400 text-black' : 'border-white/25 hover:border-white/50'
                  }`}
                >
                  {s.done && <Check size={12} strokeWidth={3.5} />}
                </button>
                <input
                  defaultValue={s.title}
                  className={`min-w-0 flex-1 bg-transparent text-[13.5px] outline-none ${s.done ? 'text-white/35 line-through' : ''}`}
                  onBlur={(e) => void renameStep(s, e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
                <button
                  className="icon-btn !h-6 !w-6 opacity-0 group-hover:opacity-100"
                  onClick={() => removeStep(s)}
                  title="Удалить шаг"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>

          <div className="mt-1.5 flex items-center gap-2.5 px-1.5">
            <Plus size={18} className="shrink-0 text-white/30" />
            <input
              value={newStep}
              placeholder="Добавить шаг… (Enter)"
              className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] outline-none placeholder:text-white/30"
              onChange={(e) => setNewStep(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void addStep()}
            />
          </div>
          {task.steps.length > 0 && (
            <p className="mt-3 text-[11.5px] text-white/30">
              Когда все шаги отмечены, задача сама переходит в колонку «готово».
            </p>
          )}
        </div>

        <AgentHiddenToggle
          value={task.agentHidden}
          onChange={(agentHidden) => void patch({ agentHidden })}
          what="эту задачу"
          inheritedFrom={hiddenSpace ?? undefined}
        />
      </div>
    </Modal>
  )
}
