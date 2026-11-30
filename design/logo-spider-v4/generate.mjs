// Spider — логотип v4: одна аккуратная эмблема (8 лап-клинков, тело-щит), три расцветки.
// Запуск: node design/logo-spider-v4/generate.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = dirname(fileURLToPath(import.meta.url))
const r1 = (n) => Math.round(n * 100) / 100
const mir = (pts) => pts.map(([x, y]) => [100 - x, y])
const P = (pts) => pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')

/** Квадратичная кривая a →(k)→ b. */
const quad = (a, k, b, n = 28) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n
    const u = 1 - t
    return [u * u * a[0] + 2 * u * t * k[0] + t * t * b[0], u * u * a[1] + 2 * u * t * k[1] + t * t * b[1]]
  })

/** Лапа-клинок: толщина w у тела, к концу — игла. */
function blade(pts, w, power) {
  const n = pts.length
  const len = [0]
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const total = len[n - 1]
  const L = [], R = []
  for (let i = 0; i < n - 1; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i + 1]
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
    const nx = -dy / l, ny = dx / l
    const hw = (w / 2) * (1 - Math.pow(len[i] / total, power))
    L.push([pts[i][0] + nx * hw, pts[i][1] + ny * hw])
    R.push([pts[i][0] - nx * hw, pts[i][1] - ny * hw])
  }
  return `M${P([...L, pts[n - 1], ...R.reverse()])}Z`
}

const VARIANTS = {
  A: {
    name: 'Эмблема',
    idea: 'Две пары лап вверх, две вниз, мягкий изгиб и острые концы. Стройное тело-щит.',
    legs: [
      [[53.6, 33.5], [64, 21], [59.5, 4]],
      [[54.6, 36.5], [76, 28.5], [83, 9]],
      [[54.6, 42.5], [77, 47], [84, 70]],
      [[53.6, 45.5], [65, 57.5], [62, 84]],
    ],
    w: 6.2,
    power: 1.45,
  },
  B: {
    name: 'Эмблема · широкая',
    idea: 'Те же лапы, но шире разведены в стороны — силуэт солиднее, как знак на груди.',
    legs: [
      [[53.6, 33.5], [67, 21], [63, 4]],
      [[54.6, 36.5], [80, 30], [91, 13]],
      [[54.6, 42.5], [81, 46], [92, 67]],
      [[53.6, 45.5], [68, 58], [66, 84]],
    ],
    w: 6.6,
    power: 1.5,
  },
  C: {
    name: 'Эмблема · острая',
    idea: 'Изгиб резче, лапы длиннее и тоньше на концах — динамичнее и строже.',
    legs: [
      [[53.6, 33.5], [66, 24], [58, 2]],
      [[54.6, 36.5], [80, 31], [82, 6]],
      [[54.6, 42.5], [81, 44], [86, 73]],
      [[53.6, 45.5], [68, 55], [61, 88]],
    ],
    w: 5.8,
    power: 1.3,
  },
}

const HEAD = 'M50 28.5C53.2 28.5 55 31.5 55 35C55 38.4 53 40.6 50 41.2C47 40.6 45 38.4 45 35C45 31.5 46.8 28.5 50 28.5Z'
const BODY = 'M50 42.4C55.4 43.2 58.4 47.6 58 53.4C57.6 60 54.6 67.6 50 80C45.4 67.6 42.4 60 42 53.4C41.6 47.6 44.6 43.2 50 42.4Z'

function glyph(v) {
  const legs = v.legs.map(([a, k, b]) => {
    const pts = quad(a, k, b)
    return blade(pts, v.w, v.power) + blade(mir(pts), v.w, v.power)
  }).join('')
  return `${legs}${HEAD}${BODY}`
}

const THEMES = {
  black: { bg: '#ececee', fill: '#0b0b0d', tile: '#ececee' },
  silver: { bg: '#000', fill: 'url(#ID-m)', tile: 'url(#ID-t)', glow: true },
  white: { bg: '#000', fill: '#ffffff', tile: 'url(#ID-t)' },
}

