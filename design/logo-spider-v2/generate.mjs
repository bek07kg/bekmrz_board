// Spider — логотип v2: «хищный» серебряный паук (вытянутое тело, острые угловатые лапы).
// Оригинальный знак в эстетике металлических эмблем, НЕ копия чужих логотипов.
// Запуск: node design/logo-spider-v2/generate.mjs → SVG + index.html в этой папке.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = dirname(fileURLToPath(import.meta.url))
const r1 = (n) => Math.round(n * 100) / 100
const mir = (pts) => pts.map(([x, y]) => [100 - x, y])
const P = (pts) => pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')

/** Квадратичная кривая a→(c)→b, n точек — для изогнутых лап. */
const curve = (a, c, b, n = 10) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n
    const u = 1 - t
    return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]
  })

/**
 * Лапа-клинок: залитый контур толщиной w у основания, сужается в острую иглу.
 * pts — от тела к кончику. power — как поздно начинается сужение (больше — позже).
 */
function blade(pts, w, power = 1.6) {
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
    let k = 1
    if (i > 0) {
      const [px, py] = nrm(pts[i - 1], pts[i])
      const ax = px + nx, ay = py + ny, al = Math.hypot(ax, ay) || 1
      k = 1 / Math.max(0.5, (ax / al) * nx + (ay / al) * ny)
      nx = ax / al
      ny = ay / al
    }
    L.push([pts[i][0] + nx * hw * k, pts[i][1] + ny * hw * k])
    R.push([pts[i][0] - nx * hw * k, pts[i][1] - ny * hw * k])
  }
  return `M${P([...L, pts[n - 1], ...R.reverse()])}Z`
}

const pair = (pts, w, power) => blade(pts, w, power) + blade(mir(pts), w, power)

/** Половина лапы (от осевой линии до одной стороны) — для хромовой грани. side = 1 | -1 */
function bladeHalf(pts, w, power = 1.6, side = 1) {
  const n = pts.length
  const len = [0]
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const total = len[n - 1]
  const nrm = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
    return [-dy / l, dx / l]
  }
  const S = []
  for (let i = 0; i < n - 1; i++) {
    const hw = (w / 2) * (1 - Math.pow(len[i] / total, power)) * side
    let [nx, ny] = nrm(pts[i], pts[i + 1])
    let k = 1
    if (i > 0) {
      const [px, py] = nrm(pts[i - 1], pts[i])
      const ax = px + nx, ay = py + ny, al = Math.hypot(ax, ay) || 1
      k = 1 / Math.max(0.5, (ax / al) * nx + (ay / al) * ny)
      nx = ax / al
      ny = ay / al
    }
    S.push([pts[i][0] + nx * hw * k, pts[i][1] + ny * hw * k])
  }
  return `M${P([...S, pts[n - 1], ...pts.slice(0, n - 1).reverse()])}Z`
}

/**
 * Хромовый паук: каждая лапа = тёмная заливка + светлая половина-грань.
 * legs — правые лапы [точки, толщина, power]; body — контур тела (симметричный, по оси x=50).
 */
function chrome(id, flat, legs, head, body, accent) {
  const all = legs.map(([p, w, pw]) => pair(p, w, pw)).join('')
  if (flat) return `<g fill="${flat}"><path d="${all}"/><path d="${head}"/><path d="${body}"/></g>`
  // светлая грань — на «верхней» к свету стороне (для правых лап side=-1, левых — зеркально)
  const lit = legs.map(([p, w, pw]) => bladeHalf(p, w, pw, -1) + bladeHalf(mir(p), w, pw, 1)).join('')
  return `
    <g filter="url(#${id}-glow)">
      <path d="${all}" fill="url(#${id}-dark)"/>
      <path d="${lit}" fill="url(#${id}-m)"/>
      <path d="${head}" fill="url(#${id}-dark)"/>
      <path d="${body}" fill="url(#${id}-dark)"/>
    </g>
    <path d="${head}" fill="url(#${id}-m)" clip-path="url(#${id}-left)"/>
    <path d="${body}" fill="url(#${id}-m)" clip-path="url(#${id}-left)"/>
    ${accent ?? ''}`
}

