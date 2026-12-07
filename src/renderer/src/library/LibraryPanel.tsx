import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  BookOpen,
  Database,
  DatabaseZap,
  Frame,
  GripVertical,
  Lock,
  LockOpen,
  Palette,
  Pencil,
  Pilcrow,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react'
import type { Attachment, LibBlock, LibBlockPatch, LibBlockType, LibSection } from '@shared/api'
import { addFiles, errText } from '../attachments/Attachments'
import { rpc } from '../lib/api'
import { modalDepth, useConfirm } from '../ui/Modal'
import { openViewer, type ViewerFile } from '../viewers/FilePreview'
import { BLOCK_KINDS, BlockView } from './blocks'
import { CopyButtons } from '../copy/CopyDialog'
import './library.css'

/** Быстрый старт пустой библиотеки. */
const STARTERS = {
  module: ['Описание', 'ТЗ', 'Документы'],
  database: ['Заказчик', 'Доступы и ключи', 'Серверы'],
}

/** Встроенные разделы модуля (их создаёт программа; удалить и переименовать нельзя) — по значку. */
const BUILTIN: Record<string, { Icon: typeof Database; hint: string; accept: string }> = {
  'db-schema': {
    Icon: DatabaseZap,
    hint: 'Схема базы данных в любом виде: .sql, .dbml, .prisma, JSON, картинки и PDF из дизайнеров схем. Всё открывается прямо здесь.',
    accept: 'Загрузить файлы схемы',
  },
  design: {
    Icon: Palette,
    hint: 'Дизайн из Figma или любой программы: ссылки на макеты Figma, PNG/SVG/PDF, файлы .fig, .sketch, .xd, .psd.',
    accept: 'Загрузить файлы дизайна',
  },
}
const builtinOf = (s: Pick<LibSection, 'icon'>) => BUILTIN[s.icon] ?? null

const byPos = <T extends { position: number }>(a: T, b: T) => a.position - b.position

/** Последний открытый раздел — на этом компьютере (не важно, если не сохранится). */
const selKey = (nodeId: string) => `spider.lib.section:${nodeId}`
function loadSel(nodeId: string): string | null {
  try {
    return localStorage.getItem(selKey(nodeId))
  } catch {
    return null
  }
}
function storeSel(nodeId: string, id: string): void {
  try {
    localStorage.setItem(selKey(nodeId), id)
  } catch {
    /* нет доступа к хранилищу — не страшно */
  }
}

const hasContent = (b: LibBlock) => !!(b.text.trim() || b.url.trim() || b.data.trim())

