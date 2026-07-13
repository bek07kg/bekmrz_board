import { isDevMode, projectRef } from '../supabase'

/**
 * Маленький бейдж «ТЕСТ-база» в углу — виден только при локальной разработке
 * (`npm run dev`). Напоминает, что данные пишутся в тестовый Supabase-проект,
 * а не в боевой. В прод-сборке (Vercel) не рендерится вообще.
 */
export function EnvBadge() {
  if (!isDevMode) return null
  return (
    <div className="pointer-events-none fixed bottom-2 left-2 z-[100] safe-b safe-x">
      <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 shadow-lg backdrop-blur">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
        ТЕСТ-база
        {projectRef && (
          <span className="font-mono text-[10px] opacity-70">
            {projectRef.slice(0, 8)}
          </span>
        )}
      </div>
    </div>
  )
}
