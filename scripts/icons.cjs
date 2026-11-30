// Генерация иконок программы из логотипа Spider (src/renderer/src/assets/spider-icon.svg).
// Запуск: npm run icons
//   build/icon.png      1024 — Windows (.exe/установщик), electron-builder сам делает .ico
//   build/icon-mac.png  1024 — macOS (с полями по сетке Apple), electron-builder делает .icns
//   resources/icon.png   512 — иконка окна
const { app, BrowserWindow } = require('electron')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const ROOT = join(__dirname, '..')

// Стандартный значок — паук «Строгий · мощный» (плитка 100×100), тот же файл, что в интерфейсе.
const { readFileSync } = require('node:fs')
const ICON_SVG = readFileSync(join(ROOT, 'src/renderer/src/assets/spider-icon.svg'), 'utf8')
const INNER = ICON_SVG.slice(ICON_SVG.indexOf('>') + 1, ICON_SVG.lastIndexOf('</svg>'))

/** Плитка со знаком. margin — поля вокруг (доля от размера), для macOS. */
function tileSvg({ margin = 0 } = {}) {
  const m = 100 * margin
  const k = (100 - m * 2) / 100
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(${m} ${m}) scale(${k})">${INNER}</g></svg>`
}

/** SVG → PNG через canvas внутри страницы: точный размер в пикселях, прозрачный фон. */
async function render(win, svg, size, out) {
  const src = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
  const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = c.height = ${size}
      c.getContext('2d').drawImage(img, 0, 0, ${size}, ${size})
      resolve(c.toDataURL('image/png'))
    }
    img.onerror = reject
    img.src = ${JSON.stringify(src)}
  })`)
  writeFileSync(join(ROOT, out), Buffer.from(dataUrl.split(',')[1], 'base64'))
  console.log('✓', out, `${size}×${size}`)
}

app.whenReady().then(async () => {
  for (const d of ['build', 'resources']) mkdirSync(join(ROOT, d), { recursive: true })

  const win = new BrowserWindow({ show: false })
  await win.loadURL('about:blank')

  await render(win, tileSvg(), 1024, 'build/icon.png')
  // macOS: плитка 824/1024 по центру — стандартная сетка иконок Apple
  await render(win, tileSvg({ margin: 100 / 1024 }), 1024, 'build/icon-mac.png')
  await render(win, tileSvg(), 512, 'resources/icon.png')
  app.quit()
})