let uid = 0
function art(v, theme, size, { tile = true } = {}) {
  const id = `v${uid++}`
  const t = THEMES[theme]
  const fill = t.fill.replace('ID', id)
  const tileFill = t.tile.replace('ID', id)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="${id}-m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f5fa"/><stop offset=".55" stop-color="#c2c9d6"/><stop offset="1" stop-color="#a3abbb"/></linearGradient>
    <radialGradient id="${id}-t" cx="30%" cy="18%" r="95%"><stop offset="0" stop-color="#26262c"/><stop offset=".55" stop-color="#0e0e12"/><stop offset="1" stop-color="#000"/></radialGradient>
    <filter id="${id}-g" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.8" result="b"/><feColorMatrix in="b" type="matrix" values="0 0 0 0 .8  0 0 0 0 .84  0 0 0 0 .95  0 0 0 .28 0"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  ${tile ? `<rect width="100" height="100" rx="22.5" fill="${tileFill}"/>` : ''}
  <g ${tile ? 'transform="translate(11 11) scale(.78)"' : ''}>
    <path d="${glyph(v)}" fill="${fill}" ${t.glow ? `filter="url(#${id}-g)"` : ''}/>
  </g>
</svg>`
}

for (const [key, v] of Object.entries(VARIANTS)) {
  for (const theme of Object.keys(THEMES)) {
    uid = 0
    writeFileSync(join(OUT, `${key}-${theme}.svg`), art(v, theme, 512))
  }
}

const rows = Object.entries(VARIANTS)
  .map(
    ([key, v], i) => `
  <article>
    <div class="trio">
      <div style="background:#ececee">${art(v, 'black', 200, { tile: false })}</div>
      <div style="background:radial-gradient(circle at 50% 35%,#1b1b20,#030304)">${art(v, 'silver', 200, { tile: false })}</div>
      <div style="background:#000">${art(v, 'white', 200, { tile: false })}</div>
    </div>
    <div class="sizes">${art(v, 'silver', 64)}${art(v, 'white', 64)}${art(v, 'black', 64)}${art(v, 'silver', 32)}${art(v, 'silver', 16)}</div>
    <h2><span>${key}</span>${v.name}</h2><p>${v.idea}</p>
  </article>`,
  )
  .join('')

writeFileSync(
  join(OUT, 'index.html'),
  `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Spider — эмблема</title><style>
  *{box-sizing:border-box}body{margin:0;background:#000;color:#fff;font:14px/1.45 'Segoe UI Variable','Segoe UI',system-ui,sans-serif;padding:26px 34px}
  h1{font-size:22px;font-weight:600;margin:0 0 4px}.sub{color:#ffffff80;margin:0 0 18px}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
  article{background:#0b0b0d;border:1px solid #ffffff12;border-radius:22px;padding:16px}
  .trio{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  .trio div{display:flex;align-items:center;justify-content:center;border-radius:14px;padding:6px;aspect-ratio:1}
  .trio svg{width:100%;height:auto}
  .sizes{display:flex;align-items:center;justify-content:center;gap:10px;padding:12px 0 4px}
  h2{font-size:15px;margin:8px 0 4px;font-weight:600;display:flex;gap:8px;align-items:center}
  h2 span{display:inline-flex;width:22px;height:22px;border-radius:7px;background:#fff;color:#000;font-size:12px;align-items:center;justify-content:center}
  p{margin:0;color:#ffffff8c;font-size:13px}
</style></head><body><h1>Spider — эмблема</h1>
<p class="sub">Чёрная на светлом · серебро на чёрном · белая на чёрном · иконка 64 / 32 / 16 px</p>
<div class="grid">${rows}</div></body></html>`,
)
console.log('✓ эмблема v4 →', OUT)