/** Библиотека модуля/базы данных: слева разделы, справа блоки выбранного раздела. */
export function LibraryPanel({ nodeId, database = false }: { nodeId: string; database?: boolean }) {
  const confirm = useConfirm()
  const [sections, setSections] = useState<LibSection[] | null>(null)
  const [atts, setAtts] = useState<Map<string, Attachment>>(new Map())
  const [selId, setSelId] = useState<string | null>(() => loadSel(nodeId))
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(0)
  const nodeRef = useRef(nodeId)
  nodeRef.current = nodeId

  const load = useCallback(async () => {
    try {
      const [secs, files] = await Promise.all([
        rpc('library.load', nodeRef.current),
        rpc('attachments.list', { nodeId: nodeRef.current }),
      ])
      setSections(secs)
      setAtts(new Map(files.map((a) => [a.id, a])))
    } catch (e) {
      setError(errText(e))
    }
  }, [])

  useEffect(() => {
    setSections(null)
    setSelId(loadSel(nodeId))
    setEditing(null)
    void load()
    const off1 = window.api.on('data-changed', () => void load())
    const off2 = window.api.on('data-replaced', () => void load())
    return () => {
      off1()
      off2()
    }
  }, [nodeId, load])

  const fail = useCallback(
    (e: unknown) => {
      setError(errText(e))
      void load()
    },
    [load],
  )

  // выбранный раздел: сохранённый или первый
  const sel = sections?.find((s) => s.id === selId) ?? sections?.[0] ?? null
  const select = (id: string) => {
    setSelId(id)
    setEditing(null)
    storeSel(nodeId, id)
  }

  const patchSection = (sid: string, fn: (s: LibSection) => LibSection) =>
    setSections((ss) => (ss ? ss.map((s) => (s.id === sid ? fn(s) : s)) : ss))

  // ── Разделы ──

  const addSection = async (title: string) => {
    const t = title.trim()
    if (!t) return
    try {
      const s = await rpc('library.createSection', nodeId, t)
      setSections((ss) => [...(ss ?? []), s])
      select(s.id)
      return s
    } catch (e) {
      fail(e)
    }
  }

  const addStarters = async (titles: string[]) => {
    let first: LibSection | undefined
    for (const t of titles) {
      const s = await addSection(t)
      first ??= s
    }
    if (first) select(first.id)
  }

  const updateSection = (s: LibSection, patch: { title?: string; agentHidden?: boolean }) => {
    patchSection(s.id, (x) => ({ ...x, ...patch }))
    void rpc('library.updateSection', s.id, patch).catch(fail)
  }

  const removeSection = async (s: LibSection) => {
    const n = s.blocks.length
    const ok = await confirm({
      title: `Удалить раздел «${s.title}»?`,
      text: n
        ? `Вместе с ним удалятся ${n} ${plural(n, 'блок', 'блока', 'блоков')} (картинки и файлы раздела — тоже). Отменить нельзя.`
        : 'Раздел пустой.',
      okText: 'Удалить',
      danger: true,
    })
    if (!ok) return
    setSections((ss) => ss?.filter((x) => x.id !== s.id) ?? ss)
    try {
      await rpc('library.removeSection', s.id)
    } catch (e) {
      fail(e)
    }
  }

  const reorderSections = (ids: string[]) => {
    setSections((ss) => {
      if (!ss) return ss
      const map = new Map(ss.map((s) => [s.id, s]))
      return ids.map((id, i) => ({ ...map.get(id)!, position: i + 1 }))
    })
    void rpc('library.reorderSections', nodeId, ids).catch(fail)
  }

  // ── Блоки ──

  const insertBlock = (b: LibBlock) =>
    patchSection(b.sectionId, (s) => ({ ...s, blocks: [...s.blocks.filter((x) => x.id !== b.id), b].sort(byPos) }))

  const createBlock = async (type: LibBlockType, afterId: string | null, extra: { data?: string; text?: string } = {}) => {
    if (!sel) return null
    const b = await rpc('library.createBlock', sel.id, { type, afterId, ...extra })
    insertBlock(b)
    return b
  }

  /** Новый блок: текстовые — сразу в правку; картинка/файл — выбор файлов. */
  const addBlock = async (type: LibBlockType, afterId: string | null) => {
    try {
      if (type === 'image' || type === 'file') {
        setBusy((x) => x + 1)
        try {
          const picked = await rpc('attachments.pick', { nodeId })
          await attachBlocks(picked, afterId, type)
        } finally {
          setBusy((x) => x - 1)
        }
        return
      }
      const b = await createBlock(type, afterId)
      if (b) setEditing(b.id)
    } catch (e) {
      fail(e)
    }
  }

  /** Блоки для добавленных вложений: картинки — картинками, остальное — файлами. */
  const attachBlocks = async (list: Attachment[], afterId: string | null, prefer?: LibBlockType) => {
    if (!list.length) return
    setAtts((m) => {
      const next = new Map(m)
      for (const a of list) next.set(a.id, a)
      return next
    })
    let after = afterId
    for (const a of list) {
      const type: LibBlockType = a.kind === 'image' && prefer !== 'file' ? 'image' : 'file'
      const b = await createBlock(type, after, { data: a.id })
      if (b) after = b.id
    }
  }

  const dropFiles = async (files: File[]) => {
    if (!sel || !files.length) return
    setBusy((x) => x + 1)
    try {
      const added = await addFiles({ nodeId }, files)
      await attachBlocks(added, editing && sel.blocks.some((b) => b.id === editing) ? editing : null)
    } catch (e) {
      fail(e)
    } finally {
      setBusy((x) => x - 1)
    }
  }
  const dropRef = useRef(dropFiles)
  dropRef.current = dropFiles

  const saveBlock = (b: LibBlock, patch: LibBlockPatch) => {
    patchSection(b.sectionId, (s) => ({ ...s, blocks: s.blocks.map((x) => (x.id === b.id ? { ...x, ...patch } : x)) }))
    void rpc('library.updateBlock', b.id, patch).catch(fail)
  }

  const removeBlock = async (b: LibBlock) => {
    if (hasContent(b)) {
      const what =
        b.type === 'image' ? 'картинку' : b.type === 'file' ? 'файл' : b.type === 'secret' ? 'секрет' : 'блок'
      const ok = await confirm({
        title: `Удалить ${what}?`,
        text: b.type === 'image' || b.type === 'file' ? 'Файл тоже удалится из библиотеки.' : undefined,
        okText: 'Удалить',
        danger: true,
      })
      if (!ok) return
    }
    patchSection(b.sectionId, (s) => ({ ...s, blocks: s.blocks.filter((x) => x.id !== b.id) }))
    try {
      await rpc('library.removeBlock', b.id)
    } catch (e) {
      fail(e)
    }
  }

  const reorderBlocks = (sid: string, ids: string[]) => {
    patchSection(sid, (s) => {
      const map = new Map(s.blocks.map((b) => [b.id, b]))
      return { ...s, blocks: ids.map((id, i) => ({ ...map.get(id)!, position: i + 1 })) }
    })
    void rpc('library.reorderBlocks', sid, ids).catch(fail)
  }

  const openFile = (id: string, how: 'open' | 'reveal' | 'save') => {
    const job =
      how === 'open' ? rpc('attachments.open', id) : how === 'reveal' ? rpc('attachments.reveal', id) : rpc('attachments.saveAs', id)
    void job.catch((e) => setError(errText(e)))
  }

  // Ctrl+V: картинки и файлы из буфера — в текущий раздел (после блока, который правим)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (modalDepth() > 0) return
      const files = Array.from(e.clipboardData?.files ?? [])
      if (!files.length) return
      e.preventDefault()
      void dropRef.current(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  /** Все картинки и файлы раздела — для листания в полноэкранном просмотре. */
  const viewerFiles = useMemo<ViewerFile[]>(
    () =>
      (sel?.blocks ?? [])
        .map((b) => (b.type === 'image' || b.type === 'file' ? atts.get(b.data) : undefined))
        .filter((a): a is Attachment => !!a && !a.missing)
        .map((a) => ({ attachmentId: a.id, name: a.name, mime: a.mime, url: a.url })),
    [sel, atts],
  )
  const openImage = (id: string) => openViewer(viewerFiles, id)

  if (!sections) {
    return <div className="flex h-full items-center justify-center text-sm text-white/40">Загрузка…</div>
  }

  return (
    <div className="lib flex h-full min-h-0">
      <SectionList
        sections={sections}
        selId={sel?.id ?? null}
        database={database}
        actions={<CopyButtons kind="library" nodeId={nodeId} onChanged={() => void load()} compact />}
        onSelect={select}
        onAdd={(t) => void addSection(t)}
        onStarters={(titles) => void addStarters(titles)}
        onRemove={(s) => void removeSection(s)}
        onReorder={reorderSections}
      />

      <main className="min-w-0 flex-1 overflow-y-auto">
        {error && (
          <div className="mx-auto mt-4 max-w-[860px] px-8">
            <div className="flex items-center gap-3 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] px-3.5 py-2 text-[12.5px] text-rose-200">
              <span className="flex-1">{error}</span>
              <button className="text-rose-200/60 hover:text-rose-100" onClick={() => setError(null)}>
                Закрыть
              </button>
            </div>
          </div>
        )}
        {sel ? (
          <SectionView
            key={sel.id}
            section={sel}
            atts={atts}
            editing={editing}
            busy={busy > 0}
            setEditing={setEditing}
            onRename={(title) => updateSection(sel, { title })}
            onToggleHidden={() => updateSection(sel, { agentHidden: !sel.agentHidden })}
            onAdd={(type, afterId) => void addBlock(type, afterId)}
            onSave={saveBlock}
            onRemove={(b) => void removeBlock(b)}
            onReorder={(ids) => reorderBlocks(sel.id, ids)}
            onDropFiles={(files) => void dropFiles(files)}
            openImage={openImage}
            openFile={openFile}
          />
        ) : (
          <EmptyLibrary database={database} onCreate={(titles) => void addStarters(titles)} onAdd={(t) => void addSection(t)} />
        )}
      </main>

    </div>
  )
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

// ── Список разделов ────────────────────────────────────────

function SectionList({
  sections,
  selId,
  database,
  onSelect,
  onAdd,
  onStarters,
  onRemove,
  onReorder,
  actions,
}: {
  sections: LibSection[]
  selId: string | null
  database: boolean
  actions?: React.ReactNode
  onSelect: (id: string) => void
  onAdd: (title: string) => void
  onStarters: (titles: string[]) => void
  onRemove: (s: LibSection) => void
  onReorder: (ids: string[]) => void
}) {
  const [adding, setAdding] = useState(false)
  // у модуля пока только встроенные разделы — подсказать обычные
  const onlyBuiltin = !database && sections.length > 0 && sections.every((s) => builtinOf(s))
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const ids = sections.map((s) => s.id)

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    if (!over || active.id === over.id) return
    onReorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }

  return (
    <aside className="lib-aside flex w-[236px] shrink-0 flex-col">
      <div className="flex items-center gap-2 px-4 pb-2 pt-4">
        {database ? <Database size={14} className="text-white/40" /> : <BookOpen size={14} className="text-white/40" />}
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40">
          {database ? 'База данных' : 'Библиотека'}
        </span>
        <div className="ml-auto flex items-center">{actions}</div>
        <button className="icon-btn !h-7 !w-7" onClick={() => setAdding(true)} title="Новый раздел">
          <Plus size={15} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {sections.map((s) => (
              <SectionItem
                key={s.id}
                s={s}
                active={s.id === selId}
                onSelect={() => onSelect(s.id)}
                onRemove={() => onRemove(s)}
              />
            ))}
          </SortableContext>
        </DndContext>

        {adding ? (
          <NewSectionInput
            onDone={(t) => {
              setAdding(false)
              if (t) onAdd(t)
            }}
          />
        ) : (
          sections.length > 0 && (
            <button className="lib-sec-add" onClick={() => setAdding(true)}>
              <Plus size={14} /> Раздел
            </button>
          )
        )}

        {onlyBuiltin && !adding && (
          <div className="mt-3 px-2">
            <div className="mb-1.5 text-[11px] text-white/35">Быстрый старт:</div>
            <div className="flex flex-wrap gap-1.5">
              {STARTERS.module.map((t) => (
                <button key={t} className="lib-chip" onClick={() => onStarters([t])}>
                  <Plus size={12} /> {t}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}

function SectionItem({
  s,
  active,
  onSelect,
  onRemove,
}: {
  s: LibSection
  active: boolean
  onSelect: () => void
  onRemove: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: s.id })
  const count = s.blocks.length
  const builtin = builtinOf(s)
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`lib-sec group ${active ? 'is-active' : ''} ${isDragging ? 'is-dragging' : ''}`}
      onClick={onSelect}
      {...attributes}
      {...listeners}
    >
      {builtin && <builtin.Icon size={14} className="shrink-0 text-white/45" />}
      <span className="min-w-0 flex-1 truncate">{s.title}</span>
      {s.agentHidden && (
        <span title="Скрыт от агентов" className="text-amber-300/80">
          <Lock size={12} />
        </span>
      )}
      <span className="lib-sec-count tabular-nums">{count || ''}</span>
      {!builtin && (
        <button
          className="lib-sec-del"
          title="Удалить раздел"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
        >
          <Trash2 size={13} />
        </button>
      )}
    </div>
  )
}

function NewSectionInput({ onDone }: { onDone: (title: string) => void }) {
  const [v, setV] = useState('')
  const done = useRef(false)
  const finish = (t: string) => {
    if (done.current) return
    done.current = true
    onDone(t.trim())
  }
  return (
    <input
      autoFocus
      className="input mt-1 !h-8 !rounded-lg !px-2.5 text-[13px]"
      placeholder="Название раздела"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => finish(v)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(v)
        if (e.key === 'Escape') {
          e.stopPropagation()
          finish('')
        }
      }}
    />
  )
}

// ── Пустая библиотека ──────────────────────────────────────

function EmptyLibrary({
  database,
  onCreate,
  onAdd,
}: {
  database: boolean
  onCreate: (titles: string[]) => void
  onAdd: (title: string) => void
}) {
  const starters = database ? STARTERS.database : STARTERS.module
  const [v, setV] = useState('')
  return (
    <div className="mx-auto flex max-w-[560px] flex-col items-center px-8 pt-20 text-center">
      <div className="lib-empty-icon">{database ? <Database size={26} /> : <BookOpen size={26} />}</div>
      <h2 className="mt-5 text-[19px] font-semibold tracking-tight">
        {database ? 'База данных пока пустая' : 'Библиотека пока пустая'}
      </h2>
      <p className="mt-2 text-[13.5px] leading-relaxed text-white/50">
        {database
          ? 'Храните здесь данные заказчика, доступы к серверам и программам. Секреты агентам не показываются никогда, а сама база по умолчанию скрыта от агентов.'
          : 'Всё о модуле в одном месте: описание, ТЗ, документы, ссылки и картинки. Агенты Claude Code читают библиотеку перед работой и могут дописывать в неё находки.'}
      </p>

      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {starters.map((t) => (
          <button key={t} className="btn" onClick={() => onCreate([t])}>
            <Plus size={14} /> {t}
          </button>
        ))}
      </div>
      <button className="btn btn-primary mt-3" onClick={() => onCreate(starters)}>
        Создать все три раздела
      </button>

      <form
        className="mt-8 flex w-full max-w-[360px] gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (v.trim()) onAdd(v)
          setV('')
        }}
      >
        <input className="input !h-9 text-[13.5px]" placeholder="Или свой раздел…" value={v} onChange={(e) => setV(e.target.value)} />
        <button className="btn !h-9" type="submit" disabled={!v.trim()}>
          Создать
        </button>
      </form>
    </div>
  )
}

