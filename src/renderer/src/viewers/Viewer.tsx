/** Полноэкранный просмотрщик файлов: верхняя панель, вид под формат, листание ←/→, Esc — закрыть. */
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  File as FileIcon,
  FileAudio,
  FileText,
  Folder,
  FolderOpen,
  X,
} from 'lucide-react'
import { rpc } from '../lib/api'
import { modalDepth, useModalLayer } from '../ui/Modal'
import { extOf, kindLabel, plural } from './formats'
import { fetchBytes, fetchSize, formatSize, resolveKind } from './load'
import { closeViewer, useViewerState, type ViewerFile, type ViewProps } from './store'
import { ErrorNote, Loading, Pane, ToolNote, useAsync, ZoomImage } from './ui'
import { listZip, type ZipEntry } from './zipdir'
import './viewers.css'

const TextView = lazy(() => import('./views/TextView'))
const PdfView = lazy(() => import('./views/PdfView'))
const OfficeView = lazy(() => import('./views/OfficeView'))
const DesignView = lazy(() => import('./views/DesignView'))
const ModelView = lazy(() => import('./views/ModelView'))

const errText = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

/** Монтируется один раз в App — показывает просмотрщик, когда его открыли через openViewer(). */
export function ViewerHost() {
  const st = useViewerState()
  if (!st) return null
  return <Viewer key={st.seq} files={st.files} startId={st.startId} onClose={closeViewer} />
}

function Viewer({ files, startId, onClose }: { files: ViewerFile[]; startId: string; onClose: () => void }) {
  const [index, setIndex] = useState(() => Math.max(0, files.findIndex((f) => f.attachmentId === startId)))
  useModalLayer(true, onClose)
  const myDepth = useRef(0)
  useEffect(() => {
    myDepth.current = modalDepth()
  }, [])

  const file = files[index]
  const many = files.length > 1
  const go = useCallback((d: number) => setIndex((i) => (files.length ? (i + d + files.length) % files.length : 0)), [files.length])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return
      if (modalDepth() > myDepth.current) return // поверх открыта ещё модалка
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable="true"], video, audio')) return
      go(e.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go])

  if (!file) return null
  return createPortal(
    <div className="fv" role="dialog" aria-label={file.name} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <FileScreen
        key={file.attachmentId}
        file={file}
        onClose={onClose}
        closeTitle="Закрыть (Esc)"
        counter={many ? `${index + 1} из ${files.length}` : undefined}
        hasNav={many}
      />
      {many && (
        <>
          <button className="fv-nav left-3" onClick={() => go(-1)} title="Предыдущий файл (←)">
            <ChevronLeft size={26} />
          </button>
          <button className="fv-nav right-3" onClick={() => go(1)} title="Следующий файл (→)">
            <ChevronRight size={26} />
          </button>
        </>
      )}
    </div>,
    document.body,
  )
}

/** Файл, открытый вкладкой внутри экрана паука (как в редакторе кода) — без окна поверх. */
export function DockedViewer({ file, onClose }: { file: ViewerFile; onClose: () => void }) {
  return (
    <div className="fv-dock">
      <FileScreen key={file.attachmentId} file={file} onClose={onClose} closeTitle="Закрыть вкладку" />
    </div>
  )
}

