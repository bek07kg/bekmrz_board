/**
 * Регулярные дела: то, что нужно делать каждый день / неделю / месяц или со своим интервалом.
 * Статус — только «сделано / не сделано» за текущий период; с новым периодом отметка снимается сама.
 * RoutinesCard — на главном экране, RoutinesList — все дела, RoutineEditor — карточка (шаги, приоритет, теги…).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bell, Check, Flag, ListChecks, Plus, Repeat, Trash2, X } from 'lucide-react'
import type { Priority, RepeatUnit, Routine, RoutinePatch } from '@shared/api'
import { WEEKDAY_SHORT, describeSchedule, type Schedule } from '@shared/routines'
import { rpc } from '../lib/api'
import { loadAllSpaces, type SpaceInfo } from '../calendar/spaces'
import { TagInput } from '../space/TagInput'
import { PRIORITIES, priorityMeta, relativeDay } from '../space/taskMeta'
import { Modal, useConfirm } from '../ui/Modal'
import { SpacePicker } from '../ui/SpaceTree'
import { SpaceIcon } from '../ui/SpaceIcon'
import '../space/space.css'

const schedOf = (r: Routine): Schedule => ({
  unit: r.unit,
  every: r.every,
  weekdays: r.weekdays,
  monthDay: r.monthDay,
  start: r.startDate,
})

/** «сегодня», «с пн», «с 1 дек» — с какого дня текущий период; не началось — «с …». */
function periodText(r: Routine): string {
  if (!r.period) return `в первый раз ${relativeDay(r.next)}`
  if (r.dueToday) return 'сегодня'
  return `с ${relativeDay(r.period)}`
}

/** Что делать сейчас: текущий период идёт и не сделано (сегодняшние — выше). */
export function sortRoutines(list: Routine[]): Routine[] {
  const rank = (r: Routine) => (!r.period ? 3 : r.done ? 2 : r.dueToday ? 0 : 1)
  return [...list].sort((a, b) => rank(a) - rank(b) || b.priority - a.priority || a.position - b.position)
}

export function useRoutines() {
  const [routines, setRoutines] = useState<Routine[] | null>(null)
  const load = useCallback(() => void rpc('routines.list').then(setRoutines).catch(() => {}), [])
  useEffect(() => {
    load()
    const off = window.api.on('data-changed', load)
    // новый день — новые периоды: перечитать при возвращении в окно
    window.addEventListener('focus', load)
    const t = setInterval(load, 5 * 60_000)
    return () => {
      off()
      window.removeEventListener('focus', load)
      clearInterval(t)
    }
  }, [load])
  const put = useCallback((r: Routine) => {
    setRoutines((cur) => (cur ? (cur.some((x) => x.id === r.id) ? cur.map((x) => (x.id === r.id ? r : x)) : [...cur, r]) : [r]))
    return r
  }, [])
  const patch = useCallback(async (id: string, p: RoutinePatch) => put(await rpc('routines.update', id, p)), [put])
  const setDone = useCallback(async (id: string, done: boolean) => put(await rpc('routines.setDone', id, done)), [put])
  const create = useCallback(async (title: string) => put(await rpc('routines.create', { title })), [put])
  const remove = useCallback(async (id: string) => {
    await rpc('routines.remove', id)
    setRoutines((cur) => cur?.filter((x) => x.id !== id) ?? cur)
  }, [])
  return { routines, put, patch, setDone, create, remove, reload: load }
}
type RoutinesApi = ReturnType<typeof useRoutines>

/** Кружок «сделано / не сделано». */
function DoneCheck({ r, onToggle }: { r: Routine; onToggle: () => void }) {
  return (
    <button
      type="button"
      disabled={!r.period}
      className={`routine-check ${r.done ? 'is-on' : ''}`}
      title={!r.period ? 'Ещё не началось' : r.done ? 'Сделано — снять отметку' : 'Отметить: сделано'}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      {r.done && <Check size={12} strokeWidth={3.5} />}
    </button>
  )
}

