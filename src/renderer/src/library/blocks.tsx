import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react'
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  File as FileIcon,
  FolderOpen,
  Heading2,
  Image as ImageIcon,
  ImageOff,
  KeyRound,
  Link2,
  Pilcrow,
  type LucideIcon,
} from 'lucide-react'
import type { Attachment, LibBlock, LibBlockPatch, LibBlockType } from '@shared/api'
import { FigmaEmbed, FilePreview } from '../viewers/FilePreview'
import { hostOf, isWebUrl, normalizeUrl, RichText } from './RichText'

/** Типы блоков в меню «+» — по порядку. */
export const BLOCK_KINDS: { type: LibBlockType; label: string; hint: string; Icon: LucideIcon }[] = [
  { type: 'text', label: 'Текст', hint: 'Абзацы, списки «- », **жирный**', Icon: Pilcrow },
  { type: 'heading', label: 'Заголовок', hint: 'Подзаголовок внутри раздела', Icon: Heading2 },
  { type: 'image', label: 'Картинка', hint: 'Фото, скриншот, схема', Icon: ImageIcon },
  { type: 'link', label: 'Ссылка', hint: 'Адрес + подпись; Figma — с макетом', Icon: Link2 },
  { type: 'file', label: 'Файл', hint: 'Документ, архив, PDF…', Icon: FileIcon },
  { type: 'secret', label: 'Секрет', hint: 'Пароль, ключ — агентам не виден', Icon: KeyRound },
]

export interface BlockViewProps {
  block: LibBlock
  /** Вложение картинки/файла (по block.data) */
  att?: Attachment
  editing: boolean
  startEdit: () => void
  stopEdit: () => void
  save: (patch: LibBlockPatch) => void
  /** Enter в заголовке — новый текстовый блок после него */
  onEnterAfter: () => void
  openImage: (attId: string) => void
  openFile: (attId: string, how: 'open' | 'reveal' | 'save') => void
}

/** Ссылка на макет Figma — показываем макет прямо в библиотеке. */
export const isFigmaUrl = (u: string) => /^https?:\/\/([\w-]+\.)?figma\.com\//i.test(u.trim())

// ── Автосохранение ─────────────────────────────────────────

/** Копит изменения и сохраняет через delay мс тишины; flush — сразу (при выходе из правки и размонтировании). */
function useAutosave(onSave: (p: LibBlockPatch) => void, delay = 450) {
  const pending = useRef<LibBlockPatch | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const saveRef = useRef(onSave)
  saveRef.current = onSave

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    const p = pending.current
    pending.current = null
    if (p) saveRef.current(p)
  }, [])

  const push = useCallback(
    (p: LibBlockPatch) => {
      pending.current = { ...pending.current, ...p }
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, delay)
    },
    [flush, delay],
  )

  useEffect(() => flush, [flush])
  return { push, flush }
}

/** Черновик поля: пока правим — своё значение, иначе — из блока. */
function useDraft(value: string, editing: boolean) {
  const [draft, setDraft] = useState(value)
  useEffect(() => {
    if (!editing) setDraft(value)
  }, [value, editing])
  return [draft, setDraft] as const
}

/** Выход из правки, когда фокус ушёл из контейнера (а не на соседнее поле внутри). */
const blurOut = (stop: () => void) => (e: FocusEvent<HTMLElement>) => {
  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) stop()
}

/** Клик для правки — но не когда пользователь выделял текст, чтобы скопировать. */
const clickToEdit = (start: () => void) => () => {
  if (window.getSelection()?.toString()) return
  start()
}