/** Верхняя строка (имя, действия) и сам вид файла. */
function FileScreen({
  file,
  onClose,
  closeTitle,
  counter,
  hasNav,
}: {
  file: ViewerFile
  onClose: () => void
  closeTitle: string
  counter?: string
  hasNav?: boolean
}) {
  const [actionError, setActionError] = useState<string | null>(null)
  const kind = useAsync(() => resolveKind(file.url, file.name, file.mime), [file.url, file.name, file.mime])
  const size = useAsync(() => fetchSize(file.url), [file.url])

  const act = (fn: () => Promise<unknown>) => () => void fn().catch((e) => setActionError(errText(e)))
  const openExternal = act(() => rpc('attachments.open', file.attachmentId))
  const reveal = act(() => rpc('attachments.reveal', file.attachmentId))
  const save = act(() => rpc('attachments.saveAs', file.attachmentId))

  const k = kind.status === 'ok' ? kind.data : null
  const media = k === 'image' || k === 'video' || k === 'audio'

  return (
    <>
      <div className="fv-bar">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-medium" title={file.name}>
            {file.name}
          </div>
          <div className="truncate text-[11.5px] text-white/45">
            {k ? kindLabel(k, file.name) : '…'}
            {size.status === 'ok' && size.data !== null && ` · ${formatSize(size.data)}`}
            {counter && ` · ${counter}`}
            {actionError && <span className="ml-2 text-rose-300">{actionError}</span>}
          </div>
        </div>
        <button className="btn h-8 px-2.5 text-[12.5px]" onClick={openExternal} title="Открыть в программе по умолчанию">
          <ExternalLink size={14} /> Открыть в программе
        </button>
        <button className="icon-btn" onClick={reveal} title="Показать в папке">
          <FolderOpen size={17} />
        </button>
        <button className="icon-btn" onClick={save} title="Сохранить копию…">
          <Download size={17} />
        </button>
        <button className="icon-btn" onClick={onClose} title={closeTitle}>
          <X size={19} />
        </button>
      </div>

      <div
        className={`fv-stage ${hasNav ? 'has-nav' : ''} ${media ? 'is-media' : ''}`}
        onMouseDown={(e) => media && hasNav !== undefined && e.target === e.currentTarget && onClose()}
      >
        {kind.status === 'loading' ? (
          <Loading />
        ) : (
          <ViewBoundary onExternal={openExternal}>
            <Suspense fallback={<Loading />}>
              <FileView file={file} kind={k ?? 'unknown'} onExternal={openExternal} onReveal={reveal} onSave={save} size={size.status === 'ok' ? size.data : null} />
            </Suspense>
          </ViewBoundary>
        )}
      </div>
    </>
  )
}

interface Actions {
  onExternal: () => void
  onReveal: () => void
  onSave: () => void
  size: number | null
}

function FileView(props: ViewProps & Actions) {
  const { file, kind } = props
  const [failed, setFailed] = useState(false)
  const [asText, setAsText] = useState(false)
  if (failed) return <UnknownView {...props} reason="Этот файл не воспроизводится внутри программы." />
  if (asText) return <TextView file={file} kind="text" />
  switch (kind) {
    case 'image':
      return <ZoomImage src={file.url} alt={file.name} onError={() => setFailed(true)} />
    case 'video':
      return (
        <div className="fv-media">
          <video src={file.url} controls autoPlay playsInline onError={() => setFailed(true)} />
        </div>
      )
    case 'audio':
      return (
        <div className="fv-media">
          <div className="fv-audio">
            <FileAudio size={44} className="text-white/35" />
            <div className="max-w-full truncate text-[14px] text-white/70">{file.name}</div>
            <audio src={file.url} controls autoPlay onError={() => setFailed(true)} />
          </div>
        </div>
      )
    case 'pdf':
      return <PdfView file={file} kind={kind} />
    case 'text':
    case 'markdown':
    case 'json':
    case 'csv':
    case 'html':
    case 'schema':
      return <TextView file={file} kind={kind} />
    case 'docx':
    case 'sheet':
    case 'pptx':
      return <OfficeView file={file} kind={kind} />
    case 'psd':
    case 'design':
      return <DesignView file={file} kind={kind} />
    case 'model':
      return <ModelView file={file} kind={kind} />
    case 'zip':
      return <ArchiveView {...props} />
    default:
      return <UnknownView {...props} onAsText={props.size !== null && props.size < 30_000_000 ? () => setAsText(true) : undefined} />
  }
}

// ── Архив ──────────────────────────────────────────────────

function ArchiveView({ file, kind, ...actions }: ViewProps & Actions) {
  const st = useAsync(async () => {
    if ((actions.size ?? 0) > 400 * 1024 * 1024) throw new Error('архив слишком большой для просмотра внутри программы')
    return listZip(new Uint8Array(await fetchBytes(file.url)))
  }, [file.url])
  const tree = useMemo(() => (st.status === 'ok' ? buildTree(st.data) : []), [st])
  if (st.status === 'loading') return <Loading />
  if (st.status === 'error') return <UnknownView file={file} kind={kind} {...actions} reason={`Архив не читается: ${st.error}`} />
  const files = st.data.filter((e) => !e.dir)
  const total = files.reduce((s, e) => s + e.size, 0)
  return (
    <Pane
      tools={
        <>
          <ToolNote>
            {plural(files.length, 'файл', 'файла', 'файлов')} · распаковано {formatSize(total)}
          </ToolNote>
          <ToolNote>Чтобы открыть файлы из архива — «Открыть в программе»</ToolNote>
        </>
      }
    >
      <div className="fv-scroll">
        <div className="fv-zip selectable">
          {tree.map((row) => (
            <div key={row.path} className="fv-zip-row" style={{ paddingLeft: 14 + row.depth * 16 }}>
              {row.dir ? <Folder size={14} className="text-amber-200/60" /> : <FileIcon size={14} className="text-white/35" />}
              <span className="min-w-0 flex-1 truncate">{row.name}</span>
              {!row.dir && <span className="fv-zip-size">{formatSize(row.size)}</span>}
              {row.date && <span className="fv-zip-date">{row.date.toLocaleDateString('ru')}</span>}
            </div>
          ))}
        </div>
      </div>
    </Pane>
  )
}

