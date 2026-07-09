/**
 * Браузерные уведомления. Ограничение: работают только пока вкладка открыта
 * (для фоновых пушей нужен бэкенд + service worker — задел на будущее).
 */

export function notifySupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export async function ensureNotifyPermission(): Promise<boolean> {
  if (!notifySupported()) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  const res = await Notification.requestPermission()
  return res === 'granted'
}

export function showNotification(title: string, body: string) {
  if (!notifySupported() || Notification.permission !== 'granted') return
  try {
    new Notification(title, { body })
  } catch {
    /* некоторые браузеры требуют service worker — тихо игнорируем */
  }
}