// ── Серебро ────────────────────────────────────────────────
const defs = (id) => `
  <linearGradient id="${id}-m" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f4f6fb"/>
    <stop offset=".45" stop-color="#c9d0de"/>
    <stop offset=".7" stop-color="#9aa3b6"/>
    <stop offset="1" stop-color="#d9dee9"/>
  </linearGradient>
  <linearGradient id="${id}-edge" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#fff" stop-opacity=".0"/>
    <stop offset=".5" stop-color="#fff" stop-opacity=".55"/>
    <stop offset="1" stop-color="#fff" stop-opacity=".0"/>
  </linearGradient>
  <linearGradient id="${id}-dark" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#a7afc0"/>
    <stop offset=".5" stop-color="#6f788c"/>
    <stop offset="1" stop-color="#8c95a8"/>
  </linearGradient>
  <clipPath id="${id}-left"><rect x="0" y="0" width="50" height="100"/></clipPath>
  <filter id="${id}-glow" x="-30%" y="-30%" width="160%" height="160%">
    <feGaussianBlur stdDeviation="2.2" result="b"/>
    <feColorMatrix in="b" type="matrix" values="0 0 0 0 0.75  0 0 0 0 0.8  0 0 0 0 0.95  0 0 0 .35 0"/>
    <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>`

// ── Варианты (поле 100×100) ────────────────────────────────
// Лапы «хищника»: длинные, раскинутые; верхние две пары уходят вверх, нижние — вниз.
const RAPTOR = [
  [[54, 31], [64, 18], [61, 2]],
  [[55, 35], [76, 24], [86, 8]],
  [[55, 44], [77, 55], [87, 80]],
  [[54, 49], [64, 66], [60, 97]],
]
const RAPTOR_HEAD = 'M50 24L55 31.5L50 38L45 31.5Z'
const RAPTOR_BODY = 'M50 39C55.5 43 57 50 55.5 58L50 88L44.5 58C43 50 44.5 43 50 39Z'