/** Прошлые периоды точками: сделано — зелёная, нет — тусклая. */
function History({ r }: { r: Routine }) {
  if (!r.history.length) return null
  return (
    <span className="routine-history" title="Прошлые разы: зелёный — сделано">
      {r.history.map((ok, i) => (
        <span key={i} className={ok ? 'is-ok' : ''} />
      ))}
    </span>
  )
}

function RoutineRow({ r, api, onEdit, spaces }: { r: Routine; api: RoutinesApi; onEdit: () => void; spaces?: Map<string, SpaceInfo> }) {
  const doneSteps = r.steps.filter((s) => s.done).length
  const pm = priorityMeta(r.priority)
  const space = r.nodeId ? spaces?.get(r.nodeId) : undefined
  return (
    <div className={`dock-row ${r.done || !r.period ? 'is-dim' : ''}`} onClick={onEdit}>
      <DoneCheck r={r} onToggle={() => void api.setDone(r.id, !r.done)} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate ${r.done ? 'text-white/40 line-through' : ''}`}>{r.title}</span>
        <span className="flex items-center gap-1.5 truncate text-[11px] text-white/35">
          <Repeat size={10} className="shrink-0" />
          <span className="truncate">{describeSchedule(schedOf(r))}</span>
          {!r.dueToday && <span className="shrink-0">· {periodText(r)}</span>}
          {space && (
            <span className="inline-flex shrink-0 items-center gap-1" style={{ color: space.color }}>
              · <SpaceIcon icon={space.icon} size={10} /> {space.title}
            </span>
          )}
        </span>
      </span>
      {r.steps.length > 0 && (
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-white/40">
          <ListChecks size={11} /> {doneSteps}/{r.steps.length}
        </span>
      )}
      {pm.color && <Flag size={11} className="shrink-0" style={{ color: pm.color }} />}
      {r.time && !r.done && r.dueToday && <span className="shrink-0 text-[11px] text-white/40">{r.time}</span>}
    </div>
  )
}

function AddRoutine({ onAdd, autoFocus }: { onAdd: (title: string) => Promise<unknown>; autoFocus?: boolean }) {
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
        placeholder="Новое регулярное дело… (Enter)"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void submit()}
      />
    </div>
  )
}

// ── Главный экран ──────────────────────────────────────────

/** На главном экране — то, что надо сделать сейчас; остальное — в «Все регулярные». */
export function RoutinesCard({ api, onEdit, onOpenAll }: { api: RoutinesApi; onEdit: (r: Routine) => void; onOpenAll: () => void }) {
  const { routines } = api
  const now = useMemo(() => sortRoutines((routines ?? []).filter((r) => r.period)), [routines])
  const later = (routines ?? []).length - now.length
  const create = async (title: string) => onEdit(await api.create(title))
  return (
    <div>
      <AddRoutine onAdd={create} />
      <div className="mt-2 space-y-1">
        {routines && routines.length === 0 && (
          <p className="px-1 py-2 text-[12.5px] leading-relaxed text-white/40">
            Дела, которые повторяются: каждый день, неделю, месяц — или свой интервал.
          </p>
        )}
        {now.map((r) => (
          <RoutineRow key={r.id} r={r} api={api} onEdit={() => onEdit(r)} />
        ))}
      </div>
      {(routines?.length ?? 0) > 0 && (
        <button type="button" className="dock-link mt-2" onClick={onOpenAll}>
          <Repeat size={13} /> Все регулярные{later > 0 ? ` · позже: ${later}` : ''}
        </button>
      )}
    </div>
  )
}

/** Все регулярные дела: «надо сделать», «сделано», «позже». */
export function RoutinesList({ open, onClose, api, onEdit }: { open: boolean; onClose: () => void; api: RoutinesApi; onEdit: (r: Routine) => void }) {
  const [spaces, setSpaces] = useState<Map<string, SpaceInfo>>(new Map())
  useEffect(() => {
    if (open) void loadAllSpaces().then((l) => setSpaces(new Map(l.map((s) => [s.id, s]))))
  }, [open])
  const list = sortRoutines(api.routines ?? [])
  const groups: { title: string; items: Routine[] }[] = [
    { title: 'Надо сделать', items: list.filter((r) => r.period && !r.done) },
    { title: 'Сделано', items: list.filter((r) => r.period && r.done) },
    { title: 'Первый раз — позже', items: list.filter((r) => !r.period) },
  ]
  return (
    <Modal open={open} onClose={onClose} width={640} title="Регулярные дела">
      <AddRoutine onAdd={async (t) => onEdit(await api.create(t))} autoFocus />
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <div key={g.title} className="mt-4">
              <div className="mb-1.5 text-xs font-medium uppercase tracking-wider text-white/40">
                {g.title} <span className="tabular-nums text-white/25">{g.items.length}</span>
              </div>
              <div className="space-y-1">
                {g.items.map((r) => (
                  <div key={r.id} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <RoutineRow r={r} api={api} onEdit={() => onEdit(r)} spaces={spaces} />
                    </div>
                    <History r={r} />
                  </div>
                ))}
              </div>
            </div>
          ),
      )}
      {api.routines?.length === 0 && <p className="mt-6 text-center text-[13px] text-white/40">Пока нет регулярных дел.</p>}
    </Modal>
  )
}

// ── Карточка регулярного дела ──────────────────────────────

type Preset = 'day' | 'week' | 'month' | 'custom'
const presetOf = (r: Routine): Preset => (r.every > 1 ? 'custom' : r.unit)
const UNIT_WORD: Record<RepeatUnit, string> = { day: 'дней', week: 'недель', month: 'месяцев' }

function Label({ children }: { children: React.ReactNode }) {
  return <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/40">{children}</span>
}

export function RoutineEditor({ routine, api, onClose }: { routine: Routine | null; api: RoutinesApi; onClose: () => void }) {
  const confirm = useConfirm()
  const r = routine ? (api.routines?.find((x) => x.id === routine.id) ?? routine) : null
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [newStep, setNewStep] = useState('')
  const [spaces, setSpaces] = useState<SpaceInfo[]>([])
  const [allTags, setAllTags] = useState<string[]>([])
  const id = routine?.id

  useEffect(() => {
    if (!routine) return
    setTitle(routine.title)
    setDesc(routine.description)
    setNewStep('')
    void loadAllSpaces().then(setSpaces)
    setAllTags([...new Set((api.routines ?? []).flatMap((x) => x.tags))])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (!r) return <Modal open={false} onClose={onClose}>{null}</Modal>

  const patch = (p: RoutinePatch) => void api.patch(r.id, p)
  const close = () => {
    const p: RoutinePatch = {}
    if (title.trim() && title.trim() !== r.title) p.title = title.trim()
    if (desc !== r.description) p.description = desc
    if (Object.keys(p).length) patch(p)
    onClose()
  }
  const setPreset = (p: Preset) => {
    if (p === 'custom') patch({ every: r.every > 1 ? r.every : 2 })
    else patch({ unit: p, every: 1 })
  }
  const preset = presetOf(r)
  const addStep = async () => {
    const t = newStep.trim()
    if (!t) return
    setNewStep('')
    api.put(await rpc('routines.addStep', r.id, t))
  }
  const toggleStep = async (stepId: string, done: boolean) => {
    const next = api.put(await rpc('routines.updateStep', stepId, { done }))
    // все шаги отмечены — дело сделано (как у задач)
    if (done && !next.done && next.steps.length > 0 && next.steps.every((s) => s.done)) void api.setDone(r.id, true)
  }
  const doneSteps = r.steps.filter((s) => s.done).length
  const periodWord = r.unit === 'day' && r.every === 1 ? 'сегодня' : r.period ? `с ${relativeDay(r.period)}` : ''

  return (
    <Modal
      open={!!routine}
      onClose={close}
      width={620}
      title={
        <input
          className="w-full bg-transparent text-[19px] font-semibold tracking-tight outline-none"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title.trim() !== r.title && patch({ title: title.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      }
      footer={
        <>
          <button
            className="btn btn-ghost-danger"
            onClick={async () => {
              if (await confirm({ title: 'Удалить регулярное дело?', text: `«${r.title}»`, okText: 'Удалить', danger: true })) {
                await api.remove(r.id)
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
        {/* Статус: только сделано / не сделано — за текущий период */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!r.period}
            className={`routine-status ${r.done ? 'is-on' : ''}`}
            onClick={() => void api.setDone(r.id, !r.done)}
          >
            <span className="routine-check is-big">{r.done && <Check size={13} strokeWidth={3.5} />}</span>
            {!r.period ? 'Ещё рано' : r.done ? 'Сделано' : 'Не сделано'}
          </button>
          <span className="text-[12.5px] text-white/40">
            {r.period ? `за период ${periodWord} · дальше ${relativeDay(r.next)}` : `в первый раз ${relativeDay(r.next)}`}
          </span>
          <span className="ml-auto">
            <History r={r} />
          </span>
        </div>

        <div>
          <Label>Повторять</Label>
          <div className="seg flex-wrap">
            {(
              [
                ['day', 'Каждый день'],
                ['week', 'Каждую неделю'],
                ['month', 'Каждый месяц'],
                ['custom', 'Свой интервал'],
              ] as [Preset, string][]
            ).map(([p, label]) => (
              <button
                key={p}
                type="button"
                onClick={() => preset !== p && setPreset(p)}
                style={preset === p ? { color: '#fff', background: 'rgba(255,255,255,.09)', borderColor: 'rgba(255,255,255,.12)' } : undefined}
              >
                {label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="mt-2.5 flex items-center gap-2 text-[13.5px] text-white/60">
              Каждые
              <input
                type="number"
                min={1}
                max={365}
                className="input !h-9 !w-20 text-center"
                defaultValue={r.every}
                key={`every-${r.every}`}
                onBlur={(e) => {
                  const n = Math.max(1, Math.min(365, Math.floor(Number(e.target.value) || 1)))
                  if (n !== r.every) patch({ every: n })
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <select
                className="input !h-9 !w-auto [color-scheme:dark]"
                value={r.unit}
                onChange={(e) => patch({ unit: e.target.value as RepeatUnit })}
              >
                {(['day', 'week', 'month'] as RepeatUnit[]).map((u) => (
                  <option key={u} value={u}>
                    {UNIT_WORD[u]}
                  </option>
                ))}
              </select>
            </div>
          )}

          {r.unit === 'week' && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {WEEKDAY_SHORT.map((w, i) => {
                const day = i + 1
                const on = r.weekdays.includes(day)
                return (
                  <button
                    key={day}
                    type="button"
                    className={`routine-day ${on ? 'is-on' : ''}`}
                    onClick={() => patch({ weekdays: on ? r.weekdays.filter((x) => x !== day) : [...r.weekdays, day] })}
                  >
                    {w}
                  </button>
                )
              })}
              {r.weekdays.length === 0 && <span className="self-center text-[12px] text-white/35">не выбраны — в день начала</span>}
            </div>
          )}

          {r.unit === 'month' && (
            <div className="mt-2.5 flex items-center gap-2 text-[13.5px] text-white/60">
              Число месяца
              <input
                type="number"
                min={1}
                max={31}
                placeholder={String(Number(r.startDate.slice(8)))}
                className="input !h-9 !w-20 text-center"
                defaultValue={r.monthDay ?? ''}
                key={`md-${r.monthDay}`}
                onBlur={(e) => {
                  const v = e.target.value.trim()
                  const n = v ? Math.max(1, Math.min(31, Math.floor(Number(v) || 1))) : null
                  if (n !== r.monthDay) patch({ monthDay: n })
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <span className="text-[12px] text-white/35">если в месяце меньше дней — в последний</span>
            </div>
          )}

          <p className="mt-2 text-[12.5px] text-white/45">{describeSchedule(schedOf(r))}</p>
        </div>

        <div className="flex flex-wrap gap-5">
          <div>
            <Label>Начать с</Label>
            <input
              type="date"
              className="input !w-auto [color-scheme:dark]"
              value={r.startDate}
              onChange={(e) => e.target.value && patch({ startDate: e.target.value })}
            />
          </div>
          <div>
            <Label>Напомнить в</Label>
            <div className="flex items-center gap-2">
              <input
                type="time"
                className="input !w-auto [color-scheme:dark]"
                value={r.time ?? ''}
                onChange={(e) => patch({ time: e.target.value || null })}
              />
              {r.time ? (
                <button className="icon-btn" onClick={() => patch({ time: null })} title="Без напоминания">
                  <X size={15} />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[12px] text-white/35">
                  <Bell size={12} /> без напоминания
                </span>
              )}
            </div>
          </div>
        </div>

        <div>
          <Label>Паук — к чему относится</Label>
          <SpacePicker
            items={spaces}
            value={r.nodeId}
            onChange={(nodeId) => patch({ nodeId })}
            noneLabel="Ни к чему — просто моё дело"
            storageKey="routine"
          />
        </div>

        <div>
          <Label>Приоритет</Label>
          <div className="seg">
            {PRIORITIES.map((p) => {
              const active = r.priority === p.value
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => !active && patch({ priority: p.value as Priority })}
                  style={
                    active
                      ? p.color
                        ? { color: p.color, background: `${p.color}1f`, borderColor: `${p.color}55` }
                        : { color: '#fff', background: 'rgba(255,255,255,.09)', borderColor: 'rgba(255,255,255,.12)' }
                      : undefined
                  }
                >
                  {p.color ? <Flag size={13} style={{ color: p.color }} fill={active && p.value === 3 ? 'currentColor' : 'none'} /> : null}
                  {p.label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <Label>Теги</Label>
          <TagInput value={r.tags} onChange={(tags) => patch({ tags })} suggestions={allTags} />
        </div>

        <div>
          <Label>Описание</Label>
          <textarea
            className="input selectable min-h-[80px] resize-y leading-relaxed"
            value={desc}
            placeholder="Подробности…"
            onChange={(e) => setDesc(e.target.value)}
            onBlur={() => desc !== r.description && patch({ description: desc })}
          />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-white/40">Шаги</span>
            {r.steps.length > 0 && (
              <span className={`text-xs tabular-nums ${doneSteps === r.steps.length ? 'text-emerald-400' : 'text-white/45'}`}>
                {doneSteps} из {r.steps.length}
              </span>
            )}
          </div>
          <div className="space-y-1">
            {r.steps.map((s) => (
              <div key={s.id} className="group flex items-center gap-2.5 rounded-xl px-1.5 py-1 hover:bg-white/[0.03]">
                <button
                  disabled={!r.period}
                  onClick={() => void toggleStep(s.id, !s.done)}
                  className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md border transition ${
                    s.done ? 'border-emerald-400 bg-emerald-400 text-black' : 'border-white/25 hover:border-white/50'
                  }`}
                >
                  {s.done && <Check size={12} strokeWidth={3.5} />}
                </button>
                <input
                  defaultValue={s.title}
                  className={`min-w-0 flex-1 bg-transparent text-[13.5px] outline-none ${s.done ? 'text-white/35 line-through' : ''}`}
                  onBlur={(e) => {
                    const t = e.target.value.trim()
                    if (t && t !== s.title) void rpc('routines.updateStep', s.id, { title: t }).then(api.put)
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
                <button
                  className="icon-btn !h-6 !w-6 opacity-0 group-hover:opacity-100"
                  onClick={() => void rpc('routines.removeStep', s.id).then(api.put)}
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
          {r.steps.length > 0 && (
            <p className="mt-3 text-[11.5px] text-white/30">
              Отметки шагов — на текущий период; в новом периоде начинаются заново. Все отмечены — дело «сделано».
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}
