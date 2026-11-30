import { useEffect, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import type { MapNode, NodePatch, NodeRole } from '@shared/api'
import { fileToDataUrl, pickImage } from '../lib/image'
import { AgentHiddenToggle } from '../ui/AgentHiddenToggle'
import { Modal } from '../ui/Modal'
import { ColorPicker, Field } from '../ui/pickers'
import { IconPicker, SpaceIcon } from '../ui/SpaceIcon'

const ROLES: { value: NodeRole; label: string; hint: string }[] = [
  { value: 'section', label: 'Раздел', hint: 'Раскрывается прямо на карте: внутри — другие пауки' },
  { value: 'project', label: 'Проект', hint: 'Раскрывается на карте: модули проекта (CRM, сайт, приложение…), можно логотип' },
  { value: 'module', label: 'Модуль', hint: 'Внутри: Библиотека, Задачи, Календарь' },
  { value: 'database', label: 'База данных', hint: 'Заказчик, доступы, ключи. Новая база сразу скрыта от агентов' },
]

const TITLES: Record<MapNode['kind'], string> = {
  core: 'Центральная карточка',
  space: 'Пространство',
  note: 'Заметка',
}

/** Редактирование любого узла карты: центр (фото + текст), пространство, заметка. */
export function NodeEditor({
  node,
  onClose,
  onSave,
}: {
  node: MapNode | null
  onClose: () => void
  onSave: (id: string, patch: NodePatch) => void
}) {
  const [draft, setDraft] = useState<NodePatch>({})
  const [dragOver, setDragOver] = useState(false)

  useEffect(() => {
    if (node)
      setDraft({
        title: node.title,
        body: node.body,
        color: node.color,
        icon: node.icon,
        image: node.image,
        agentHidden: node.agentHidden,
        role: node.role,
      })
  }, [node])

  if (!node) return null
  const set = (p: NodePatch) => setDraft((d) => ({ ...d, ...p }))

  const loadFile = async (file: File | null | undefined) => {
    if (!file || !file.type.startsWith('image/')) return
    set({ image: await fileToDataUrl(file) })
  }

  const save = () => {
    onSave(node.id, draft)
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={node.kind === 'space' ? ROLES.find((r) => r.value === (draft.role ?? node.role))?.label : TITLES[node.kind]}
      width={node.kind === 'space' ? 560 : 500}
      footer={
        <>
          <div className="flex-1 text-xs text-white/30">Ctrl + Enter — сохранить</div>
          <button className="btn" onClick={onClose}>
            Отмена
          </button>
          <button className="btn btn-primary" onClick={save}>
            Сохранить
          </button>
        </>
      }
    >
      <div
        className="space-y-5"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save()
        }}
      >
        {node.kind === 'core' && (
          <Field label="Фото">
            <div
              className={`group relative overflow-hidden rounded-2xl border border-dashed transition ${
                dragOver ? 'border-white/60 bg-white/[0.06]' : 'border-white/15'
              }`}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                void loadFile(e.dataTransfer.files[0])
              }}
            >
              {draft.image ? (
                <>
                  <img src={draft.image} alt="" className="block aspect-[4/3] w-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 flex justify-end gap-2 bg-gradient-to-t from-black/70 to-transparent p-3 opacity-0 transition group-hover:opacity-100">
                    <button className="btn btn-sm" onClick={async () => loadFile(await pickImage())}>
                      <ImagePlus size={14} /> Заменить
                    </button>
                    <button className="btn btn-sm btn-danger" onClick={() => set({ image: null })}>
                      <Trash2 size={14} /> Убрать
                    </button>
                  </div>
                </>
              ) : (
                <button
                  className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 text-white/40 transition hover:text-white/70"
                  onClick={async () => loadFile(await pickImage())}
                >
                  <ImagePlus size={32} strokeWidth={1.5} />
                  <span className="text-sm">Выбрать фото или перетащить сюда</span>
                </button>
              )}
            </div>
          </Field>
        )}

        {node.kind !== 'note' && (
          <Field label={node.kind === 'core' ? 'Заголовок' : 'Название'}>
            <input
              autoFocus={node.kind !== 'core'}
              className="input"
              value={draft.title ?? ''}
              onChange={(e) => set({ title: e.target.value })}
              placeholder={node.kind === 'core' ? 'Например, ваше имя или цель' : 'Название пространства'}
            />
          </Field>
        )}

        <Field label={node.kind === 'core' ? 'Текст' : node.kind === 'note' ? 'Текст заметки' : 'Описание'}>
          <textarea
            autoFocus={node.kind === 'note'}
            className="input min-h-[96px] resize-y leading-relaxed"
            value={draft.body ?? ''}
            onChange={(e) => set({ body: e.target.value })}
            placeholder={node.kind === 'core' ? 'Всё, что хотите видеть каждый день' : ''}
          />
        </Field>

        {node.kind === 'space' && (
          <Field label="Тип">
            <div className="seg">
              {ROLES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  title={r.hint}
                  onClick={() => set({ role: r.value })}
                  style={
                    draft.role === r.value
                      ? { color: '#fff', background: 'rgba(255,255,255,.09)', borderColor: 'rgba(255,255,255,.14)' }
                      : undefined
                  }
                >
                  {r.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11.5px] text-white/35">{ROLES.find((r) => r.value === draft.role)?.hint}</p>
          </Field>
        )}

        {node.kind === 'space' && (
          <Field label="Логотип">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/10 bg-white/[0.04] text-[26px]">
                {draft.image ? <img src={draft.image} alt="" className="h-full w-full object-cover" /> : <SpaceIcon icon={draft.icon} size={26} />}
              </div>
              <button className="btn btn-sm" onClick={async () => loadFile(await pickImage())}>
                <ImagePlus size={14} /> {draft.image ? 'Заменить' : 'Загрузить'}
              </button>
              {draft.image && (
                <button className="btn btn-sm" onClick={() => set({ image: null })}>
                  <Trash2 size={14} /> Убрать
                </button>
              )}
            </div>
            <p className="mt-1.5 text-[11.5px] text-white/35">Если логотипа нет — показывается иконка ниже.</p>
          </Field>
        )}

        {node.kind === 'space' && (
          <Field label="Иконка">
            <IconPicker value={draft.icon ?? ''} onChange={(icon) => set({ icon })} />
          </Field>
        )}

        {node.kind !== 'core' && (
          <Field label="Цвет">
            <ColorPicker value={draft.color ?? ''} onChange={(color) => set({ color })} />
          </Field>
        )}

        {node.kind !== 'core' && (
          <AgentHiddenToggle
            value={!!draft.agentHidden}
            onChange={(agentHidden) => set({ agentHidden })}
            what={node.kind === 'space' ? 'этого паука и всё, что внутри' : 'эту заметку'}
          />
        )}
      </div>
    </Modal>
  )
}