function AutoTextarea({
  value,
  onChange,
  className,
  placeholder,
  onKeyDown,
  onBlur,
  autoFocus,
  minRows = 2,
}: {
  value: string
  onChange: (v: string) => void
  className?: string
  placeholder?: string
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  onBlur?: () => void
  autoFocus?: boolean
  minRows?: number
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [value])
  useEffect(() => {
    if (!autoFocus || !ref.current) return
    const el = ref.current
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [autoFocus])
  return (
    <textarea
      ref={ref}
      rows={minRows}
      className={className}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      spellCheck
    />
  )
}

/** Esc / Ctrl+Enter — закончить правку. */
const finishKeys = (stop: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
    e.preventDefault()
    e.stopPropagation()
    stop()
  }
}

// ── Блоки ──────────────────────────────────────────────────

export function BlockView(p: BlockViewProps) {
  switch (p.block.type) {
    case 'heading':
      return <HeadingBlock {...p} />
    case 'text':
      return <TextBlock {...p} />
    case 'link':
      return <LinkBlock {...p} />
    case 'image':
      return <ImageBlock {...p} />
    case 'file':
      return <FileBlock {...p} />
    case 'secret':
      return <SecretBlock {...p} />
    default:
      return null
  }
}

function HeadingBlock({ block, editing, startEdit, stopEdit, save, onEnterAfter }: BlockViewProps) {
  const [draft, setDraft] = useDraft(block.text, editing)
  const { push, flush } = useAutosave(save)
  const done = () => {
    flush()
    stopEdit()
  }
  if (editing) {
    return (
      <input
        autoFocus
        className="lib-h lib-edit-plain w-full"
        value={draft}
        placeholder="Заголовок"
        onChange={(e) => {
          setDraft(e.target.value)
          push({ text: e.target.value })
        }}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
            e.preventDefault()
            flush()
            onEnterAfter()
            return
          }
          finishKeys(done)(e)
        }}
      />
    )
  }
  return (
    <h3 className={`lib-h ${block.text ? '' : 'lib-placeholder'}`} onClick={clickToEdit(startEdit)}>
      {block.text || 'Заголовок'}
    </h3>
  )
}

function TextBlock({ block, editing, startEdit, stopEdit, save }: BlockViewProps) {
  const [draft, setDraft] = useDraft(block.text, editing)
  const { push, flush } = useAutosave(save)
  const done = () => {
    flush()
    stopEdit()
  }
  if (editing) {
    return (
      <AutoTextarea
        autoFocus
        className="lib-text lib-edit-area"
        value={draft}
        placeholder="Пишите… Пустая строка — новый абзац, «- » — список, **жирный**. Esc — готово."
        onChange={(v) => {
          setDraft(v)
          push({ text: v })
        }}
        onBlur={done}
        onKeyDown={finishKeys(done)}
      />
    )
  }
  return (
    <div className="lib-text cursor-text" onClick={clickToEdit(startEdit)}>
      {block.text.trim() ? (
        <RichText text={block.text} />
      ) : (
        <span className="lib-placeholder">Пустой текст — нажмите, чтобы написать</span>
      )}
    </div>
  )
}

