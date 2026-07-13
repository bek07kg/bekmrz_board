import { useEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import type { Project, Status } from '../types'
import { PALETTE } from '../types'
import { IconClose, IconTrash, IconImage } from './Icons'
import { Field, Scrim } from './modalKit'
import { fileToLogo } from '../imageUtils'
import { ProjectLogo } from './ProjectLogo'

export interface ProjectTarget {
  project: Project | null
}

interface Props {
  target: ProjectTarget | null
  statuses: Status[]
  onClose: () => void
  onSave: (project: Partial<Project> & { id?: string }) => void
  onDelete: (id: string) => void
}

export function ProjectModal({
  target,
  statuses,
  onClose,
  onSave,
  onDelete,
}: Props) {
  const [form, setForm] = useState<Partial<Project>>({})
  const [logoError, setLogoError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!target) return
    setLogoError('')
    setForm(
      target.project ?? {
        title: '',
        client: '',
        color: PALETTE[0],
        logo: null,
        statusId: null,
        statusId2: null,
        startDate: null,
        endDate: null,
      },
    )
  }, [target])

  const isEdit = Boolean(target?.project)

  const set = <K extends keyof Project>(key: K, value: Project[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  const onPickLogo = async (file: File | undefined) => {
    if (!file) return
    setLogoError('')
    try {
      const dataUrl = await fileToLogo(file)
      set('logo', dataUrl)
    } catch {
      setLogoError('Не удалось загрузить изображение')
    }
  }

  const handleSave = () => {
    if (!form.title?.trim()) return
    onSave({ ...form, id: target?.project?.id })
    onClose()
  }

  return (
    <AnimatePresence>
      {target && (
        <Scrim onClose={onClose}>
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight">
              {isEdit ? 'Настройки проекта' : 'Новый проект'}
            </h2>
            <button
              className="btn btn-ghost grid h-8 w-8 place-items-center rounded-xl2 p-0"
              onClick={onClose}
              aria-label="Закрыть"
            >
              <IconClose className="h-[18px] w-[18px]" />
            </button>
          </div>

          {/* Логотип */}
          <Field label="Логотип проекта">
            <div className="flex items-center gap-3">
              <ProjectLogo
                logo={form.logo ?? null}
                title={form.title || '?'}
                color={form.color ?? PALETTE[0]}
                size={56}
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => onPickLogo(e.target.files?.[0])}
              />
              <button
                type="button"
                className="btn"
                onClick={() => fileRef.current?.click()}
              >
                <IconImage className="h-[17px] w-[17px]" />
                Загрузить
              </button>
              {form.logo && (
                <button
                  type="button"
                  className="btn btn-ghost text-[13px]"
                  onClick={() => set('logo', null)}
                >
                  Убрать
                </button>
              )}
            </div>
            {logoError && (
              <div className="mt-2 text-[12px] text-rose-300">{logoError}</div>
            )}
          </Field>

          <Field label="Название проекта">
            <input
              className="input"
              autoFocus
              placeholder="Напр. Редизайн сайта «Аврора»"
              value={form.title ?? ''}
              onChange={(e) => set('title', e.target.value)}
            />
          </Field>

          <Field label="Клиент">
            <input
              className="input"
              placeholder="Имя / компания"
              value={form.client ?? ''}
              onChange={(e) => set('client', e.target.value)}
            />
          </Field>

          {/* Основной статус проекта */}
          <Field label="Основной статус">
            <div className="flex flex-wrap gap-2">
              <StatusChip
                active={!form.statusId}
                color="#8a8aa0"
                label="Нет"
                onClick={() => {
                  set('statusId', null)
                  set('statusId2', null)
                }}
              />
              {statuses.map((st) => (
                <StatusChip
                  key={st.id}
                  active={form.statusId === st.id}
                  color={st.color}
                  label={st.title}
                  onClick={() => {
                    set('statusId', st.id)
                    // если второй совпал с новым основным — очищаем
                    if (form.statusId2 === st.id) set('statusId2', null)
                  }}
                />
              ))}
            </div>
          </Field>

          {/* Второй статус (необязательно) */}
          {form.statusId && (
            <Field label="Второй статус (необязательно)">
              <div className="flex flex-wrap gap-2">
                <StatusChip
                  active={!form.statusId2}
                  color="#8a8aa0"
                  label="Нет"
                  onClick={() => set('statusId2', null)}
                />
                {statuses
                  .filter((st) => st.id !== form.statusId)
                  .map((st) => (
                    <StatusChip
                      key={st.id}
                      active={form.statusId2 === st.id}
                      color={st.color}
                      label={st.title}
                      onClick={() => set('statusId2', st.id)}
                    />
                  ))}
              </div>
            </Field>
          )}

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

          <Field label="Цвет проекта">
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
            {isEdit && (
              <button
                className="btn btn-danger grid h-auto shrink-0 place-items-center px-3"
                onClick={() => {
                  if (confirm('Удалить проект вместе со всеми его задачами?')) {
                    onDelete(target.project!.id)
                    onClose()
                  }
                }}
                aria-label="Удалить проект"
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

function StatusChip({
  active,
  color,
  label,
  onClick,
}: {
  active: boolean
  color: string
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 rounded-xl2 px-3 py-2 text-[13px] font-semibold transition"
      style={
        active
          ? {
              background: color + '2e',
              color,
              border: `1px solid ${color}`,
              boxShadow: `0 0 0 3px ${color}22`,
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
          background: active ? color : 'transparent',
          border: `2px solid ${color}`,
        }}
      />
      {label}
    </button>
  )
}
