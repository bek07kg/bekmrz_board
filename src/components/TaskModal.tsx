import { useEffect, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import type { Module, Status, Task } from '../types'
import { IconClose, IconTrash, IconBox } from './Icons'
import { Field, Scrim } from './modalKit'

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
        moduleId: target.moduleId,
        statusIds: target.presetStatusId ? [target.presetStatusId] : [],
      },
    )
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

  const handleSave = () => {
    if (!form.title?.trim() || !target) return
    onSave({
      ...form,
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
                              background: 'rgba(255,255,255,0.04)',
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
                            background: 'rgba(255,255,255,0.04)',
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

          <Field label="Теги (через запятую)">
            <input
              className="input"
              placeholder="ui, api, backend"
              value={(form.tags ?? []).join(', ')}
              onChange={(e) =>
                set(
                  'tags',
                  e.target.value
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean),
                )
              }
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
