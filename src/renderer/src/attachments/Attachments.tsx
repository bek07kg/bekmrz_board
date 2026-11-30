import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { Download, ExternalLink, FolderOpen, ImageOff, Paperclip, Pencil, Play, Trash2, Upload } from 'lucide-react'
import type { Attachment, AttachmentOwner } from '@shared/api'
import { rpc } from '../lib/api'
import { useConfirm } from '../ui/Modal'
import { FileThumb, openViewer, type ViewerFile } from '../viewers/FilePreview'
import './attachments.css'

// ── Утилиты ────────────────────────────────────────────────

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  const units = ['КБ', 'МБ', 'ГБ', 'ТБ']
  let v = bytes / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)} ${units[i]}`
}

const formatDuration = (s: number) => {
  if (!Number.isFinite(s)) return ''
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = Math.floor(s % 60)
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`
}

export const errText = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

const pad = (n: number) => String(n).padStart(2, '0')
function pastedName(file: File): string {
  if (file.name && file.name !== 'image.png') return file.name
  const d = new Date()
  const ext = file.type === 'image/jpeg' ? 'jpg' : (file.type.split('/')[1] ?? 'png')
  return `Скриншот ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.${ext}`
}

/** Прикрепить File-объекты: с диска — по пути (без чтения в память), из буфера — данными. */
export async function addFiles(owner: AttachmentOwner, files: File[]): Promise<Attachment[]> {
  const out: Attachment[] = []
  const paths: string[] = []
  for (const f of files) {
    const p = window.api.pathForFile(f)
    if (p) paths.push(p)
    else out.push(await rpc('attachments.addData', owner, pastedName(f), f.type, new Uint8Array(await f.arrayBuffer())))
  }
  if (paths.length) out.unshift(...(await rpc('attachments.addPaths', owner, paths)))
  return out
}

/** Только верхняя панель файлов принимает Ctrl+V (например, карточка задачи поверх вкладки «Файлы»). */
const pasteStack: symbol[] = []

const toViewerFile = (a: Attachment): ViewerFile => ({ attachmentId: a.id, name: a.name, mime: a.mime, url: a.url })

// ── Панель ─────────────────────────────────────────────────

export function AttachmentsPanel({
  owner,
  variant = 'compact',
  onCountChange,
}: {
  owner: AttachmentOwner
  /** compact — в карточке задачи, full — отдельная вкладка «Файлы» */
  variant?: 'compact' | 'full'
  onCountChange?: (count: number) => void
}) {
  const confirm = useConfirm()
  const [items, setItems] = useState<Attachment[] | null>(null)
  const [busy, setBusy] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [drag, setDrag] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const dragDepth = useRef(0)
  const ownerKey = 'taskId' in owner ? `t:${owner.taskId}` : `n:${owner.nodeId}`
  const ownerRef = useRef(owner)
  ownerRef.current = owner
  const countRef = useRef(onCountChange)
  countRef.current = onCountChange

  const commit = useCallback((next: Attachment[]) => {
    setItems(next)
    countRef.current?.(next.length)
  }, [])

  const load = useCallback(async () => {
    try {
      const list = await rpc('attachments.list', ownerRef.current)
      setItems(list)
    } catch (e) {
      setError(errText(e))
    }
  }, [])

  useEffect(() => {
    setItems(null)
    void load()
    const off1 = window.api.on('data-changed', () => void load())
    const off2 = window.api.on('data-replaced', () => void load())
    return () => {
      off1()
      off2()
    }
  }, [ownerKey, load])

  const run = useCallback(
    async (job: () => Promise<Attachment[]>) => {
      setBusy((b) => b + 1)
      setError(null)
      try {
        const added = await job()
        if (added.length) {
          const list = await rpc('attachments.list', ownerRef.current)
          commit(list)
        }
      } catch (e) {
        setError(errText(e))
        void load()
      } finally {
        setBusy((b) => b - 1)
      }
    },
    [commit, load],
  )

  // Ctrl+V: картинка из буфера обмена или скопированные в проводнике файлы.
  useEffect(() => {
    const id = Symbol('paste')
    pasteStack.push(id)
    const onPaste = (e: ClipboardEvent) => {
      if (pasteStack[pasteStack.length - 1] !== id) return
      const files = Array.from(e.clipboardData?.files ?? [])
      if (!files.length) return
      e.preventDefault()
      void run(() => addFiles(ownerRef.current, files))
    }
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('paste', onPaste)
      pasteStack.splice(pasteStack.indexOf(id), 1)
    }
  }, [run])

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files')
  const dnd = {
    onDragEnter: (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepth.current++
      setDrag(true)
    },
    onDragOver: (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (e: DragEvent) => {
      if (!hasFiles(e)) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (!dragDepth.current) setDrag(false)
    },
    onDrop: (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepth.current = 0
      setDrag(false)
      const files = Array.from(e.dataTransfer.files)
      if (files.length) void run(() => addFiles(ownerRef.current, files))
    },
  }

  const remove = async (a: Attachment) => {
    const ok = await confirm({
      title: 'Удалить файл?',
      text: `«${a.name}» (${formatSize(a.size)}). Ещё 15 дней его можно вернуть восстановлением резервной копии.`,
      okText: 'Удалить',
      danger: true,
    })
    if (!ok) return
    try {
      await rpc('attachments.remove', a.id)
      commit((items ?? []).filter((x) => x.id !== a.id))
    } catch (e) {
      setError(errText(e))
    }
  }

  const rename = async (a: Attachment, name: string) => {
    setRenaming(null)
    if (!name.trim() || name.trim() === a.name) return
    try {
      const updated = await rpc('attachments.rename', a.id, name)
      setItems((list) => (list ?? []).map((x) => (x.id === a.id ? updated : x)))
    } catch (e) {
      setError(errText(e))
    }
  }

  const act = (fn: () => Promise<unknown>) => () => void fn().catch((e) => setError(errText(e)))

  const list = items ?? []
  const full = variant === 'full'

  // любой файл открывается во встроенном просмотрщике; ←/→ листают все файлы панели
  const openItem = (a: Attachment) =>
    openViewer(
      list.filter((x) => !x.missing).map(toViewerFile),
      a.id,
    )

  return (
    <div className={`att ${full ? 'att-full' : ''} ${drag ? 'is-drag' : ''}`} {...dnd}>
      <div className="mb-2 flex items-center gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-white/40">Файлы</span>
        {list.length > 0 && <span className="text-xs tabular-nums text-white/30">{list.length}</span>}
        {busy > 0 && <span className="att-busy">Копирую…</span>}
        <button
          className="btn ml-auto h-7 px-2.5 text-[12px]"
          onClick={() => void run(() => rpc('attachments.pick', ownerRef.current))}
        >
          <Paperclip size={13} /> Прикрепить
        </button>
      </div>

      {error && <div className="mb-2 text-[12px] text-rose-300">{error}</div>}

      {items && list.length === 0 ? (
        <button
          className="att-empty"
          onClick={() => void run(() => rpc('attachments.pick', ownerRef.current))}
        >
          <Upload size={full ? 26 : 18} className="text-white/30" />
          <span>
            Перетащите сюда файлы, фото или видео
            <br />
            <span className="text-white/30">или вставьте из буфера — Ctrl+V</span>
          </span>
        </button>
      ) : (
        <div className="att-grid">
          {list.map((a) =>
            renaming === a.id ? (
              <RenameTile key={a.id} a={a} onDone={(n) => void rename(a, n)} />
            ) : (
              <Tile
                key={a.id}
                a={a}
                onOpen={() => openItem(a)}
                onExternal={act(() => rpc('attachments.open', a.id))}
                onReveal={act(() => rpc('attachments.reveal', a.id))}
                onSave={act(() => rpc('attachments.saveAs', a.id))}
                onRename={() => setRenaming(a.id)}
                onRemove={() => void remove(a)}
              />
            ),
          )}
        </div>
      )}

      {drag && (
        <div className="att-drop">
          <Upload size={22} /> Отпустите, чтобы прикрепить
        </div>
      )}
    </div>
  )
}

