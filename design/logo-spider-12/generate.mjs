// Spider — логотип «12 лап»: изогнутые лапы-клинки (толстые у тела, острые на концах),
// вытянутое тело-капля. Оригинальный знак: 12 лап вместо 8.
// Запуск: node design/logo-spider-12/generate.mjs → SVG + index.html в этой папке.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = dirname(fileURLToPath(import.meta.url))
const r1 = (n) => Math.round(n * 100) / 100
const mir = (pts) => pts.map(([x, y]) => [100 - x, y])
const P = (pts) => pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')

/** Кубическая кривая Безье → точки. */
const cubic = (a, b, c, d, n = 24) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n
    const u = 1 - t
    return [
      u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
      u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
    ]
  })

/** Лапа-клинок: толщина w у тела, плавно сужается в иглу (power — профиль сужения). */
function blade(pts, w, power = 1.25) {
  const n = pts.length
  const len = [0]
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const total = len[n - 1]
  const nrm = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
    return [-dy / l, dx / l]
  }
  const L = [], R = []
  for (let i = 0; i < n - 1; i++) {
    const hw = (w / 2) * (1 - Math.pow(len[i] / total, power))
    let [nx, ny] = nrm(pts[i], pts[i + 1])
    if (i > 0) {
      const [px, py] = nrm(pts[i - 1], pts[i])
      const ax = px + nx, ay = py + ny, al = Math.hypot(ax, ay) || 1
      nx = ax / al
      ny = ay / al
    }
    L.push([pts[i][0] + nx * hw, pts[i][1] + ny * hw])
    R.push([pts[i][0] - nx * hw, pts[i][1] - ny * hw])
  }
  return `M${P([...L, pts[n - 1], ...R.reverse()])}Z`
}

/** Набор правых лап [[base, c1, c2, tip], w] → path для обеих сторон. */
const legsPath = (set, power) =>
  set
    .map(([[a, b, c, d], w]) => {
      const pts = cubic(a, b, c, d)
      return blade(pts, w, power) + blade(mir(pts), w, power)
    })
    .join('')

// Тело: маленькая голова-клин + длинное брюшко-капля с острым хвостом.
const HEAD = 'M50 25.5C53 26.5 55 29.5 54.6 32.6C54.2 35.2 52.4 36.8 50 37.4C47.6 36.8 45.8 35.2 45.4 32.6C45 29.5 47 26.5 50 25.5Z'
const BODY = 'M50 38.2C56 40.6 58.2 47 57 55C55.8 63 52.8 72 50 88C47.2 72 44.2 63 43 55C41.8 47 44 40.6 50 38.2Z'

// ── Наборы лап (правая сторона; левая — зеркально) ──────────
// Классика: 3 пары вверх, 3 пары вниз; колено уходит в сторону, кончик загибается внутрь.
const CLASSIC = [
  [[[53.5, 30], [62, 24], [66, 12], [60, 2]], 4.6],
  [[[54.5, 31.5], [72, 27], [80, 14], [75, 3]], 5.2],
  [[[55, 34], [81, 33], [93, 22], [91, 8]], 5.4],
  [[[56, 41], [81, 42], [95, 54], [94, 70]], 5.4],
  [[[55.5, 45], [75, 52], [86, 68], [82, 86]], 5.2],
  [[[54.5, 49], [66, 60], [70, 78], [63, 97]], 4.6],
]

// Размах: лапы шире и длиннее, сильнее изгиб — «в прыжке».
const SWEEP = [
  [[[53.5, 30], [64, 22], [70, 9], [62, 0.5]], 4.8],
  [[[54.5, 31.5], [76, 26], [86, 12], [79, 1.5]], 5.4],
  [[[55, 34], [86, 34], [99, 20], [96, 5]], 5.6],
  [[[56, 41], [86, 42], [99, 56], [97, 74]], 5.6],
  [[[55.5, 45], [79, 53], [91, 70], [85, 90]], 5.4],
  [[[54.5, 49], [68, 61], [73, 80], [64, 99]], 4.8],
]

// Корона: 4 пары вверх, 2 вниз — «гребень» над головой.
const CROWN = [
  [[[53, 29], [58, 21], [60, 11], [55, 1.5]], 4.2],
  [[[54, 30.5], [66, 24], [72, 11], [67, 1.5]], 4.8],
  [[[54.8, 32.5], [75, 29], [85, 16], [80, 4]], 5.2],
  [[[55.5, 35.5], [83, 36], [96, 24], [95, 10]], 5.4],
  [[[56, 44], [80, 48], [93, 63], [89, 82]], 5.4],
  [[[54.5, 49], [66, 60], [70, 79], [62, 97]], 4.8],
]

// Строгий: прямые лапы с одним резким коленом (без «щупалец»), ровный ритм.
// Точки задаём как [база, колено, кончик] → cubic с контрольными точками на отрезках = ломаная.
const angular = ([a, k, t]) => [a, [(a[0] + k[0]) / 2, (a[1] + k[1]) / 2], k, t]
const lineLeg = (a, k, t) => {
  const seg = (p, q, n) => Array.from({ length: n }, (_, i) => [p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n])
  return [...seg(a, k, 8), ...seg(k, t, 12), t]
}
const STRICT = [
  [[53.5, 30], [60, 19], [57, 3]],
  [[54.5, 31.5], [70, 21], [71, 4]],
  [[55, 34], [80, 27], [87, 11]],
  [[56, 42], [80, 47], [88, 66]],
  [[55.5, 45.5], [71, 57], [75, 81]],
  [[54.5, 49], [61, 63], [59, 95]],
]
const strictPath = (w, power) =>
  STRICT.map(([a, k, t]) => {
    const pts = lineLeg(a, k, t)
    return blade(pts, w, power) + blade(mir(pts), w, power)
  }).join('')