// ── Раздел: блоки ──────────────────────────────────────────

function SectionView({
  section,
  atts,
  editing,
  busy,
  setEditing,
  onRename,
  onToggleHidden,
  onAdd,
  onSave,
  onRemove,
  onReorder,
  onDropFiles,
  openImage,
  openFile,
}: {
  section: LibSection
  atts: Map<string, Attachment>
  editing: string | null
  busy: boolean
  setEditing: (fn: (cur: string | null) => string | null) => void
  onRename: (title: string) => void
  onToggleHidden: () => void
  onAdd: (type: LibBlockType, afterId: string | null) => void
  onSave: (b: LibBlock, patch: LibBlockPatch) => void
  onRemove: (b: LibBlock) => void
  onReorder: (ids: string[]) => void
  onDropFiles: (files: File[]) => void
  openImage: (id: string) => void
  openFile: (id: string, how: 'open' | 'reveal' | 'save') => void
}) {
  const [title, setTitle] = useState(section.title)
  const [menu, setMenu] = useState<string | null>(null) // id блока, после которого вставляем ('end' — в конец)
  const [drag, setDrag] = useState(false)
  const depth = useRef(0)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const blocks = section.blocks
  const ids = blocks.map((b) => b.id)
  const builtin = builtinOf(section)

  useEffect(() => setTitle(section.title), [section.title])

  const commitTitle = () => {
    const t = title.trim()
    if (!t) setTitle(section.title)
    else if (t !== section.title) onRename(t)
  }

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    if (!over || active.id === over.id) return
    onReorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files')
  const dnd = {
    onDragEnter: (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth.current++
      setDrag(true)
    },
    onDragOver: (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth.current = Math.max(0, depth.current - 1)
      if (!depth.current) setDrag(false)
    },
    onDrop: (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth.current = 0
      setDrag(false)
      onDropFiles(Array.from(e.dataTransfer.files))
    },
  }

  const pick = (type: LibBlockType, afterId: string | null) => {
    setMenu(null)
    onAdd(type, afterId)
  }

  return (
    <div className={`lib-section m-tab relative mx-auto min-h-full max-w-[860px] px-8 pb-32 pt-6 ${drag ? 'is-drag' : ''}`} {...dnd}>
      <div className="flex items-start gap-3">
        {builtin && (
          <span className="lib-builtin-icon" title="Встроенный раздел модуля">
            <builtin.Icon size={18} />
          </span>
        )}
        <input
          readOnly={!!builtin}
          title={builtin ? 'Встроенный раздел — название не меняется' : undefined}
          className="lib-title min-w-0 flex-1"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.stopPropagation()
              setTitle(section.title)
              setTimeout(() => (document.activeElement as HTMLElement | null)?.blur())
            }
          }}
          placeholder="Название раздела"
        />
        <button
          className={`lib-lock ${section.agentHidden ? 'is-on' : ''}`}
          onClick={onToggleHidden}
          title={
            section.agentHidden
              ? 'Раздел скрыт от агентов Claude Code — нажмите, чтобы открыть'
              : 'Агенты Claude Code видят этот раздел (кроме секретов) — нажмите, чтобы скрыть'
          }
        >
          {section.agentHidden ? <Lock size={13} /> : <LockOpen size={13} />}
          {section.agentHidden ? 'Скрыт от агентов' : 'Видят агенты'}
        </button>
      </div>
      {busy && <div className="mt-1 text-[12px] text-white/45 lib-pulse">Добавляю файлы…</div>}

      <div className="mt-4">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {blocks.map((b) => (
              <BlockRow
                key={b.id}
                block={b}
                menuOpen={menu === b.id}
                onMenu={(open) => setMenu(open ? b.id : null)}
                onPick={(type) => pick(type, b.id)}
                onRemove={() => onRemove(b)}
                onEdit={b.type === 'link' || b.type === 'secret' ? () => setEditing(() => b.id) : undefined}
              >
                <BlockView
                  block={b}
                  att={b.type === 'image' || b.type === 'file' ? atts.get(b.data) : undefined}
                  editing={editing === b.id}
                  startEdit={() => setEditing(() => b.id)}
                  stopEdit={() => setEditing((cur) => (cur === b.id ? null : cur))}
                  save={(patch) => onSave(b, patch)}
                  onEnterAfter={() => onAdd('text', b.id)}
                  openImage={openImage}
                  openFile={openFile}
                />
              </BlockRow>
            ))}
          </SortableContext>
        </DndContext>
      </div>

      {blocks.length === 0 && builtin ? (
        <div className="lib-start">
          <div className="mb-3 max-w-[560px] text-[13px] leading-relaxed text-white/45">{builtin.hint}</div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={() => pick('file', null)}>
              <Upload size={15} /> {builtin.accept}
            </button>
            {section.icon === 'design' && (
              <button className="btn" onClick={() => pick('link', null)}>
                <Frame size={15} /> Ссылка на Figma
              </button>
            )}
            <button className="btn" onClick={() => pick('text', null)}>
              <Pilcrow size={15} /> Текст
            </button>
          </div>
          <div className="mt-4 flex items-center gap-2 text-[12px] text-white/30">
            <Upload size={13} /> Файлы можно перетащить сюда или вставить из буфера — Ctrl+V
          </div>
        </div>
      ) : blocks.length === 0 ? (
        <div className="lib-start">
          <div className="mb-3 text-[13px] text-white/45">Раздел пустой. Добавьте первый блок:</div>
          <div className="flex flex-wrap gap-2">
            {BLOCK_KINDS.map(({ type, label, Icon }) => (
              <button key={type} className="btn" onClick={() => pick(type, null)}>
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
          <div className="mt-4 flex items-center gap-2 text-[12px] text-white/30">
            <Upload size={13} /> Картинки и файлы можно перетащить сюда или вставить из буфера — Ctrl+V
          </div>
        </div>
      ) : (
        <div className="relative mt-2 pl-[52px]">
          <button className="lib-add-end" onClick={() => setMenu(menu === 'end' ? null : 'end')}>
            <Plus size={15} /> Добавить блок
          </button>
          {menu === 'end' && <AddMenu onPick={(t) => pick(t, null)} onClose={() => setMenu(null)} />}
        </div>
      )}

      {drag && (
        <div className="lib-drop">
          <Upload size={22} /> Отпустите, чтобы добавить в «{section.title}»
        </div>
      )}
    </div>
  )
}

function BlockRow({
  block,
  menuOpen,
  onMenu,
  onPick,
  onRemove,
  onEdit,
  children,
}: {
  block: LibBlock
  menuOpen: boolean
  onMenu: (open: boolean) => void
  onPick: (type: LibBlockType) => void
  onRemove: () => void
  onEdit?: () => void
  children: ReactNode
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
  })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`lib-block group ${isDragging ? 'is-dragging' : ''} ${menuOpen ? 'is-menu' : ''}`}
      data-type={block.type}
    >
      <div className="lib-gutter">
        <button className="lib-gbtn" title="Добавить блок ниже" onClick={() => onMenu(!menuOpen)}>
          <Plus size={15} />
        </button>
        <button
          ref={setActivatorNodeRef}
          className="lib-gbtn cursor-grab active:cursor-grabbing"
          title="Перетащите, чтобы переставить"
          {...attributes}
          {...listeners}
        >
          <GripVertical size={15} />
        </button>
        {menuOpen && <AddMenu onPick={onPick} onClose={() => onMenu(false)} />}
      </div>

      <div className="min-w-0 flex-1">{children}</div>

      <div className="lib-side">
        {block.author === 'agent' && (
          <span className="lib-agent" title="Записано агентом Claude Code через MCP">
            🤖 агент
          </span>
        )}
        <span className="lib-side-actions">
          {onEdit && (
            <button className="lib-gbtn" title="Изменить" onClick={onEdit}>
              <Pencil size={14} />
            </button>
          )}
          <button className="lib-gbtn hover:!text-rose-300" title="Удалить блок" onClick={onRemove}>
            <Trash2 size={14} />
          </button>
        </span>
      </div>
    </div>
  )
}

function AddMenu({ onPick, onClose }: { onPick: (type: LibBlockType) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeRef.current()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
      }
    }
    // mousedown по кнопке, открывшей меню, не должен сразу закрыть его — подписываемся со следующего кадра
    const t = window.setTimeout(() => document.addEventListener('mousedown', onDown))
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])
  return (
    <div ref={ref} className="popover lib-menu" onMouseDown={(e) => e.stopPropagation()}>
      {BLOCK_KINDS.map(({ type, label, hint, Icon }) => (
        <button key={type} className="lib-menu-item" onClick={() => onPick(type)}>
          <span className="lib-menu-icon">
            <Icon size={15} />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] text-white/90">{label}</span>
            <span className="block truncate text-[11.5px] text-white/40">{hint}</span>
          </span>
        </button>
      ))}
    </div>
  )
}
