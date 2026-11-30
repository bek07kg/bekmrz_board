import { app, BrowserWindow, ipcMain, Menu, shell, Tray } from 'electron'
import { join } from 'node:path'
import { RPC_CHANNEL, type ApiMethods, type Method } from '../shared/api'
import { closeDatabase, openDatabase } from './db'
import { ensureCore, ensureTreeLayout, handlers } from './handlers'
import { runAutoBackup } from './features/backup'
import { showTrayHintOnce, startReminders } from './features/reminders'
import { appIconImage, registerTray, syncDesktopShortcut, trayImage } from './features/appearance'
import { reconcileFiles, registerFileProtocol, registerFileScheme } from './features/attachments'
import { startDataWatch } from './features/watch'

// Одна копия программы — одна запись в базу.
if (!app.requestSingleInstanceLock()) app.quit()

// Свой протокол для показа вложений (картинки, видео) — регистрируется до готовности программы.
registerFileScheme()

// Windows показывает уведомления только с заданным AppUserModelId (как appId в electron-builder.yml).
if (process.platform === 'win32') app.setAppUserModelId('kg.spider.app')

let mainWindow: BrowserWindow | null = null
/** Трей — только Windows/Linux. На macOS обычное поведение (программа живёт в доке). */
const useTray = process.platform !== 'darwin'
let tray: Tray | null = null
/** true — выходим по-настоящему (меню трея, app.quit); иначе закрытие окна прячет его в трей. */
let isQuitting = false

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Spider',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    icon: appIconImage(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())

  // Закрытие окна прячет его в трей — напоминания продолжают приходить.
  mainWindow.on('close', (e) => {
    if (!useTray || isQuitting) return
    e.preventDefault()
    mainWindow?.hide()
    showTrayHintOnce()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // Внешние ссылки открываем в браузере, а не внутри программы.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    // SPIDER_HASH (только dev) — стартовый экран, напр. "calendar" или "space=<id>"
    const hash = process.env.SPIDER_HASH ? `#${process.env.SPIDER_HASH}` : ''
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL + hash)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  if (!app.isPackaged) devHooks(mainWindow)
}

function registerIpc(): void {
  ipcMain.handle(RPC_CHANNEL, (_event, method: Method, ...args: unknown[]) => {
    if (!Object.hasOwn(handlers, method)) throw new Error(`Неизвестный метод: ${String(method)}`)
    const fn = handlers[method] as (...a: unknown[]) => ReturnType<ApiMethods[Method]>
    return fn(...args)
  })
}

/**
 * Только для разработки:
 *  - ошибки и логи интерфейса дублируются в терминал;
 *  - SPIDER_SNAPSHOT=путь.png — сделать снимок окна после загрузки и выйти
 *    (так агент может посмотреть на результат без браузера).
 */
function devHooks(win: BrowserWindow): void {
  win.webContents.on('console-message', (e) => {
    console.log(`[renderer:${e.level}] ${e.message}`)
  })
  const snapshot = process.env.SPIDER_SNAPSHOT
  if (snapshot) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const { writeFileSync } = await import('node:fs')
        const image = await win.webContents.capturePage()
        writeFileSync(snapshot, image.toPNG())
        console.log(`[snapshot] ${snapshot}`)
        app.quit()
      }, 1500)
    })
  }
}

/** Показать главное окно (развернуть, если свёрнуто/спрятано в трей; на macOS — пересоздать). */
function showWindow(): BrowserWindow | null {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (!app.isReady()) return null
    createWindow()
    return mainWindow
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  if (!mainWindow.isVisible()) mainWindow.show()
  mainWindow.focus()
  return mainWindow
}

function createTray(): void {
  if (!useTray || tray) return
  tray = new Tray(trayImage())
  registerTray(tray)
  tray.setToolTip('Spider')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Открыть Spider', click: () => showWindow() },
      { type: 'separator' },
      {
        label: 'Выход',
        click: () => {
          isQuitting = true
          app.quit()
        },
      },
    ]),
  )
  tray.on('double-click', () => showWindow())
  // На Windows одиночный клик по значку тоже открывает окно — так привычнее.
  if (process.platform === 'win32') tray.on('click', () => showWindow())
}

app.on('second-instance', () => {
  showWindow()
})

app.on('before-quit', () => {
  isQuitting = true
})

app.whenReady().then(() => {
  openDatabase()
  ensureCore()
  ensureTreeLayout()
  reconcileFiles()
  registerFileProtocol()
  // изменения базы со стороны (агенты через MCP) — тихо обновить экран
  startDataWatch()
  runAutoBackup()
  registerIpc()
  createWindow()
  createTray()
  syncDesktopShortcut()
  startReminders({ showWindow })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  tray?.destroy()
  tray = null
  closeDatabase()
})