void angular

const LOGOS = [
  { id: '05-strict', name: 'Строгий', idea: 'Прямые лапы с одним резким коленом, без изгибов-щупалец. Ровный ритм, компактная эмблема.', path: () => strictPath(5, 1.8) },
  { id: '06-strict-bold', name: 'Строгий · мощный', idea: 'То же, лапы толще — плотная эмблема «на груди», читается даже на 16 px.', path: () => strictPath(6.8, 2.2) },
  { id: '01-twelve', name: 'Двенадцать', idea: '6 пар лап-клинков: три вверх, три вниз, кончики загнуты внутрь. Тело — капля с острым хвостом.', set: CLASSIC, power: 1.25 },
  { id: '02-sweep', name: 'Размах', idea: 'Лапы шире и длиннее, сильнее изогнуты — силуэт в прыжке, хищный.', set: SWEEP, power: 1.2 },
  { id: '03-crown', name: 'Корона', idea: 'Четыре пары лап вверх, две вниз — над головой «гребень», как корона.', set: CROWN, power: 1.25 },
  { id: '04-heavy', name: 'Тяжёлый', idea: 'Как «Двенадцать», но лапы толще — плотная эмблема, хорошо видна на 16 px.', set: CLASSIC.map(([p, w]) => [p, w * 1.4]), power: 1.5 },
]

const THEMES = {
  silver: { tile: true, fill: 'url(#ID-m)', glow: true },
  black: { tile: false, fill: '#0a0a0a', glow: false },
}

let uid = 0
function art(logo, { size, theme = 'silver', tile = true }) {
  const id = `s${uid++}`
  const t = THEMES[theme]
  const fill = t.fill.replace('ID', id)
  const legs = logo.path ? logo.path() : legsPath(logo.set, logo.power)
  const glyph = `
    <g fill="${fill}" ${t.glow ? `filter="url(#${id}-glow)"` : ''}>
      <path d="${legs}"/><path d="${HEAD}"/><path d="${BODY}"/>
    </g>
    ${t.glow ? `<path d="M50 40V84" stroke="#fff" stroke-opacity=".35" stroke-width=".9"/>` : ''}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="${id}-m" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#eef1f7"/><stop offset=".5" stop-color="#c3cad8"/><stop offset="1" stop-color="#9ea7b8"/>
    </linearGradient>
    <filter id="${id}-glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="2" result="b"/>
      <feColorMatrix in="b" type="matrix" values="0 0 0 0 .78  0 0 0 0 .82  0 0 0 0 .95  0 0 0 .3 0"/>
      <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <radialGradient id="${id}-t" cx="30%" cy="18%" r="95%"><stop offset="0" stop-color="#26262c"/><stop offset=".55" stop-color="#0e0e12"/><stop offset="1" stop-color="#000"/></radialGradient>
  </defs>
  ${tile && t.tile ? `<rect width="100" height="100" rx="22.5" fill="url(#${id}-t)"/><rect x=".75" y=".75" width="98.5" height="98.5" rx="22" fill="none" stroke="#fff" stroke-opacity=".08"/><g transform="translate(9 9) scale(.82)">${glyph}</g>` : glyph}
</svg>`
}

for (const l of LOGOS) {
  uid = 0
  writeFileSync(join(OUT, `${l.id}.svg`), art(l, { size: 512 }))
  writeFileSync(join(OUT, `${l.id}-black.svg`), art(l, { size: 512, theme: 'black' }))
}

const cards = LOGOS.map(
  (l, i) => `
  <article>
    <div class="pair">
      <div class="dark">${art(l, { size: 220, tile: false })}</div>
      <div class="lightbg">${art(l, { size: 220, theme: 'black' })}</div>
    </div>
    <div class="sizes">${art(l, { size: 64 })}${art(l, { size: 32 })}${art(l, { size: 16 })}</div>
    <h2><span>${i + 1}</span>${l.name}</h2><p>${l.idea}</p>
  </article>`,
).join('')

writeFileSync(
  join(OUT, 'index.html'),
  `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Spider — 12 лап</title><style>
  *{box-sizing:border-box}body{margin:0;background:#000;color:#fff;font:14px/1.45 'Segoe UI Variable','Segoe UI',system-ui,sans-serif;padding:28px 34px}
  h1{font-size:22px;font-weight:600;margin:0 0 4px}.sub{color:#ffffff80;margin:0 0 20px}
  .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
  article{background:#0b0b0d;border:1px solid #ffffff12;border-radius:22px;padding:18px}
  .pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .dark,.lightbg{display:flex;justify-content:center;align-items:center;border-radius:16px;padding:10px}
  .dark{background:radial-gradient(circle at 50% 35%,#1a1a20,#050506)}
  .lightbg{background:#d9d9d9}
  .sizes{display:flex;align-items:center;justify-content:center;gap:14px;padding:12px 0 6px}
  h2{font-size:15px;margin:8px 0 4px;font-weight:600;display:flex;gap:8px;align-items:center}
  h2 span{display:inline-flex;width:22px;height:22px;border-radius:7px;background:#fff;color:#000;font-size:12px;align-items:center;justify-content:center}
  p{margin:0;color:#ffffff8c;font-size:13px}
</style></head><body><h1>Spider — 12 лап</h1>
<p class="sub">Серебро на чёрном и чёрный на светлом · иконка 64 / 32 / 16 px</p>
<div class="grid">${cards}</div></body></html>`,
)
console.log(`✓ ${LOGOS.length} вариантов → ${OUT}`)
