import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  ArchiveRestore,
  CalendarClock,
  Check,
  Download,
  FileArchive,
  FolderOpen,
  History,
  LoaderCircle,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react'
import type { BackupInfo } from '@shared/api'
import { rpc } from '../lib/api'
import { shortDate } from '../lib/format'
import { useConfirm } from '../ui/Modal'

// ── Форматирование ─────────────────────────────────────────

/** Текст ошибки без служебного префикса Electron («Error invoking remote method 'rpc': Error: …»). */
export function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  return raw.replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^Error:\s*/, '')
}

const dateRu = (iso: string) => `${shortDate(iso)} ${iso.slice(0, 4)}`

/** auto-2026-11-24.db → «Авто · 24 ноя 2026»; before-import-2026-11-24_14-03-00.db → «Перед загрузкой · 24 ноя 2026, 14:03». */
export function backupTitle(name: string): { kind: string; when: string } {
  const auto = /^auto-(\d{4}-\d{2}-\d{2})\.db$/.exec(name)
  if (auto) return { kind: 'Авто', when: dateRu(auto[1]) }
  const before = /^before-(import|restore|wipe)-(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-\d{2}\.db$/.exec(name)
  if (before) {
    return {
      kind: before[1] === 'import' ? 'Перед загрузкой' : before[1] === 'wipe' ? 'Перед удалением всех данных' : 'Перед восстановлением',
      when: `${dateRu(before[2])}, ${before[3]}:${before[4]}`,
    }
  }
  return { kind: name.replace(/\.db$/, ''), when: '' }
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`
}

// ── Панель ─────────────────────────────────────────────────

type Busy = null | 'export' | 'import' | string

/** Перенос данных (файл .spider — база вместе с файлами) и список резервных копий. */
export function BackupPanel() {
  const confirm = useConfirm()
  const [backups, setBackups] = useState<BackupInfo[] | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setBackups(await rpc('backup.list'))
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  /** Выполнить операцию: блокируем кнопки, показываем ошибку, обновляем список. */
  const run = async (key: Busy, fn: () => Promise<void>) => {
    setBusy(key)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
      void reload()
    }
  }

  const doExport = () =>
    run('export', async () => {
      setSaved(null)
      const path = await rpc('backup.export')
      if (path) setSaved(path)
    })

  const doImport = async () => {
    const ok = await confirm({
      title: 'Загрузить данные из файла?',
      text: 'Текущие данные будут заменены. Перед этим автоматически сохранится копия.',
      okText: 'Выбрать файл и заменить',
      danger: true,
    })
    if (!ok) return
    // При успехе программа сама перечитает все данные (событие data-replaced) и окно закроется.
    await run('import', async () => {
      await rpc('backup.import')
    })
  }

  const doRestore = async (b: BackupInfo) => {
    const t = backupTitle(b.name)
    const ok = await confirm({
      title: 'Восстановить копию?',
      text: `Данные вернутся к состоянию «${t.kind}${t.when ? ` · ${t.when}` : ''}». Текущие данные будут заменены — перед этим автоматически сохранится копия.`,
      okText: 'Восстановить',
      danger: true,
    })
    if (!ok) return
    await run(b.name, async () => {
      await rpc('backup.restore', b.name)
    })
  }

  const [wipeOpen, setWipeOpen] = useState(false)
  const [wipeWord, setWipeWord] = useState('')
  const [wiped, setWiped] = useState<string | null>(null)
  const doWipe = () =>
    run('wipe', async () => {
      const copy = await rpc('backup.wipe')
      setWiped(copy)
      setWipeOpen(false)
      setWipeWord('')
    })

  const disabled = busy !== null

  return (
    <div className="space-y-6">
      {/* ── Перенос ── */}
      <section>
        <SectionTitle>Перенос на другой компьютер (например, Mac)</SectionTitle>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary disabled:pointer-events-none disabled:opacity-40" disabled={disabled} onClick={() => void doExport()}>
            {busy === 'export' ? <LoaderCircle size={15} className="animate-spin" /> : <Download size={15} />}
            Сохранить всё в файл…
          </button>
          <button className="btn disabled:pointer-events-none disabled:opacity-40" disabled={disabled} onClick={() => void doImport()}>
            {busy === 'import' ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />}
            Загрузить из файла…
          </button>
        </div>

        {saved && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] px-3 py-2 text-[12.5px] text-emerald-200/90">
            <Check size={14} className="mt-0.5 shrink-0 text-emerald-400" />
            <span className="min-w-0">
              Сохранено: <span className="selectable break-all text-white/85">{saved}</span>
            </span>
          </div>
        )}

        <ol className="mt-3 space-y-1 text-[12.5px] leading-relaxed text-white/45">
          <li>1. Нажмите «Сохранить всё в файл…» — получится один файл .spider — база вместе со всеми файлами и видео.</li>
          <li>2. Перенесите его на Mac (флешка, AirDrop, облако, почта).</li>
          <li>3. На Mac установите Spider и нажмите «Загрузить из файла…».</li>
        </ol>
      </section>

      {/* ── Резервные копии ── */}
      <section>
        <div className="mb-1 flex items-center gap-2">
          <SectionTitle className="mb-0 flex-1">Резервные копии</SectionTitle>
          <button className="btn h-8 px-2.5 text-[12.5px]" onClick={() => void rpc('backup.openFolder')}>
            <FolderOpen size={14} /> Открыть папку
          </button>
        </div>
        <p className="mb-3 text-[12.5px] leading-relaxed text-white/40">
          Копия делается автоматически раз в день (хранятся последние 14), а также перед каждой загрузкой и
          восстановлением, и перед удалением всех данных.
        </p>

        <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.02]">
          {backups === null ? (
            <div className="flex items-center gap-2 px-4 py-4 text-sm text-white/40">
              <LoaderCircle size={14} className="animate-spin" /> Загрузка…
            </div>
          ) : backups.length === 0 ? (
            <div className="flex items-center gap-2.5 px-4 py-4 text-sm text-white/40">
              <FileArchive size={15} /> Копий пока нет
            </div>
          ) : (
            <ul className="max-h-[260px] divide-y divide-white/[0.05] overflow-y-auto">
              {backups.map((b) => {
                const t = backupTitle(b.name)
                const Icon = b.name.startsWith('auto-') ? CalendarClock : History
                return (
                  <li key={b.name} className="group flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.03]">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-white/50">
                      <Icon size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] text-white/85">
                        {t.kind}
                        {t.when && <span className="text-white/45"> · {t.when}</span>}
                      </div>
                      <div className="text-[11.5px] text-white/35">{formatSize(b.size)}</div>
                    </div>
                    <button
                      className="btn h-8 px-2.5 text-[12.5px] opacity-70 group-hover:opacity-100 disabled:pointer-events-none disabled:opacity-30"
                      disabled={disabled}
                      onClick={() => void doRestore(b)}
                    >
                      {busy === b.name ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <ArchiveRestore size={14} />
                      )}
                      Восстановить
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      {/* ── Удалить всё ── */}
      <section>
        <SectionTitle>Опасная зона</SectionTitle>
        <div className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.04] p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-300">
              <Trash2 size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-medium text-white/90">Удалить все данные</div>
              <div className="mt-0.5 text-[12.5px] leading-relaxed text-white/45">
                Все пауки, задачи, заметки, дела и напоминания, библиотеки и файлы. Останутся только центральная
                карточка (ваше фото и текст) и настройки. Перед удалением сохранится копия — её можно вернуть выше,
                в «Резервных копиях».
              </div>
            </div>
            {!wipeOpen && (
              <button
                className="btn btn-ghost-danger h-8 shrink-0 px-3 text-[12.5px]"
                disabled={disabled}
                onClick={() => {
                  setWiped(null)
                  setWipeOpen(true)
                }}
              >
                Удалить…
              </button>
            )}
          </div>
          {wipeOpen && (
            <div className="m-rise mt-3 border-t border-rose-500/15 pt-3">
              <div className="mb-2 text-[12.5px] text-white/60">
                Чтобы подтвердить, напишите <b className="text-rose-300">УДАЛИТЬ</b>
              </div>
              <div className="flex gap-2">
                <input
                  autoFocus
                  className="input !h-9 flex-1 text-[13px]"
                  value={wipeWord}
                  placeholder="УДАЛИТЬ"
                  onChange={(e) => setWipeWord(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && wipeWord.trim().toUpperCase() === 'УДАЛИТЬ' && void doWipe()}
                />
                <button
                  className="btn btn-danger !h-9 px-3 text-[13px] disabled:pointer-events-none disabled:opacity-40"
                  disabled={disabled || wipeWord.trim().toUpperCase() !== 'УДАЛИТЬ'}
                  onClick={() => void doWipe()}
                >
                  {busy === 'wipe' ? <LoaderCircle size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  Удалить всё
                </button>
                <button
                  className="btn !h-9 px-3 text-[13px]"
                  onClick={() => {
                    setWipeOpen(false)
                    setWipeWord('')
                  }}
                >
                  Отмена
                </button>
              </div>
            </div>
          )}
          {wiped && (
            <div className="m-rise mt-3 flex items-start gap-2 text-[12.5px] text-emerald-200/90">
              <Check size={14} className="mt-0.5 shrink-0 text-emerald-400" />
              <span>Все данные удалены. Копия до удаления: «{backupTitle(wiped).kind} · {backupTitle(wiped).when}».</span>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-500/[0.08] px-3 py-2.5 text-[13px] text-rose-300">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span className="selectable min-w-0">{error}</span>
        </div>
      )}
    </div>
  )
}

function SectionTitle({ children, className = 'mb-3' }: { children: ReactNode; className?: string }) {
  return <h3 className={`text-[11.5px] font-semibold uppercase tracking-[0.08em] text-white/40 ${className}`}>{children}</h3>
}
