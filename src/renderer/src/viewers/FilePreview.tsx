/**
 * Универсальный просмотр файлов прямо в программе.
 *  - FilePreview — карточка с превью (первая страница, начало текста, мини-схема БД, кадр 3D…); клик — на весь экран;
 *  - FileThumb — само превью, заполняет родителя (плитки вложений);
 *  - openViewer — открыть полноэкранный просмотрщик откуда угодно (показывает <ViewerHost/> из App);
 *  - FigmaEmbed — макет Figma по ссылке (официальный embed).
 */
import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  Archive,
  Box,
  Braces,
  Database,
  ExternalLink,
  File as FileIcon,
  FileAudio,
  FileCode,
  FileSpreadsheet,
  FileText,
  Film,
  Frame,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Palette,
  Play,
  Presentation,
  WifiOff,
  X,
} from 'lucide-react'
import { useModalLayer } from '../ui/Modal'
import { extOf, kindLabel, needsBytes, type ViewKind } from './formats'
import { fetchSize, formatSize, resolveKind } from './load'
import { SchemaMini } from './schema/SchemaMini'
import { setViewer, type ViewerFile } from './store'
import { getThumb, type Thumb } from './thumbs'
import { TokLine, useAsync, useInView } from './ui'
import { highlightLines } from './highlight'
import './viewers.css'

export type { ViewerFile } from './store'
export { DockedViewer, ViewerHost } from './Viewer'

/**
 * Открыть файл. На экране паука — вкладкой рядом с «Библиотека / Задачи…» (как в редакторе кода);
 * вне его — поверх всего (список нужен для листания ←/→).
 */
export function openViewer(files: ViewerFile[], startId: string): void {
  setViewer(files, startId)
}

// ── Значок вида ────────────────────────────────────────────

const KIND_ICON: Record<ViewKind, typeof FileIcon> = {
  image: ImageIcon,
  video: Film,
  audio: FileAudio,
  pdf: FileText,
  schema: Database,
  markdown: FileText,
  json: Braces,
  csv: FileSpreadsheet,
  html: FileCode,
  text: FileCode,
  docx: FileText,
  sheet: FileSpreadsheet,
  pptx: Presentation,
  psd: Palette,
  design: Palette,
  model: Box,
  zip: Archive,
  unknown: FileIcon,
}

export function KindIcon({ kind, size = 16, className }: { kind: ViewKind; size?: number; className?: string }) {
  const Icon = KIND_ICON[kind] ?? FileIcon
  return <Icon size={size} className={className} />
}

// ── Превью ─────────────────────────────────────────────────