const LOGOS = [
  {
    id: '07-chrome',
    name: 'Хром',
    idea: 'Литой металл: у каждой лапы и тела светлая и тёмная грань. Лапы раскинуты вверх и вниз, тело — длинная капля.',
    glyph: (id, flat) => chrome(id, flat, RAPTOR.map((p) => [p, 6, 1.7]), RAPTOR_HEAD, RAPTOR_BODY),
  },
  {
    id: '08-chrome-sweep',
    name: 'Хром · размах',
    idea: 'Те же грани, но лапы изогнуты дугой — силуэт динамичнее, как в прыжке.',
    glyph: (id, flat) =>
      chrome(
        id,
        flat,
        [
          [curve([54, 31], [70, 18], [62, 1]), 6, 1.5],
          [curve([55, 35], [82, 25], [88, 6]), 6, 1.5],
          [curve([55, 44], [82, 54], [88, 82]), 6, 1.5],
          [curve([54, 49], [70, 68], [61, 98]), 6, 1.5],
        ],
        RAPTOR_HEAD,
        RAPTOR_BODY,
      ),
  },
  {
    id: '09-chrome-violet',
    name: 'Хром + фиолетовое сердце',
    idea: '«Хром» с фиолетовой светящейся жилой по телу — фирменный акцент Spider.',
    glyph: (id, flat) =>
      chrome(
        id,
        flat,
        RAPTOR.map((p) => [p, 6, 1.7]),
        RAPTOR_HEAD,
        RAPTOR_BODY,
        `<path d="M50 45L52.6 56L50 76L47.4 56Z" fill="#a78bfa"/><path d="M50 45L52.6 56L50 76L47.4 56Z" fill="#c4b5fd" filter="url(#${id}-glow)" opacity=".85"/>`,
      ),
  },
  {
    id: '01-blade',
    name: 'Клинок',
    idea: 'Гранёное тело-клинок с центральным ребром, лапы ломаются под углом и уходят в иглы.',
    glyph: (id, flat) => {
      const legs =
        pair([[54, 32], [66, 21], [63, 5]], 5.2) +
        pair([[55, 36], [75, 29], [83, 13]], 5.2) +
        pair([[55, 43], [76, 51], [84, 76]], 5.2) +
        pair([[54, 47], [65, 63], [62, 93]], 5.2)
      const head = 'M50 27L55 33L50 39L45 33Z'
      const body = 'M50 40L57.5 50L50 84L42.5 50Z'
      return `
      <g fill="${flat ?? `url(#${id}-m)`}" ${flat ? '' : `filter="url(#${id}-glow)"`}>
        <path d="${legs}"/><path d="${head}"/><path d="${body}"/>
      </g>
      ${flat ? '' : `<path d="M50 41V82" stroke="url(#${id}-edge)" stroke-width="1.1"/><path d="M50 41L57.5 50L50 84Z" fill="#000" opacity=".18"/>`}`
    },
  },
  {
    id: '02-claws',
    name: 'Когти',
    idea: 'Лапы изогнуты как когти: верхние смыкаются над головой, нижние расходятся. Тело — капля.',
    glyph: (id, flat) => {
      const legs =
        pair(curve([54, 33], [70, 22], [60, 4]), 5, 1.4) +
        pair(curve([55, 37], [80, 30], [86, 12]), 5, 1.4) +
        pair(curve([55, 44], [80, 50], [85, 78]), 5, 1.4) +
        pair(curve([54, 48], [70, 64], [60, 94]), 5, 1.4)
      return `
      <g fill="${flat ?? `url(#${id}-m)`}" ${flat ? '' : `filter="url(#${id}-glow)"`}>
        <path d="${legs}"/>
        <ellipse cx="50" cy="33" rx="5" ry="6"/>
        <path d="M50 40C57 44 58.5 54 56 63C54 71 51.5 78 50 86C48.5 78 46 71 44 63C41.5 54 43 44 50 40Z"/>
      </g>
      ${flat ? '' : `<path d="M50 42V84" stroke="url(#${id}-edge)" stroke-width="1"/>`}`
    },
  },
  {
    id: '03-crown',
    name: 'Корона',
    idea: 'Все четыре пары лап поднимаются вверх, как зубцы короны. Тело — длинный ромб-кинжал вниз.',
    glyph: (id, flat) => {
      const legs =
        pair([[54, 40], [62, 26], [60, 8]], 5) +
        pair([[55, 43], [72, 30], [74, 12]], 5) +
        pair([[56, 47], [80, 38], [88, 20]], 5) +
        pair([[55, 51], [74, 60], [86, 80]], 5)
      return `
      <g fill="${flat ?? `url(#${id}-m)`}" ${flat ? '' : `filter="url(#${id}-glow)"`}>
        <path d="${legs}"/>
        <path d="M50 33L55 40L50 46L45 40Z"/>
        <path d="M50 47L56 55L50 94L44 55Z"/>
      </g>
      ${flat ? '' : `<path d="M50 48V90" stroke="url(#${id}-edge)" stroke-width="1"/>`}`
    },
  },
  {
    id: '04-monolith',
    name: 'Монолит',
    idea: 'Мощные широкие лапы и тело-щит — самый плотный и заметный на панели задач.',
    glyph: (id, flat) => {
      const legs =
        pair([[54, 33], [67, 22], [64, 6]], 8, 1.9) +
        pair([[56, 38], [77, 31], [85, 15]], 8, 1.9) +
        pair([[56, 45], [77, 53], [85, 78]], 8, 1.9) +
        pair([[54, 49], [66, 65], [63, 93]], 8, 1.9)
      return `
      <g fill="${flat ?? `url(#${id}-m)`}" ${flat ? '' : `filter="url(#${id}-glow)"`}>
        <path d="${legs}"/>
        <path d="M50 25L57 32L50 40L43 32Z"/>
        <path d="M50 41L60 47L58 64L50 86L42 64L40 47Z"/>
      </g>
      ${flat ? '' : `<path d="M50 42V84" stroke="url(#${id}-edge)" stroke-width="1.2"/>`}`
    },
  },
  {
    id: '05-needle',
    name: 'Игла',
    idea: 'Тонкие длинные лапы-иглы и узкое тело — лёгкий, элегантный, почти ювелирный знак.',
    glyph: (id, flat) => {
      const legs =
        pair([[53, 33], [64, 20], [60, 3]], 3.4, 1.3) +
        pair([[54, 36], [76, 27], [84, 9]], 3.4, 1.3) +
        pair([[54, 43], [78, 52], [88, 80]], 3.4, 1.3) +
        pair([[53, 47], [64, 64], [59, 96]], 3.4, 1.3)
      return `
      <g fill="${flat ?? `url(#${id}-m)`}" ${flat ? '' : `filter="url(#${id}-glow)"`}>
        <path d="${legs}"/>
        <path d="M50 28L54 33.5L50 39L46 33.5Z"/>
        <path d="M50 40L54.5 49L50 88L45.5 49Z"/>
      </g>`
    },
  },
  {
    id: '06-violet-core',
    name: 'Клинок + сердце',
    idea: 'Вариант «Клинок» с фиолетовым светящимся ребром на теле — фирменный акцент Spider.',
    glyph: (id, flat) => {
      const legs =
        pair([[54, 32], [66, 21], [63, 5]], 5.2) +
        pair([[55, 36], [75, 29], [83, 13]], 5.2) +
        pair([[55, 43], [76, 51], [84, 76]], 5.2) +
        pair([[54, 47], [65, 63], [62, 93]], 5.2)
      return `
      <g fill="${flat ?? `url(#${id}-m)`}" ${flat ? '' : `filter="url(#${id}-glow)"`}>
        <path d="${legs}"/><path d="M50 27L55 33L50 39L45 33Z"/><path d="M50 40L57.5 50L50 84L42.5 50Z"/>
      </g>
      ${flat ? '' : `<path d="M50 44L53.5 51L50 74L46.5 51Z" fill="#a78bfa"/><path d="M50 44L53.5 51L50 74L46.5 51Z" fill="#c4b5fd" filter="url(#${id}-glow)" opacity=".8"/>`}`
    },
  },
]

let uid = 0
function art(logo, { size, tile = true, flat = null }) {
  const id = `g${uid++}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <defs>${defs(id)}
    <radialGradient id="${id}-t" cx="30%" cy="18%" r="95%"><stop offset="0" stop-color="#26262c"/><stop offset=".55" stop-color="#0e0e12"/><stop offset="1" stop-color="#000"/></radialGradient>
  </defs>
  ${tile ? `<rect width="100" height="100" rx="22.5" fill="url(#${id}-t)"/><rect x=".75" y=".75" width="98.5" height="98.5" rx="22" fill="none" stroke="#fff" stroke-opacity=".08"/>` : ''}
  <g ${tile ? 'transform="translate(10 10) scale(.8)"' : ''}>${logo.glyph(id, flat)}</g>
</svg>`
}

for (const l of LOGOS) {
  uid = 0
  writeFileSync(join(OUT, `${l.id}.svg`), art(l, { size: 512 }))
}

const cards = LOGOS.map(
  (l, i) => `
  <article>
    <div class="hero">${art(l, { size: 230, tile: false })}</div>
    <div class="sizes">${art(l, { size: 64 })}${art(l, { size: 32 })}${art(l, { size: 16 })}
      <span class="light">${art(l, { size: 52, tile: false, flat: '#111' })}</span></div>
    <h2><span>${i + 1}</span>${l.name}</h2><p>${l.idea}</p>
  </article>`,
).join('')

writeFileSync(
  join(OUT, 'index.html'),
  `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Spider — логотип v2</title><style>
  *{box-sizing:border-box}body{margin:0;background:#000;color:#fff;font:14px/1.45 'Segoe UI Variable','Segoe UI',system-ui,sans-serif;padding:30px 36px}
  h1{font-size:22px;font-weight:600;margin:0 0 4px}.sub{color:#ffffff80;margin:0 0 22px}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
  article{background:radial-gradient(circle at 50% 30%,#141418,#070708);border:1px solid #ffffff12;border-radius:22px;padding:18px}
  .hero{display:flex;justify-content:center;padding:4px 0 10px}
  .sizes{display:flex;align-items:center;justify-content:center;gap:14px;padding:10px 0;border-top:1px solid #ffffff0f}
  .light{background:#fff;border-radius:14px;padding:6px;display:flex}
  h2{font-size:15px;margin:8px 0 4px;font-weight:600;display:flex;gap:8px;align-items:center}
  h2 span{display:inline-flex;width:22px;height:22px;border-radius:7px;background:#fff;color:#000;font-size:12px;align-items:center;justify-content:center}
  p{margin:0;color:#ffffff8c;font-size:13px}
</style></head><body><h1>Spider — логотип v2 (серебряный хищник)</h1>
<p class="sub">Оригинальные знаки · большой на чёрном · иконка 64/32/16 · на светлом фоне</p>
<div class="grid">${cards}</div></body></html>`,
)
console.log(`✓ ${LOGOS.length} вариантов → ${OUT}`)
