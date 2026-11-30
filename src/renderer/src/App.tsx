import { useEffect, useState } from 'react'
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

export default function App() {
  const [view, setView] = useState<View>(devStartView)
  // ключ, чтобы перечитать всё после импорта/восстановления данных
  const [dataVersion, setDataVersion] = useState(0)

  useEffect(() => {
    const offTask = window.api.on('open-task', ({ nodeId, taskId }) => setView({ screen: 'space', nodeId, taskId }))
    const offCal = window.api.on('open-calendar', ({ date }) => setView({ screen: 'calendar', date }))
    const offData = window.api.on('data-replaced', () => {
      setView({ screen: 'map' })
      setDataVersion((v) => v + 1)
    })
    return () => {
      offTask()
      offCal()
      offData()
    }
  }, [])

  return (
    <NavContext.Provider value={setView}>
      <ConfirmProvider>
        <div className="app-bg" />
        <div className="relative h-full" key={dataVersion}>
          {view.screen === 'map' && (
            <MapScreen
              key={`${view.focusNodeId ?? ''}/${view.expandId ?? ''}`}
              focusNodeId={view.focusNodeId}
              expandId={view.expandId}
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
