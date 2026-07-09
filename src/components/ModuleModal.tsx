import { useEffect, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import type { Module } from '../types'
import { PALETTE } from '../types'
import { IconClose, IconTrash } from './Icons'
import { Field, Scrim } from './modalKit'

export interface ModuleTarget {
  /** Существующий модуль (редактирование) или null (создание). */
  module: Module | null
  projectId: string
  projectTitle: string
  /** Можно ли удалять (нельзя удалить последний модуль проекта). */
  canDelete: boolean
}

interface Props {
  target: ModuleTarget | null
  onClose: () => void
  onSave: (module: Partial<Module> & { id?: string; projectId: string }) => void
  onDelete: (id: string) => void
}

export function ModuleModal({ target, onClose, onSave, onDelete }: Props) {
  const [form, setForm] = useState<Partial<Module>>({})

  useEffect(() => {
    if (!target) return
    setForm(target.module ?? { title: '', color: PALETTE[0] })
  }, [target])

  const isEdit = Boolean(target?.module)

  const set = <K extends keyof Module>(key: K, value: Module[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  const handleSave = () => {
    if (!form.title?.trim() || !target) return
    onSave({ ...form, id: target.module?.id, projectId: target.projectId })
    onClose()
  }

  return (
    <AnimatePresence>
      {target && (
        <Scrim onClose={onClose}>
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight">
              {isEdit ? 'Редактировать модуль' : 'Новый модуль'}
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

          <Field label="Название модуля">
            <input
              className="input"
              autoFocus
              placeholder="Напр. Frontend, Backend, Дизайн"
              value={form.title ?? ''}
              onChange={(e) => set('title', e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSave()}
            />
          </Field>

          <Field label="Цвет модуля">
            <div className="flex flex-wrap gap-2.5">
              {PALETTE.map((c) => {
                const active = form.color === c
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => set('color', c)}
                    className="h-8 w-8 rounded-full transition"
                    style={{
                      background: c,
                      boxShadow: active
                        ? `0 0 0 3px var(--bg-1), 0 0 0 5px ${c}`
                        : 'none',
                      transform: active ? 'scale(1.08)' : 'scale(1)',
                    }}
                    aria-label={`Цвет ${c}`}
                  />
                )
              })}
            </div>
          </Field>

          <div className="mt-6 flex gap-2.5">
            {isEdit && target.canDelete && (
              <button
                className="btn btn-danger grid h-auto shrink-0 place-items-center px-3"
                onClick={() => {
                  if (confirm('Удалить модуль вместе со всеми его задачами?')) {
                    onDelete(target.module!.id)
                    onClose()
                  }
                }}
                aria-label="Удалить модуль"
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
