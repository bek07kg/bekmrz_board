/**
 * «Свой значок»: пользователь выбирает любую картинку — она становится значком окна,
 * панели задач, трея и ярлыка на рабочем столе. Края скругляются автоматически.
 *
 * Хранение (только на этом компьютере, в код/репозиторий не попадает):
 *  - <папка данных>/app-icon.png — основной файл, общий для dev и установленной версии,
 *    переживает замену/импорт базы;
 *  - app_meta.custom_icon — копия в базе, чтобы значок переезжал вместе с экспортом (.spider).
 * Без своей картинки — стандартный паук (resources/icon.png).
 */
import { app, BrowserWindow, dialog, nativeImage, shell, type NativeImage, type Tray } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ApiMethods, WebStyle } from '../../shared/api'
import { dataDir } from '../db'
import { db } from '../repo'
import defaultIcon from '../../../resources/icon.png?asset'

const KEY = 'custom_icon'
const SIZE = 512
/** Радиус скругления — как у иконок приложений (22.5% стороны). */
const RADIUS = 0.225

let trayRef: Tray | null = null

const iconFile = () => join(dataDir(), 'app-icon.png')
const icoFile = () => join(dataDir(), 'app-icon.ico')

function metaIcon(): string | null {
  const r = db().prepare('SELECT value FROM app_meta WHERE key = ?').get(KEY) as { value: string } | undefined
  return r?.value ?? null
}

