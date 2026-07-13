import { useEffect, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import type { Module, Status, Task, TaskStep } from '../types'
import { IconClose, IconTrash, IconBox, IconPlus, IconCheck } from './Icons'
import { stepsProgress, progressColor } from '../format'
import { Field, Scrim } from './modalKit'

const stepId = () =>
  `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

export interface TaskTarget {
  /** Существующая задача (редактирование) или null (создание). */
  task: Task | null
  projectId: string
  moduleId: string
  projectTitle: string
  /** Предвыбранный статус при создании (или null). */
  presetStatusId: string | null
}

interface Props {
  target: TaskTarget | null
  statuses: Status[]
  modules: Module[]
  onClose: () => void
  onSave: (
    task: Partial<Task> & { id?: string; projectId: string; moduleId: string },
  ) => void
  onDelete: (id: string) => void
}

export function TaskModal({
  target,
  statuses,
  modules,
  onClose,
  onSave,
  onDelete,
}: Props) {
  const [form, setForm] = useState<Partial<Task>>({})
  // Теги храним как сырой текст, чтобы запятая при вводе не «съедалась»;
  // в массив разбиваем только при сохранении.
  const [tagsText, setTagsText] = useState('')

  useEffect(() => {
    if (!target) return
    setForm(
      target.task ?? {
        title: '',
        description: '',
        progress: 0,
        startDate: null,
        endDate: null,
        tags: [],
        steps: [],
        moduleId: target.moduleId,
        statusIds: target.presetStatusId ? [target.presetStatusId] : [],
      },
    )
    setTagsText((target.task?.tags ?? []).join(', '))
  }, [target])

  const isEdit = Boolean(target?.task)

  const set = <K extends keyof Task>(key: K, value: Task[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  // Одиночный выбор: клик выбирает статус, повторный клик — снимает (без статуса)
  const selectStatus = (id: string) =>
    setForm((f) => ({
      ...f,
      statusIds: (f.statusIds ?? []).includes(id) ? [] : [id],
    }))

  // -------- Шаги (чек-лист) --------------------------------------------
  const steps = form.steps ?? []
  // Статус «Завершено» (если он есть в списке статусов)
  const doneStatusId = statuses.find((s) => s.id === 'done')?.id ?? null

  // Обновляет шаги и, если ВСЕ значимые шаги выполнены, автоматически
  // переводит задачу в статус «Завершено». Обратно статус не откатываем.
  const applyStepsAutoStatus = (next: TaskStep[]) => {
    const real = next.filter((s) => s.title.trim())
    const allDone = real.length > 0 && real.every((s) => s.done)
    setForm((f) => ({
      ...f,
      steps: next,
      ...(allDone && doneStatusId ? { statusIds: [doneStatusId] } : {}),
    }))
  }

  const setSteps = (next: TaskStep[]) => set('steps', next)
  const addStep = () =>
    setSteps([...steps, { id: stepId(), title: '', done: false }])
  const updateStepTitle = (id: string, title: string) =>
    setSteps(steps.map((s) => (s.id === id ? { ...s, title } : s)))
  const toggleStep = (id: string) =>
    applyStepsAutoStatus(
      steps.map((s) => (s.id === id ? { ...s, done: !s.done } : s)),
    )
  const removeStep = (id: string) =>
    applyStepsAutoStatus(steps.filter((s) => s.id !== id))
  const markAllDone = () =>
    applyStepsAutoStatus(steps.map((s) => ({ ...s, done: true })))

  const doneCount = steps.filter((s) => s.done).length
  const computedProgress = stepsProgress(steps)

  const handleSave = () => {
    if (!form.title?.trim() || !target) return
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    // если есть шаги — прогресс считаем по ним, иначе берём ручной
    const cleanSteps = steps.filter((s) => s.title.trim())
    const progress = cleanSteps.length
      ? stepsProgress(cleanSteps)
      : form.progress ?? 0
    onSave({
      ...form,
      tags,
      steps: cleanSteps,
      progress,
      id: target.task?.id,
      projectId: target.projectId,
      moduleId: form.moduleId ?? target.moduleId,
    })
    onClose()
  }

  const selected = form.statusIds ?? []

  return (
    <AnimatePresence>
      {target && (
        <Scrim onClose={onClose}>
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight">
              {isEdit ? 'Редактировать задачу' : 'Новая задача'}
            </h2>
            <button
              className="btn btn-ghost grid h-8 w-8 place-items-center rounded-xl2 p-0"
              onClick={onClose}
              aria-label="Закрыть"
            >
              <IconClose className="h-[18px] w-[18px]" />
            </button>
          </div>
          <div className="text-dim mb-4 text-xs">
            Проект: {target.projectTitle}
          </div>

          <Field label="Название задачи">
            <input
              className="input"
              autoFocus
              placeholder="Напр. Сверстать главную"
              value={form.title ?? ''}
              onChange={(e) => set('title', e.target.value)}
            />
          </Field>

          {/* Модуль (если их несколько) */}
          {modules.length > 1 && (
            <Field label="Модуль">
              <div className="flex flex-wrap gap-2">
                {modules.map((m) => {
                  const active = (form.moduleId ?? target?.moduleId) === m.id
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => set('moduleId', m.id)}
                      className="flex items-center gap-2 rounded-xl2 px-3 py-2 text-[13px] font-semibold transition"
                      style={
                        active
                          ? {
                              background: m.color + '2e',
                              color: m.color,
                              border: `1px solid ${m.color}`,
                            }
                          : {
                              background: 'rgb(var(--ink) / 0.04)',
                              color: 'var(--text-dim)',
                              border: '1px solid var(--glass-border)',
                            }
                      }
                    >
                      <IconBox className="h-4 w-4" />
                      {m.title}
                    </button>
                  )
                })}
              </div>
            </Field>
          )}

          {/* Статус — один */}
          <Field label="Статус">
            <div className="flex flex-wrap gap-2">
              {statuses.map((st) => {
                const active = selected.includes(st.id)
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => selectStatus(st.id)}
                    className="flex items-center gap-2 rounded-xl2 px-3 py-2 text-[13px] font-semibold transition"
                    style={
                      active
                        ? {
                            background: st.color + '2e',
                            color: st.color,
                            border: `1px solid ${st.color}`,
                            boxShadow: `0 0 0 3px ${st.color}22`,
                          }
                        : {
                            background: 'rgb(var(--ink) / 0.04)',
                            color: 'var(--text-dim)',
                            border: '1px solid var(--glass-border)',
                          }
                    }
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{
                        background: active ? st.color : 'transparent',
                        border: `2px solid ${st.color}`,
                      }}
                    />
                    {st.title}
                  </button>
                )
              })}
            </div>
          </Field>

          <Field label="Описание">
            <textarea
              className="textarea"
              placeholder="Детали задачи..."
              value={form.description ?? ''}
              onChange={(e) => set('description', e.target.value)}
            />
          </Field>

          {/* Шаги задачи (чек-лист) */}
          <Field label="Шаги">
            {steps.length > 0 && (
              <>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-dim text-xs font-semibold">
                    Выполнено {doneCount} из {steps.length} · {computedProgress}%
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost h-7 shrink-0 gap-1.5 px-2 text-[12px]"
                    onClick={markAllDone}
                    title="Отметить все шаги выполненными"
                  >
                    <IconCheck className="h-3.5 w-3.5" />
                    Всё выполнено
                  </button>
                </div>
                <div className="progress-track mb-2.5 h-1.5 overflow-hidden rounded-full">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${computedProgress}%`,
                      background: `linear-gradient(90deg, #f43f5e, ${progressColor(computedProgress)})`,
                      boxShadow: `0 0 8px ${progressColor(computedProgress, 0.6)}`,
                    }}
                  />
                </div>
              </>
            )}

            <div className="flex flex-col gap-1.5">
              {steps.map((s) => (
                <div key={s.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleStep(s.id)}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-md border transition"
                    style={
                      s.done
                        ? {
                            background: '#34d399',
                            borderColor: '#34d399',
                            color: '#04120c',
                          }
                        : { borderColor: 'rgb(var(--ink) / 0.25)' }
                    }
                    aria-label={s.done ? 'Выполнено' : 'Не выполнено'}
                  >
                    {s.done && <IconCheck className="h-4 w-4" />}
                  </button>
                  <input
                    className="input flex-1"
                    placeholder="Что нужно сделать"
                    value={s.title}
                    onChange={(e) => updateStepTitle(s.id, e.target.value)}
                    style={
                      s.done
                        ? {
                            textDecoration: 'line-through',
                            color: 'var(--text-dim)',
                          }
                        : undefined
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost grid h-8 w-8 shrink-0 place-items-center rounded-lg p-0"
                    onClick={() => removeStep(s.id)}
                    aria-label="Удалить шаг"
                  >
                    <IconClose className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="column-add mt-2 flex w-full items-center justify-center gap-2 rounded-xl2 p-2.5 text-sm font-semibold"
              onClick={addStep}
            >
              <IconPlus className="h-4 w-4" />
              Добавить шаг
            </button>
          </Field>

          <div className="flex gap-3">
            <Field label="Дата начала" className="flex-1">
              <input
                className="input"
                type="date"
                value={form.startDate ?? ''}
                onChange={(e) => set('startDate', e.target.value || null)}
              />
            </Field>
            <Field label="Дата окончания" className="flex-1">
              <input
                className="input"
                type="date"
                value={form.endDate ?? ''}
                onChange={(e) => set('endDate', e.target.value || null)}
              />
            </Field>
          </div>

          {/* Ручной прогресс — только если шагов нет (иначе считается по шагам) */}
          {steps.length === 0 && (
            <Field label="Прогресс">
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  className="flex-1 accent-accent"
                  value={form.progress ?? 0}
                  onChange={(e) => set('progress', Number(e.target.value))}
                />
                <span className="min-w-[44px] text-right text-sm font-bold">
                  {form.progress ?? 0}%
                </span>
              </div>
            </Field>
          )}

          <Field label="Теги (через запятую)">
            <input
              className="input"
              placeholder="ui, api, backend"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
            />
          </Field>

          <div className="mt-6 flex gap-2.5">
            {isEdit && (
              <button
                className="btn btn-danger grid h-auto shrink-0 place-items-center px-3"
                onClick={() => {
                  onDelete(target.task!.id)
                  onClose()
                }}
                aria-label="Удалить задачу"
              >
                <IconTrash className="h-[18px] w-[18px]" />
              </button>
            )}
            <button className="btn flex-1 justify-center" onClick={onClose}>
              Отмена
            </button>
            <button
              className="btn btn-primary flex-1 justify-center"
              onClick={handleSave}
            >
              {isEdit ? 'Сохранить' : 'Создать'}
            </button>
          </div>
        </Scrim>
      )}
    </AnimatePresence>
  )
}
