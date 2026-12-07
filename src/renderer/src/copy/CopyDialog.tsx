import { useEffect, useMemo, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Check, ChevronRight, CornerDownRight, Search, Undo2 } from 'lucide-react'
import type { BoardData, Column, CopyPlace, CopyResult, LibBlock, LibSection } from '@shared/api'
import { rpc } from '../lib/api'
import { useNavigate } from '../nav'
import { Modal } from '../ui/Modal'
import { SpaceIcon } from '../ui/SpaceIcon'
import { PRIORITIES } from '../space/taskMeta'
import './copy.css'

/**
 * Копирование задач / библиотеки между пауками.
 * mode 'import' — «Откуда» выбирают, «Куда» — этот паук (nodeId);
 * mode 'export' — «Откуда» — этот паук, «Куда» выбирают.
 * Копии независимые: их можно править как угодно, оригинал не меняется.
 */
export type CopyKind = 'tasks' | 'library'
export type CopyMode = 'import' | 'export'

const ROLE_LABEL = { section: 'Раздел', project: 'Проект', module: 'Модуль', database: 'База данных' } as const

export function CopyDialog({
  open,
  onClose,
  kind,
  mode,
  nodeId,
  onChanged,
}: {
  open: boolean
  onClose: () => void
  kind: CopyKind
  mode: CopyMode
  nodeId: string
  /** Данные этого паука изменились (импорт или его отмена) — перечитать. */
  onChanged?: () => void
}) {
  const navigate = useNavigate()
  const [places, setPlaces] = useState<CopyPlace[] | null>(null)
  const [placeId, setPlaceId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [board, setBoard] = useState<BoardData | null>(null)
  const [library, setLibrary] = useState<LibSection[] | null>(null)
  const [targetCols, setTargetCols] = useState<Column[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [openSecs, setOpenSecs] = useState<Set<string>>(new Set())
  const [opts, setOpts] = useState({ columnId: '', steps: true, resetSteps: true, dates: false, files: true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ result: CopyResult; count: number; target: CopyPlace | null } | null>(null)

  const sourceId = mode === 'import' ? placeId : nodeId
  const targetId = mode === 'import' ? nodeId : placeId

  // при открытии — заново
  useEffect(() => {
    if (!open) return
    setPlaceId(null)
    setQuery('')
    setSelected(new Set())
    setOpenSecs(new Set())
    setError(null)
    setDone(null)
    setOpts((o) => ({ ...o, columnId: '' }))
    setPlaces(null)
    void rpc('copy.places').then(setPlaces).catch((e) => setError(errText(e)))
  }, [open])

  // содержимое источника
  useEffect(() => {
    setSelected(new Set())
    setBoard(null)
    setLibrary(null)
    if (!open || !sourceId) return
    let alive = true
    const job =
      kind === 'tasks'
        ? rpc('board.load', sourceId).then((b) => alive && setBoard(b))
        : rpc('library.load', sourceId).then((l) => {
            if (!alive) return
            setLibrary(l)
            setOpenSecs(new Set())
          })
    void job.catch((e) => setError(errText(e)))
    return () => {
      alive = false
    }
  }, [open, sourceId, kind])

  // колонки места назначения (куда положить задачи)
  useEffect(() => {
    setTargetCols([])
    setOpts((o) => ({ ...o, columnId: '' }))
    if (!open || kind !== 'tasks' || !targetId) return
    void rpc('board.load', targetId).then((b) => setTargetCols(b.columns)).catch(() => {})
  }, [open, kind, targetId])

  // какие пауки подходят: для задач — у кого есть доска, для библиотеки — модули и базы данных
  const candidates = useMemo(() => {
    if (!places) return []
    return places.filter((p) => {
      if (p.id === nodeId) return false
      if (kind === 'tasks') return p.role !== 'database' && (mode === 'export' || p.tasks > 0)
      return (p.role === 'module' || p.role === 'database') && (mode === 'export' || p.sections > 0)
    })
  }, [places, nodeId, kind, mode])
  const shownPlaces = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('ru')
    if (!q) return candidates
    return candidates.filter((p) => `${p.path} ${p.title}`.toLocaleLowerCase('ru').includes(q))
  }, [candidates, query])
  const place = places?.find((p) => p.id === placeId) ?? null
  const self = places?.find((p) => p.id === nodeId) ?? null

  // ── Выбор ──
  const allIds = useMemo(
    () => (kind === 'tasks' ? (board?.tasks.map((t) => t.id) ?? []) : (library ?? []).flatMap((s) => s.blocks.map((b) => b.id))),
    [kind, board, library],
  )
  const toggle = (list: string[], on?: boolean) =>
    setSelected((cur) => {
      const next = new Set(cur)
      const turnOn = on ?? !list.every((id) => cur.has(id))
      for (const id of list) {
        if (turnOn) next.add(id)
        else next.delete(id)
      }
      return next
    })
  const allOn = allIds.length > 0 && allIds.every((id) => selected.has(id))
  const count = selected.size

  // ── Копировать ──
  const run = async () => {
    if (!targetId || !count) return
    setBusy(true)
    setError(null)
    try {
      let result: CopyResult
      let n: number
      if (kind === 'tasks') {
        const ids = (board?.tasks ?? []).filter((t) => selected.has(t.id)).map((t) => t.id)
        result = await rpc('copy.tasks', ids, targetId, {
          columnId: opts.columnId || null,
          steps: opts.steps,
          resetSteps: opts.resetSteps,
          dates: opts.dates,
          files: opts.files,
        })
        n = result.tasks.length
      } else {
        const items = (library ?? [])
          .map((s) => {
            const picked = s.blocks.filter((b) => selected.has(b.id)).map((b) => b.id)
            return { sectionId: s.id, blockIds: picked.length === s.blocks.length ? null : picked, n: picked.length }
          })
          .filter((x) => x.n > 0)
        result = await rpc(
          'copy.library',
          items.map(({ sectionId, blockIds }) => ({ sectionId, blockIds })),
          targetId,
          { files: opts.files },
        )
        n = items.reduce((s, x) => s + x.n, 0) - result.skippedFiles
      }
      setDone({ result, count: n, target: mode === 'import' ? self : place })
      if (mode === 'import') onChanged?.()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  const undo = async () => {
    if (!done) return
    setBusy(true)
    try {
      await rpc('copy.undo', done.result)
      if (mode === 'import') onChanged?.()
      setDone(null)
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  const what = kind === 'tasks' ? 'задачи' : 'разделы библиотеки'
  const title =
    mode === 'import' ? (
      <span className="flex items-center gap-2">
        <ArrowDownToLine size={17} className="text-white/50" /> Импорт: {what} из другого места
      </span>
    ) : (
      <span className="flex items-center gap-2">
        <ArrowUpFromLine size={17} className="text-white/50" /> Копировать {what} в другое место
      </span>
    )

  // ── Готово ──
  if (done) {
    const unit = kind === 'tasks' ? plural(done.count, 'задача', 'задачи', 'задач') : plural(done.count, 'блок', 'блока', 'блоков')
    return (
      <Modal open={open} onClose={onClose} title={title} width={560}>
        <div className="m-pop flex flex-col items-center px-4 py-8 text-center">
          <div className="copy-done-icon">
            <Check size={26} />
          </div>
          <div className="mt-4 text-[17px] font-semibold">
            Скопировано: {done.count} {unit}
          </div>
          <div className="mt-1 text-[13px] text-white/50">
            в «{done.target?.title ?? 'этот паук'}». Это независимые копии — меняйте их как хотите, оригинал не изменится.
          </div>
          {done.result.skippedFiles > 0 && (
            <div className="mt-2 text-[12.5px] text-amber-200/80">
              {done.result.skippedFiles} {plural(done.result.skippedFiles, 'файл', 'файла', 'файлов')} не нашлось в папке данных — не скопированы.
            </div>
          )}
          {error && <div className="mt-3 text-[12.5px] text-rose-300">{error}</div>}
          <div className="mt-6 flex gap-2">
            <button className="btn" disabled={busy} onClick={() => void undo()}>
              <Undo2 size={15} /> Отменить
            </button>
            {mode === 'export' && done.target && (
              <button
                className="btn"
                onClick={() => {
                  onClose()
                  navigate({ screen: 'space', nodeId: done.target!.id })
                }}
              >
                <CornerDownRight size={15} /> Открыть «{done.target.title}»
              </button>
            )}
            <button className="btn btn-primary" onClick={onClose}>
              Готово
            </button>
          </div>
        </div>
      </Modal>
    )
  }

  const footer = (
    <>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-white/65">
        {kind === 'tasks' && (
          <>
            <label className="flex items-center gap-1.5">
              В колонку
              <select
                className="input !h-8 !w-auto !py-0 !pl-2 !pr-7 text-[12.5px]"
                value={opts.columnId}
                onChange={(e) => setOpts({ ...opts, columnId: e.target.value })}
                disabled={!targetId}
              >
                <option value="">как в источнике</option>
                {targetCols.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <Opt on={opts.steps} set={(steps) => setOpts({ ...opts, steps })}>
              Шаги
            </Opt>
            {opts.steps && (
              <Opt on={opts.resetSteps} set={(resetSteps) => setOpts({ ...opts, resetSteps })}>
                Снять отметки шагов
              </Opt>
            )}
            <Opt on={opts.dates} set={(dates) => setOpts({ ...opts, dates })}>
              Сроки и напоминания
            </Opt>
          </>
        )}
        <Opt on={opts.files} set={(files) => setOpts({ ...opts, files })}>
          Файлы
        </Opt>
      </div>
      <button className="btn" onClick={onClose}>
        Отмена
      </button>
      <button className="btn btn-primary" disabled={!count || !targetId || busy} onClick={() => void run()}>
        {busy ? 'Копирую…' : count ? `Копировать ${count}` : 'Копировать'}
      </button>
    </>
  )

  return (
    <Modal open={open} onClose={onClose} title={title} width={980} footer={footer}>
      <div className="copy-grid">
        {/* ── Откуда / Куда ── */}
        <section className="copy-col">
          <div className="copy-head">
            <span className="copy-label">{mode === 'import' ? 'Откуда' : 'Куда'}</span>
            {mode === 'export' && self && <span className="truncate text-white/35">из «{self.title}»</span>}
          </div>
          <label className="copy-search">
            <Search size={14} className="shrink-0 text-white/35" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Найти паука…" />
          </label>
          <div className="copy-scroll m-stagger">
            {!places ? (
              <div className="copy-empty">Загрузка…</div>
            ) : shownPlaces.length === 0 ? (
              <div className="copy-empty">
                {query
                  ? 'Ничего не нашлось'
                  : mode === 'import'
                    ? kind === 'tasks'
                      ? 'В других местах пока нет задач'
                      : 'В других модулях и базах пока нет разделов с содержимым'
                    : kind === 'tasks'
                      ? 'Нет других пауков с задачами'
                      : 'Нет других модулей и баз данных'}
              </div>
            ) : (
              shownPlaces.map((p) => (
                <button
                  key={p.id}
                  className={`copy-place ${p.id === placeId ? 'is-on' : ''}`}
                  style={{ '--c': p.color } as React.CSSProperties}
                  onClick={() => setPlaceId(p.id)}
                >
                  <span className="copy-place-icon">
                    <SpaceIcon icon={p.icon} size={16} />
                  </span>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-[13px] text-white/90">{p.title}</span>
                    <span className="block truncate text-[11px] text-white/35">
                      {p.path ? `${p.path} · ` : ''}
                      {ROLE_LABEL[p.role]}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-white/35">
                    {kind === 'tasks' ? p.tasks : p.sections}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>

        {/* ── Что копировать ── */}
        <section className="copy-col">
          <div className="copy-head">
            <span className="copy-label">Что копировать</span>
            {mode === 'import' && self && <span className="truncate text-white/35">в «{self.title}»</span>}
            {allIds.length > 0 && (
              <button className="copy-all" onClick={() => toggle(allIds, !allOn)}>
                {allOn ? 'Снять все' : `Выбрать все (${allIds.length})`}
              </button>
            )}
          </div>
          <div className="copy-scroll">
            {!sourceId ? (
              <div className="copy-empty">Выберите слева, откуда взять {what}</div>
            ) : kind === 'tasks' ? (
              !board ? (
                <div className="copy-empty">Загрузка…</div>
              ) : board.tasks.length === 0 ? (
                <div className="copy-empty">Здесь пока нет задач</div>
              ) : (
                <TaskPicker board={board} selected={selected} toggle={toggle} />
              )
            ) : !library ? (
              <div className="copy-empty">Загрузка…</div>
            ) : library.every((s) => !s.blocks.length) ? (
              <div className="copy-empty">Библиотека здесь пока пустая</div>
            ) : (
              <LibraryPicker
                sections={library}
                selected={selected}
                toggle={toggle}
                openSecs={openSecs}
                setOpenSecs={setOpenSecs}
              />
            )}
          </div>
          {mode === 'export' && !placeId && count > 0 && (
            <div className="copy-hint">Теперь выберите слева, куда скопировать</div>
          )}
        </section>
      </div>
      {error && <div className="mt-3 text-[12.5px] text-rose-300">{error}</div>}
    </Modal>
  )
}

// ── Задачи ─────────────────────────────────────────────────

function TaskPicker({
  board,
  selected,
  toggle,
}: {
  board: BoardData
  selected: Set<string>
  toggle: (ids: string[], on?: boolean) => void
}) {
  return (
    <div className="space-y-3">
      {board.columns.map((c) => {
        const tasks = board.tasks.filter((t) => t.columnId === c.id).sort((a, b) => a.position - b.position)
        if (!tasks.length) return null
        const ids = tasks.map((t) => t.id)
        const n = ids.filter((id) => selected.has(id)).length
        return (
          <div key={c.id}>
            <label className="copy-group">
              <Box on={n === ids.length} part={n > 0 && n < ids.length} onChange={() => toggle(ids)} />
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c.color }} />
              <span className="flex-1 truncate">{c.title}</span>
              <span className="tabular-nums text-white/30">{n ? `${n} / ${ids.length}` : ids.length}</span>
            </label>
            {tasks.map((t) => {
              const pr = PRIORITIES.find((p) => p.value === t.priority)
              return (
                <label key={t.id} className={`copy-item ${selected.has(t.id) ? 'is-on' : ''}`}>
                  <Box on={selected.has(t.id)} onChange={() => toggle([t.id])} />
                  <span className="min-w-0 flex-1 truncate">{t.title || 'Без названия'}</span>
                  <span className="flex shrink-0 items-center gap-2 text-[11px] text-white/35">
                    {pr?.color && <span className="h-1.5 w-1.5 rounded-full" style={{ background: pr.color }} title={pr.label} />}
                    {t.steps.length > 0 && <span>{t.steps.length} {plural(t.steps.length, 'шаг', 'шага', 'шагов')}</span>}
                    {t.attachments > 0 && <span>{t.attachments} {plural(t.attachments, 'файл', 'файла', 'файлов')}</span>}
                    {t.tags.slice(0, 2).map((g) => (
                      <span key={g} className="copy-tag">
                        {g}
                      </span>
                    ))}
                  </span>
                </label>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

// ── Библиотека ─────────────────────────────────────────────

const BLOCK_LABEL: Record<LibBlock['type'], string> = {
  heading: 'Заголовок',
  text: 'Текст',
  image: 'Картинка',
  link: 'Ссылка',
  file: 'Файл',
  secret: 'Секрет',
}

function blockText(b: LibBlock): string {
  if (b.type === 'secret') return b.text || 'без названия' // значение секрета не показываем
  if (b.type === 'link') return b.text || b.url
  if (b.type === 'image' || b.type === 'file') return b.text || ''
  return b.text.replace(/\s+/g, ' ').trim()
}

function LibraryPicker({
  sections,
  selected,
  toggle,
  openSecs,
  setOpenSecs,
}: {
  sections: LibSection[]
  selected: Set<string>
  toggle: (ids: string[], on?: boolean) => void
  openSecs: Set<string>
  setOpenSecs: (fn: (s: Set<string>) => Set<string>) => void
}) {
  return (
    <div className="space-y-1">
      {sections
        .filter((s) => s.blocks.length > 0)
        .map((s) => {
          const ids = s.blocks.map((b) => b.id)
          const n = ids.filter((id) => selected.has(id)).length
          const expanded = openSecs.has(s.id)
          return (
            <div key={s.id}>
              <div className="copy-group">
                <Box on={n === ids.length} part={n > 0 && n < ids.length} onChange={() => toggle(ids)} />
                <button
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  onClick={() =>
                    setOpenSecs((cur) => {
                      const next = new Set(cur)
                      if (next.has(s.id)) next.delete(s.id)
                      else next.add(s.id)
                      return next
                    })
                  }
                  title={expanded ? 'Свернуть' : 'Выбрать отдельные блоки'}
                >
                  <ChevronRight size={14} className={`shrink-0 text-white/40 transition-transform ${expanded ? 'rotate-90' : ''}`} />
                  <span className="truncate">{s.title}</span>
                </button>
                <span className="tabular-nums text-white/30">
                  {n ? `${n} / ${ids.length}` : `${ids.length} ${plural(ids.length, 'блок', 'блока', 'блоков')}`}
                </span>
              </div>
              {expanded &&
                s.blocks.map((b) => (
                  <label key={b.id} className={`copy-item m-fade !pl-9 ${selected.has(b.id) ? 'is-on' : ''}`}>
                    <Box on={selected.has(b.id)} onChange={() => toggle([b.id])} />
                    <span className="shrink-0 text-[11px] text-white/35">{BLOCK_LABEL[b.type]}</span>
                    <span className="min-w-0 flex-1 truncate">{blockText(b)}</span>
                  </label>
                ))}
            </div>
          )
        })}
    </div>
  )
}

// ── Мелочи ─────────────────────────────────────────────────

function Box({ on, part = false, onChange }: { on: boolean; part?: boolean; onChange: () => void }) {
  return (
    <input
      type="checkbox"
      className="accent-white"
      checked={on}
      ref={(el) => {
        if (el) el.indeterminate = part
      }}
      onChange={onChange}
    />
  )
}

function Opt({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 hover:text-white">
      <input type="checkbox" className="accent-white" checked={on} onChange={(e) => set(e.target.checked)} />
      {children}
    </label>
  )
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

function errText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

/** Две кнопки «Импорт» и «Копировать в…» + окно. */
export function CopyButtons({
  kind,
  nodeId,
  onChanged,
  compact = false,
}: {
  kind: CopyKind
  nodeId: string
  onChanged?: () => void
  /** Только значки (узкая панель библиотеки) */
  compact?: boolean
}) {
  const [mode, setMode] = useState<CopyMode | null>(null)
  const [last, setLast] = useState<CopyMode>('import')
  const openMode = (m: CopyMode) => {
    setLast(m)
    setMode(m)
  }
  const what = kind === 'tasks' ? 'задачи' : 'разделы'
  return (
    <>
      <button
        className={compact ? 'icon-btn !h-7 !w-7' : 'filter-chip'}
        onClick={() => openMode('import')}
        title={`Импорт: взять ${what} из другого места`}
      >
        <ArrowDownToLine size={compact ? 15 : 13} />
        {!compact && 'Импорт'}
      </button>
      <button
        className={compact ? 'icon-btn !h-7 !w-7' : 'filter-chip'}
        onClick={() => openMode('export')}
        title={`Копировать ${what} в другое место`}
      >
        <ArrowUpFromLine size={compact ? 15 : 13} />
        {!compact && 'Копировать в…'}
      </button>
      <CopyDialog
        open={mode !== null}
        onClose={() => setMode(null)}
        kind={kind}
        mode={mode ?? last}
        nodeId={nodeId}
        onChanged={onChanged}
      />
    </>
  )
}
