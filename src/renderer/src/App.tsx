import { useCallback, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { CalendarScreen } from './calendar/CalendarScreen'
import { MapScreen } from './map/MapScreen'
import { NavContext, type View } from './nav'
import { SearchPalette } from './search/SearchPalette'
import { SpaceScreen } from './space/SpaceScreen'
import { ConfirmProvider } from './ui/Modal'
import { ViewerHost } from './viewers/FilePreview'

/** Только в режиме разработки: стартовый экран из адреса (#calendar, #space=<id>, #space=<id>/<taskId>). */
function devStartView(): View {
  if (!import.meta.env.DEV) return { screen: 'map' }
  const h = location.hash.slice(1)
  if (h === 'calendar') return { screen: 'calendar' }
  const m = /^space=([\w-]+)(?:\/([\w-]+))?$/.exec(h)
  if (m) return { screen: 'space', nodeId: m[1], taskId: m[2] }
  return { screen: 'map' }
}

/** Сменить экран плавно: старый тает, новый проявляется (View Transitions; без поддержки — сразу). */
function smoothly(update: () => void): void {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!document.startViewTransition || reduce || document.visibilityState !== 'visible') {
    update()
    return
  }
  document.startViewTransition(() => flushSync(update))
}

export default function App() {
  const [view, setViewNow] = useState<View>(devStartView)
  const setView = useCallback((v: View) => smoothly(() => setViewNow(v)), [])
  // ключ, чтобы перечитать всё после импорта/восстановления данных
  const [dataVersion, setDataVersion] = useState(0)

  useEffect(() => {
    const offTask = window.api.on('open-task', ({ nodeId, taskId }) => setView({ screen: 'space', nodeId, taskId }))
    const offCal = window.api.on('open-calendar', ({ date }) => setView({ screen: 'calendar', date }))
    const offRoutine = window.api.on('open-routine', ({ id }) => setView({ screen: 'map', routineId: id }))
    const offData = window.api.on('data-replaced', () => {
      smoothly(() => {
        setViewNow({ screen: 'map' })
        setDataVersion((v) => v + 1)
      })
    })
    return () => {
      offTask()
      offCal()
      offRoutine()
      offData()
    }
  }, [setView])

  return (
    <NavContext.Provider value={setView}>
      <ConfirmProvider>
        <div className="app-bg" />
        <div className="relative h-full" key={dataVersion}>
          {view.screen === 'map' && (
            <MapScreen
              key={`${view.focusNodeId ?? ''}/${view.expandId ?? ''}/${view.routineId ?? ''}`}
              focusNodeId={view.focusNodeId}
              expandId={view.expandId}
              routineId={view.routineId}
            />
          )}
          {view.screen === 'space' && (
            <SpaceScreen key={view.nodeId + (view.taskId ?? '')} nodeId={view.nodeId} taskId={view.taskId} />
          )}
          {view.screen === 'calendar' && <CalendarScreen key={view.date ?? ''} date={view.date} />}
        </div>
        <SearchPalette />
        <ViewerHost />
      </ConfirmProvider>
    </NavContext.Provider>
  )
}