interface TreeRow {
  path: string
  name: string
  depth: number
  dir: boolean
  size: number
  date: Date | null
}

function buildTree(entries: ZipEntry[]): TreeRow[] {
  interface N {
    name: string
    path: string
    dir: boolean
    size: number
    date: Date | null
    kids: Map<string, N>
  }
  const root: N = { name: '', path: '', dir: true, size: 0, date: null, kids: new Map() }
  for (const e of entries) {
    const parts = e.name.split('/').filter(Boolean)
    let cur = root
    parts.forEach((p, i) => {
      const last = i === parts.length - 1
      let next = cur.kids.get(p)
      if (!next) {
        next = { name: p, path: parts.slice(0, i + 1).join('/'), dir: !last || e.dir, size: 0, date: null, kids: new Map() }
        cur.kids.set(p, next)
      }
      if (last && !e.dir) {
        next.size = e.size
        next.date = e.date
      }
      cur = next
    })
  }
  const out: TreeRow[] = []
  const walk = (n: N, depth: number) => {
    const kids = [...n.kids.values()].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'ru'))
    for (const k of kids) {
      if (out.length >= 5000) return
      out.push({ path: k.path, name: k.name, depth, dir: k.dir, size: k.size, date: k.date })
      if (k.dir) walk(k, depth + 1)
    }
  }
  walk(root, 0)
  return out
}

// ── Неизвестный формат ─────────────────────────────────────

function UnknownView({
  file,
  kind,
  onExternal,
  onReveal,
  onSave,
  size,
  reason,
  onAsText,
}: ViewProps & Actions & { reason?: string; onAsText?: () => void }) {
  const ext = extOf(file.name)
  const Icon = kind === 'pdf' || kind === 'docx' ? FileText : FileIcon
  return (
    <div className="fv-center">
      <div className="fv-unknown">
        <div className="fv-unknown-icon">
          <Icon size={34} />
          <span>{ext ? ext.toUpperCase().slice(0, 6) : 'ФАЙЛ'}</span>
        </div>
        <div className="max-w-[460px] break-words text-center text-[15px] font-medium text-white/85">{file.name}</div>
        <div className="text-[12.5px] text-white/45">
          {kindLabel(kind, file.name)}
          {size !== null && ` · ${formatSize(size)}`}
          {file.mime && file.mime !== 'application/octet-stream' && ` · ${file.mime}`}
        </div>
        <div className="max-w-[440px] text-center text-[13px] leading-relaxed text-white/55">
          {reason ?? 'Этот формат пока нельзя показать внутри программы.'}
        </div>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <button className="btn btn-primary" onClick={onExternal}>
            <ExternalLink size={15} /> Открыть в программе по умолчанию
          </button>
          <button className="btn" onClick={onReveal}>
            <FolderOpen size={15} /> Показать в папке
          </button>
          <button className="btn" onClick={onSave}>
            <Download size={15} /> Сохранить копию…
          </button>
          {onAsText && (
            <button className="btn" onClick={onAsText}>
              <FileText size={15} /> Показать как текст
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Ошибки внутри вида ─────────────────────────────────────

class ViewBoundary extends Component<{ children: ReactNode; onExternal: () => void }, { error: string | null }> {
  state = { error: null as string | null }
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
  componentDidCatch(e: unknown, info: ErrorInfo) {
    console.error('[viewer]', e, info.componentStack)
  }
  render() {
    if (this.state.error)
      return (
        <ErrorNote text={`Не получилось показать файл: ${this.state.error}`}>
          <button className="btn btn-primary" onClick={this.props.onExternal}>
            <ExternalLink size={15} /> Открыть в программе
          </button>
        </ErrorNote>
      )
    return this.props.children
  }
}