function saveMeta(url: string | null): void {
  if (url === null) db().prepare('DELETE FROM app_meta WHERE key = ?').run(KEY)
  else
    db()
      .prepare(`INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(KEY, url)
}

/** Скруглить углы: всё за пределами скруглённого квадрата становится прозрачным (со сглаживанием). */
function roundCorners(img: NativeImage): NativeImage {
  const { width: w, height: h } = img.getSize()
  const px = img.toBitmap()
  const r = Math.min(w, h) * RADIUS
  for (let y = 0; y < h; y++) {
    const cy = y + 0.5
    const dy = cy < r ? r - cy : cy > h - r ? cy - (h - r) : 0
    if (!dy) continue
    for (let x = 0; x < w; x++) {
      const cx = x + 0.5
      const dx = cx < r ? r - cx : cx > w - r ? cx - (w - r) : 0
      if (!dx) continue
      const cover = Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5))
      if (cover >= 1) continue
      const i = (y * w + x) * 4
      // Пиксели в Chromium — с предумноженной альфой, поэтому масштабируем все 4 канала.
      px[i] = Math.round(px[i] * cover)
      px[i + 1] = Math.round(px[i + 1] * cover)
      px[i + 2] = Math.round(px[i + 2] * cover)
      px[i + 3] = Math.round(px[i + 3] * cover)
    }
  }
  return nativeImage.createFromBitmap(px, { width: w, height: h })
}

/** Обрезать по центру до квадрата и привести к SIZE×SIZE. */
function toSquare(img: NativeImage): NativeImage {
  const { width, height } = img.getSize()
  const s = Math.min(width, height)
  const square =
    width === height ? img : img.crop({ x: Math.floor((width - s) / 2), y: Math.floor((height - s) / 2), width: s, height: s })
  return square.resize({ width: SIZE, height: SIZE, quality: 'best' })
}

/** Свой значок (уже скруглённый) или null. Файл главнее; если файла нет — восстановить его из базы. */
function customIcon(): NativeImage | null {
  let img: NativeImage | null = null
  if (existsSync(iconFile())) img = nativeImage.createFromBuffer(readFileSync(iconFile()))
  if (!img || img.isEmpty()) {
    const url = metaIcon()
    if (!url) return null
    img = nativeImage.createFromDataURL(url)
    if (img.isEmpty()) return null
    img = roundCorners(toSquare(img))
    writeFileSync(iconFile(), img.toPNG())
  }
  return img
}

/** Текущий значок программы: свой или стандартный. */
export function appIconImage(): NativeImage {
  return customIcon() ?? nativeImage.createFromPath(defaultIcon)
}

/** Картинка для трея: 16 px + 32 px для экранов с масштабом 200%. */
export function trayImage(base: NativeImage = appIconImage()): NativeImage {
  const image = base.resize({ width: 16, height: 16, quality: 'best' })
  image.addRepresentation({ scaleFactor: 2, buffer: base.resize({ width: 32, height: 32, quality: 'best' }).toPNG() })
  return image
}

export function registerTray(tray: Tray | null): void {
  trayRef = tray
}

/** ICO из PNG-кадров (Windows Vista+ понимает PNG внутри ICO). */
function toIco(img: NativeImage): Buffer {
  const sizes = [256, 64, 48, 32, 16]
  const frames = sizes.map((s) => img.resize({ width: s, height: s, quality: 'best' }).toPNG())
  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  sizes.forEach((s, i) => {
    const e = 6 + i * 16
    header.writeUInt8(s >= 256 ? 0 : s, e)
    header.writeUInt8(s >= 256 ? 0 : s, e + 1)
    header.writeUInt16LE(1, e + 4) // planes
    header.writeUInt16LE(32, e + 6) // bpp
    header.writeUInt32LE(frames[i].length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += frames[i].length
  })
  return Buffer.concat([header, ...frames])
}

/**
 * Ярлык «Spider» на рабочем столе (только Windows и только установленная программа):
 * ставим ему свой значок или возвращаем значок программы. Чужие ярлыки не трогаем.
 */
export function syncDesktopShortcut(create = false): void {
  if (process.platform !== 'win32' || !app.isPackaged) return
  try {
    const lnk = join(app.getPath('desktop'), 'Spider.lnk')
    const exists = existsSync(lnk)
    if (exists && shell.readShortcutLink(lnk).target.toLowerCase() !== process.execPath.toLowerCase()) return
    if (!exists && !create) return
    const custom = customIcon()
    let icon = process.execPath
    if (custom) {
      writeFileSync(icoFile(), toIco(custom))
      icon = icoFile()
    }
    shell.writeShortcutLink(lnk, exists ? 'update' : 'create', {
      target: process.execPath,
      icon,
      iconIndex: 0,
      appUserModelId: 'kg.spider.app',
      description: 'Spider',
    })
  } catch (err) {
    console.warn('[appearance] ярлык на рабочем столе:', err)
  }
}

function applyEverywhere(createShortcut = false): void {
  const img = appIconImage()
  for (const w of BrowserWindow.getAllWindows()) w.setIcon(img)
  trayRef?.setImage(trayImage(img))
  syncDesktopShortcut(createShortcut)
}

const WEB_KEY = 'web_style'
const clamp = (v: unknown, lo: number, hi: number, d = 1) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d

type AppearanceMethods = Extract<keyof ApiMethods, `appearance.${string}`>

export const appearanceHandlers: Pick<ApiMethods, AppearanceMethods> = {
  'appearance.getWeb': () => {
    const r = db().prepare('SELECT value FROM app_meta WHERE key = ?').get(WEB_KEY) as { value: string } | undefined
    if (!r) return null
    try {
      const s = JSON.parse(r.value) as Partial<WebStyle>
      return {
        brightness: clamp(s.brightness, 0, 3),
        thickness: clamp(s.thickness, 0.5, 3),
        dew: clamp(s.dew, 0, 3),
        glow: clamp(s.glow, 0, 3),
      }
    } catch {
      return null
    }
  },

  'appearance.setWeb': (style) => {
    if (!style) {
      db().prepare('DELETE FROM app_meta WHERE key = ?').run(WEB_KEY)
      return
    }
    const s: WebStyle = {
      brightness: clamp(style.brightness, 0, 3),
      thickness: clamp(style.thickness, 0.5, 3),
      dew: clamp(style.dew, 0, 3),
      glow: clamp(style.glow, 0, 3),
    }
    db()
      .prepare(`INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(WEB_KEY, JSON.stringify(s))
  },


  'appearance.getIcon': () => customIcon()?.toDataURL() ?? null,

  'appearance.pickIcon': () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const files = dialog.showOpenDialogSync(win, {
      title: 'Выберите картинку для значка',
      properties: ['openFile'],
      filters: [{ name: 'Картинки', extensions: ['png', 'jpg', 'jpeg', 'webp', 'ico', 'bmp', 'gif'] }],
    })
    if (!files?.[0]) return null
    const src = nativeImage.createFromPath(files[0])
    if (src.isEmpty()) throw new Error('Не удалось открыть картинку. Попробуйте PNG или JPG.')
    const img = roundCorners(toSquare(src))
    writeFileSync(iconFile(), img.toPNG())
    const url = img.toDataURL()
    saveMeta(url)
    applyEverywhere(true)
    return url
  },

  'appearance.resetIcon': () => {
    saveMeta(null)
    rmSync(iconFile(), { force: true })
    rmSync(icoFile(), { force: true })
    applyEverywhere()
  },
}
