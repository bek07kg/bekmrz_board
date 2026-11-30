import { useState } from 'react'
import { Database, FolderOpen, ImageUp, RotateCcw } from 'lucide-react'
import { AgentsPanel } from '../agents/AgentsPanel'
import { LogoIcon } from '../components/Logo'
import { pickAppIcon, resetAppIcon, useAppIcon } from '../lib/appIcon'
import type { SystemInfo } from '@shared/api'
import { BackupPanel, errorMessage } from '../backup/BackupPanel'
import { rpc } from '../lib/api'
import { Modal } from '../ui/Modal'

/** «Значок программы»: своя картинка (только на этом компьютере) или стандартный паук. */
function IconSection() {
  const custom = useAppIcon()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setErr(null)
    try {
      await fn()
    } catch (e) {
      setErr(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-white/40">Значок программы</h3>
      <div className="flex items-center gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
        <LogoIcon size={56} />
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] text-white/85">{custom ? 'Своя картинка' : 'Паук Spider (стандартный)'}</div>
          <div className="mt-0.5 text-[12px] leading-snug text-white/40">
            Окно, панель задач, трей и шапка. Картинка хранится только на этом компьютере.
          </div>
          {err && <div className="mt-1.5 text-[12px] text-rose-300">{err}</div>}
        </div>
        <div className="flex shrink-0 flex-col gap-1.5">
          <button className="btn h-8 px-3 text-[12.5px]" disabled={busy} onClick={() => void run(pickAppIcon)}>
            <ImageUp size={14} /> Выбрать картинку…
          </button>
          {custom && (
            <button className="btn h-8 px-3 text-[12.5px]" disabled={busy} onClick={() => void run(resetAppIcon)}>
              <RotateCcw size={14} /> Вернуть паука
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

/** Кнопка «Данные»: где лежит база, перенос на другой компьютер, резервные копии. */
export function InfoButton() {
  const [info, setInfo] = useState<SystemInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  const open = async () => {
    try {
      setError(null)
      setInfo(await rpc('system.info'))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <>
      <button className="bar-btn icon" title="Данные" onClick={() => void open()}>
        <Database size={16} />
      </button>
      <Modal
        open={!!info || !!error}
        onClose={() => {
          setInfo(null)
          setError(null)
        }}
        title="Данные"
        width={560}
      >
        {error && !info && <p className="text-sm text-rose-300">{error}</p>}
        {info && (
          <div className="space-y-6">
            <div>
              <div className="mb-4 flex items-center gap-2 text-sm text-white/85">
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_10px] shadow-emerald-400" />
                Всё хранится только на этом компьютере
                {info.isDev && (
                  <span className="ml-auto rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                    DEV-база
                  </span>
                )}
              </div>
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3.5">
                <dl className="space-y-2 text-[13px]">
                  {[
                    ['Файл базы', info.dbPath],
                    ['SQLite', info.sqliteVersion],
                    ['Версия схемы', String(info.schemaVersion)],
                    ['Создана', info.createdAt ? new Date(info.createdAt).toLocaleString('ru-RU') : '—'],
                    ['Программа', `v${info.appVersion} · ${info.platform}`],
                  ].map(([k, v]) => (
                    <div key={k} className="flex gap-4">
                      <dt className="w-28 shrink-0 text-white/40">{k}</dt>
                      <dd className="selectable min-w-0 break-all text-white/85">{v}</dd>
                    </div>
                  ))}
                </dl>
                <button
                  className="btn mt-3.5 h-8 px-2.5 text-[12.5px]"
                  onClick={() => void rpc('system.openDataFolder')}
                >
                  <FolderOpen size={14} /> Открыть папку с данными
                </button>
              </div>
            </div>

            <IconSection />

            <AgentsPanel />

            <BackupPanel />
          </div>
        )}
      </Modal>
    </>
  )
}