function LinkBlock({ block, editing, startEdit, stopEdit, save }: BlockViewProps) {
  const [url, setUrl] = useDraft(block.url, editing)
  const [title, setTitle] = useDraft(block.text, editing)
  const { push, flush } = useAutosave(save)
  const done = () => {
    flush()
    // адрес без схемы → https://
    const norm = normalizeUrl(url)
    if (norm !== url.trim()) save({ url: norm })
    stopEdit()
  }
  if (editing) {
    return (
      <div className="lib-card lib-card-edit" onBlur={blurOut(done)} onKeyDown={finishKeys(done)}>
        <Link2 size={16} className="mt-2.5 shrink-0 text-sky-300/80" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <input
            autoFocus={!block.url}
            className="input !h-9 text-[13.5px]"
            value={url}
            placeholder="Адрес: https://…"
            onChange={(e) => {
              setUrl(e.target.value)
              push({ url: e.target.value.trim() })
            }}
            onKeyDown={(e) => e.key === 'Enter' && done()}
          />
          <input
            autoFocus={!!block.url}
            className="input !h-9 text-[13.5px]"
            value={title}
            placeholder="Подпись (необязательно)"
            onChange={(e) => {
              setTitle(e.target.value)
              push({ text: e.target.value })
            }}
            onKeyDown={(e) => e.key === 'Enter' && done()}
          />
        </div>
      </div>
    )
  }
  const web = isWebUrl(block.url)
  const label = block.text || (block.url ? hostOf(block.url) : '')
  const inner = (
    <>
      <span className="lib-card-icon text-sky-300/90">
        <Link2 size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[14px] ${label ? 'text-white/90' : 'lib-placeholder'}`}>
          {label || 'Пустая ссылка — нажмите ✎, чтобы указать адрес'}
        </span>
        {block.url && <span className="block truncate text-[12px] text-white/40">{block.url}</span>}
      </span>
      {web && <ExternalLink size={14} className="shrink-0 text-white/30" />}
    </>
  )
  if (web && isFigmaUrl(block.url)) {
    return (
      <div className="flex flex-col gap-2">
        <a className="lib-card lib-card-hover" href={block.url} target="_blank" rel="noreferrer" title={block.url}>
          {inner}
        </a>
        <FigmaEmbed url={block.url} />
      </div>
    )
  }
  return web ? (
    <a className="lib-card lib-card-hover" href={block.url} target="_blank" rel="noreferrer" title={block.url}>
      {inner}
    </a>
  ) : (
    <div className="lib-card cursor-text" onClick={clickToEdit(startEdit)}>
      {inner}
    </div>
  )
}

function ImageBlock({ block, att, editing, startEdit, stopEdit, save, openImage }: BlockViewProps) {
  const [caption, setCaption] = useDraft(block.text, editing)
  const { push, flush } = useAutosave(save)
  const [broken, setBroken] = useState(false)
  const done = () => {
    flush()
    stopEdit()
  }
  const ok = att && !att.missing && !broken
  return (
    <figure className="lib-figure">
      {ok ? (
        <button className="lib-img" onClick={() => openImage(att.id)} title="Открыть на весь экран">
          <img src={att.url} alt={block.text || att.name} draggable={false} onError={() => setBroken(true)} />
        </button>
      ) : (
        <div className="lib-missing">
          <ImageOff size={20} />
          <span>{att ? 'Файл картинки не найден в папке данных' : 'Картинка удалена'}</span>
        </div>
      )}
      {editing ? (
        <input
          autoFocus
          className="lib-caption lib-edit-plain w-full"
          value={caption}
          placeholder="Подпись к картинке"
          onChange={(e) => {
            setCaption(e.target.value)
            push({ text: e.target.value })
          }}
          onBlur={done}
          onKeyDown={(e) => {
            if (e.key === 'Enter') done()
            finishKeys(done)(e)
          }}
        />
      ) : (
        <figcaption className={`lib-caption ${block.text ? '' : 'lib-caption-empty'}`} onClick={startEdit}>
          {block.text || 'Добавить подпись'}
        </figcaption>
      )}
    </figure>
  )
}

function FileBlock({ block, att, openFile }: BlockViewProps) {
  if (!att) {
    return (
      <div className="lib-card">
        <span className="lib-card-icon text-rose-300/70">
          <FileIcon size={16} />
        </span>
        <span className="text-[13.5px] text-white/45">Файл удалён</span>
      </div>
    )
  }
  return (
    <div className="lib-file">
      <div className="min-w-0 flex-1">
        {att.missing ? (
          <div className="lib-missing">
            <FileIcon size={18} />
            <span>«{att.name}» — нет файла в папке данных</span>
          </div>
        ) : (
          <FilePreview compact attachmentId={att.id} name={block.text || att.name} mime={att.mime} url={att.url} />
        )}
      </div>
      {!att.missing && (
        <span className="lib-file-actions">
          <button onClick={() => openFile(att.id, 'open')} title="Открыть в программе по умолчанию">
            <ExternalLink size={14} />
          </button>
          <button onClick={() => openFile(att.id, 'reveal')} title="Показать в папке">
            <FolderOpen size={14} />
          </button>
          <button onClick={() => openFile(att.id, 'save')} title="Сохранить копию…">
            <Download size={14} />
          </button>
        </span>
      )}
    </div>
  )
}

/** Скопировать текст (с запасным способом, если Clipboard API недоступен). */
async function copyText(s: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(s)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = s
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  }
}

function SecretBlock({ block, editing, startEdit, stopEdit, save }: BlockViewProps) {
  const [name, setName] = useDraft(block.text, editing)
  const [value, setValue] = useDraft(block.data, editing)
  const { push, flush } = useAutosave(save)
  const [shown, setShown] = useState(false)
  const [copied, setCopied] = useState(false)
  const done = () => {
    flush()
    stopEdit()
  }

  // показанный секрет сам прячется через 30 секунд
  useEffect(() => {
    if (!shown) return
    const t = window.setTimeout(() => setShown(false), 30_000)
    return () => window.clearTimeout(t)
  }, [shown])
  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(t)
  }, [copied])

  if (editing) {
    return (
      <div className="lib-card lib-card-edit lib-secret" onBlur={blurOut(done)} onKeyDown={finishKeys(done)}>
        <KeyRound size={16} className="mt-2.5 shrink-0 text-amber-300/90" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <input
            autoFocus
            className="input !h-9 text-[13.5px]"
            value={name}
            placeholder="Название: «SSH прод-сервер», «Пароль от админки»…"
            onChange={(e) => {
              setName(e.target.value)
              push({ text: e.target.value })
            }}
          />
          <AutoTextarea
            className="input !py-2 font-mono text-[13px]"
            minRows={1}
            value={value}
            placeholder="Значение: пароль, ключ, токен…"
            onChange={(v) => {
              setValue(v)
              push({ data: v })
            }}
          />
          <div className="text-[11.5px] text-white/35">Секреты никогда не показываются агентам. Esc — готово.</div>
        </div>
      </div>
    )
  }

  const multiline = block.data.includes('\n')
  return (
    <div className="lib-card lib-secret">
      <span className="lib-card-icon text-amber-300/90">
        <KeyRound size={16} />
      </span>
      <div className="min-w-0 flex-1 cursor-text" onClick={clickToEdit(startEdit)}>
        <div className={`truncate text-[13.5px] ${block.text ? 'text-white/85' : 'lib-placeholder'}`}>
          {block.text || 'Секрет без названия'}
        </div>
        <div
          className={`selectable font-mono text-[13px] ${shown ? 'text-white/90' : 'text-white/45'} ${
            shown && multiline ? 'whitespace-pre-wrap break-all' : 'truncate'
          }`}
          onClick={(e) => shown && e.stopPropagation()}
        >
          {block.data ? (shown ? block.data : '•'.repeat(Math.min(16, Math.max(8, block.data.length)))) : '—'}
        </div>
      </div>
      {block.data && (
        <span className="flex shrink-0 items-center gap-1">
          <SecretBtn onClick={() => setShown((v) => !v)} icon={shown ? <EyeOff size={13} /> : <Eye size={13} />}>
            {shown ? 'Скрыть' : 'Показать'}
          </SecretBtn>
          <SecretBtn
            onClick={() => void copyText(block.data).then(() => setCopied(true))}
            icon={copied ? <Check size={13} /> : <Copy size={13} />}
          >
            {copied ? 'Скопировано' : 'Копировать'}
          </SecretBtn>
        </span>
      )}
    </div>
  )
}

function SecretBtn({ onClick, icon, children }: { onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button className="btn !h-7 !gap-1.5 !rounded-lg !px-2 !text-[12px]" onClick={onClick}>
      {icon}
      {children}
    </button>
  )
}