function ThumbBody({ data }: { data: NonNullable<Thumb['data']> }) {
  switch (data.t) {
    case 'img':
      return <img className={`fv-th-img is-${data.bg}`} src={data.src} alt="" draggable={false} />
    case 'code': {
      const lines = highlightLines(data.text, data.lang).slice(0, 40)
      return (
        <pre className="fv-th-code">
          {lines.map((l, i) => (
            <div key={i}>
              <TokLine toks={l} />
              {'\n'}
            </div>
          ))}
        </pre>
      )
    }
    case 'md':
      return <div className="fv-th-md" dangerouslySetInnerHTML={{ __html: data.html }} />
    case 'table':
      return (
        <div className="fv-th-table">
          <table>
            <tbody>
              {data.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, k) => (
                    <td key={k}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'schema':
      return (
        <div className="fv-th-schema">
          <SchemaMini model={data.model} />
        </div>
      )
    case 'doc':
      return (
        <div className="fv-th-doc">
          {data.title && <b>{data.title}</b>}
          <p>{data.text}</p>
        </div>
      )
    case 'list':
      return (
        <ul className="fv-th-list">
          {data.items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )
  }
}

function IconFace({ kind, name, busy }: { kind: ViewKind | null; name: string; busy?: boolean }) {
  const ext = extOf(name)
  return (
    <div className="fv-th-icon">
      {busy ? <Loader2 size={20} className="animate-spin opacity-60" /> : <KindIcon kind={kind ?? 'unknown'} size={24} />}
      <span>{ext ? ext.toUpperCase().slice(0, 6) : 'ФАЙЛ'}</span>
    </div>
  )
}

/**
 * Превью файла, заполняет родителя. Грузится, только когда попадает на экран.
 * variant: card — картинка целиком (contain), tile — обрезка под плитку (cover).
 */
export function FileThumb({ file, variant = 'tile' }: { file: ViewerFile; variant?: 'card' | 'tile' }) {
  const [ref, seen] = useInView<HTMLDivElement>()
  const [broken, setBroken] = useState(false)
  const kindSt = useAsync(() => resolveKind(file.url, file.name, file.mime), [file.url, file.name, file.mime], seen)
  const kind = kindSt.status === 'ok' ? kindSt.data : null
  const wantsData = !!kind && needsBytes(kind) && kind !== 'unknown'
  const thumb = useAsync(() => getThumb(file.url, file.name, kind ?? 'unknown'), [file.url, file.name, kind], seen && wantsData)

  let body: ReactNode
  let meta: string | undefined
  if (!seen || !kind) body = <IconFace kind={null} name={file.name} />
  else if (broken) body = <IconFace kind={kind} name={file.name} />
  else if (kind === 'image')
    body = (
      <img
        className={`fv-th-img is-${variant === 'card' ? 'checker' : 'cover'}`}
        src={file.url}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setBroken(true)}
      />
    )
  else if (kind === 'video')
    body = (
      <>
        <video className="fv-th-video" src={`${file.url}#t=0.5`} preload="metadata" muted playsInline onError={() => setBroken(true)} />
        <span className="fv-th-play">
          <Play size={16} fill="currentColor" />
        </span>
      </>
    )
  else if (!wantsData) body = <IconFace kind={kind} name={file.name} />
  else if (thumb.status === 'loading') body = <IconFace kind={kind} name={file.name} busy />
  else if (thumb.status === 'ok' && thumb.data.data) {
    body = <ThumbBody data={thumb.data.data} />
    meta = thumb.data.meta
  } else body = <IconFace kind={kind} name={file.name} />

  return (
    <div ref={ref} className={`fv-th fv-th-${variant}`}>
      {body}
      {meta && <span className="fv-th-meta">{meta}</span>}
    </div>
  )
}

/** Карточка файла с превью; клик — просмотр на весь экран. */
export function FilePreview(props: ViewerFile & { compact?: boolean }) {
  const { attachmentId, name, mime, url, compact } = props
  const file: ViewerFile = { attachmentId, name, mime, url }
  const kindSt = useAsync(() => resolveKind(url, name, mime), [url, name, mime])
  const size = useAsync(() => fetchSize(url), [url])
  const kind = kindSt.status === 'ok' ? kindSt.data : null
  const open = () => openViewer([file], attachmentId)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      open()
    }
  }

  return (
    <div className={`fv-card ${compact ? 'is-compact' : ''}`}>
      <div className="fv-card-thumb" role="button" tabIndex={0} onClick={open} onKeyDown={onKey} title="Открыть просмотр">
        <FileThumb file={file} variant="card" />
        {kind === 'audio' && (
          <div className="fv-card-audio" onClick={(e) => e.stopPropagation()}>
            <audio src={url} controls preload="none" />
          </div>
        )}
      </div>
      <button className="fv-card-foot" onClick={open} title="Открыть просмотр">
        <span className="fv-card-icon">
          <KindIcon kind={kind ?? 'unknown'} size={15} />
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-[13.5px] text-white/90">{name}</span>
          <span className="block truncate text-[11.5px] text-white/40">
            {kind ? kindLabel(kind, name) : '…'}
            {size.status === 'ok' && size.data !== null && ` · ${formatSize(size.data)}`}
          </span>
        </span>
        <Maximize2 size={14} className="shrink-0 text-white/30" />
      </button>
    </div>
  )
}

// ── Figma ──────────────────────────────────────────────────

const embedUrl = (url: string) => `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(url)}`

/** Макет Figma по ссылке — официальный встраиваемый просмотр (нужны интернет и доступ к файлу). */
export function FigmaEmbed({ url }: { url: string }) {
  const [ref, seen] = useInView<HTMLDivElement>('200px')
  const [full, setFull] = useState(false)
  const online = typeof navigator === 'undefined' || navigator.onLine
  return (
    <div ref={ref} className="fv-figma">
      <div className="fv-figma-frame">
        {!online ? (
          <div className="fv-center text-[13px] text-white/50">
            <WifiOff size={20} className="text-white/35" />
            Нет интернета — макет Figma не загрузится
          </div>
        ) : seen ? (
          <iframe
            src={embedUrl(url)}
            title="Макет Figma"
            loading="lazy"
            allow="fullscreen; clipboard-write"
            referrerPolicy="no-referrer-when-downgrade"
          />
        ) : null}
      </div>
      <div className="fv-figma-bar">
        <Frame size={14} className="text-white/40" />
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-white/40">
          Нужны интернет и доступ к файлу в Figma (если просит войти — откройте в Figma)
        </span>
        <button className="fv-tool" onClick={() => setFull(true)} title="На весь экран">
          <Maximize2 size={14} />
        </button>
        <a className="btn h-7 px-2.5 text-[12px]" href={url} target="_blank" rel="noreferrer">
          <ExternalLink size={13} /> Открыть в Figma
        </a>
      </div>
      {full && <FigmaFull url={url} onClose={() => setFull(false)} />}
    </div>
  )
}

function FigmaFull({ url, onClose }: { url: string; onClose: () => void }) {
  useModalLayer(true, onClose)
  return createPortal(
    <div className="fv" role="dialog" aria-label="Макет Figma">
      <div className="fv-bar">
        <Frame size={16} className="text-white/50" />
        <div className="min-w-0 flex-1 truncate text-[13.5px] font-medium" title={url}>
          Макет Figma
        </div>
        <a className="btn h-8 px-2.5 text-[12.5px]" href={url} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> Открыть в Figma
        </a>
        <button className="icon-btn" onClick={onClose} title="Закрыть (Esc)">
          <X size={19} />
        </button>
      </div>
      <div className="fv-stage">
        <div className="fv-pane">
          <iframe className="fv-figma-full" src={embedUrl(url)} title="Макет Figma" allow="fullscreen; clipboard-write" />
        </div>
      </div>
    </div>,
    document.body,
  )
}