// ── Плитка ─────────────────────────────────────────────────

function Tile({
  a,
  onOpen,
  onExternal,
  onReveal,
  onSave,
  onRename,
  onRemove,
}: {
  a: Attachment
  onOpen: () => void
  onExternal: () => void
  onReveal: () => void
  onSave: () => void
  onRename: () => void
  onRemove: () => void
}) {
  const [duration, setDuration] = useState<number | null>(null)
  const [broken, setBroken] = useState(false)

  let preview
  if (a.missing) {
    preview = (
      <div className="att-icon text-rose-300/70">
        <ImageOff size={22} />
        <span>нет файла</span>
      </div>
    )
  } else if (a.kind === 'image' && !broken) {
    preview = <img src={a.url} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} />
  } else if (a.kind === 'video' && !broken) {
    preview = (
      <>
        <video
          src={`${a.url}#t=0.5`}
          preload="metadata"
          muted
          playsInline
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onError={() => setBroken(true)}
        />
        <span className="att-play">
          <Play size={16} fill="currentColor" />
        </span>
        {duration !== null && <span className="att-duration">{formatDuration(duration)}</span>}
      </>
    )
  } else {
    // PDF, документы, таблицы, схемы БД, дизайн, 3D, код… — превью из просмотрщика (или значок с расширением)
    preview = <FileThumb file={toViewerFile(a)} />
  }

  return (
    <div className="att-tile group" title={a.name}>
      <button className="att-preview" onClick={a.missing ? undefined : onOpen} disabled={a.missing}>
        {preview}
      </button>
      <div className="att-caption">
        <div className="truncate text-[12px] text-white/80">{a.name}</div>
        <div className="text-[10.5px] tabular-nums text-white/35">{formatSize(a.size)}</div>
      </div>
      <div className="att-actions">
        {!a.missing && (
          <>
            <button onClick={onExternal} title="Открыть в программе по умолчанию">
              <ExternalLink size={13} />
            </button>
            <button onClick={onReveal} title="Показать в папке">
              <FolderOpen size={13} />
            </button>
            <button onClick={onSave} title="Сохранить копию…">
              <Download size={13} />
            </button>
          </>
        )}
        <button onClick={onRename} title="Переименовать">
          <Pencil size={13} />
        </button>
        <button onClick={onRemove} title="Удалить" className="hover:!text-rose-300">
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  )
}

function RenameTile({ a, onDone }: { a: Attachment; onDone: (name: string) => void }) {
  const [v, setV] = useState(a.name)
  return (
    <div className="att-tile flex items-center p-2">
      <input
        autoFocus
        className="input !h-8 !px-2 text-[12.5px]"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onFocus={(e) => {
          const dot = a.name.lastIndexOf('.')
          e.currentTarget.setSelectionRange(0, dot > 0 ? dot : a.name.length)
        }}
        onBlur={() => onDone(v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onDone(v)
          if (e.key === 'Escape') {
            e.stopPropagation()
            onDone(a.name)
          }
        }}
      />
    </div>
  )
}
