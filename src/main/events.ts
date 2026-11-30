import { BrowserWindow } from 'electron'
import { EVENT_CHANNEL, type AppEvent, type AppEvents } from '../shared/api'

/** Отправить событие во все окна интерфейса. */
export function emit<E extends AppEvent>(event: E, payload: AppEvents[E]): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(EVENT_CHANNEL, event, payload)
}
