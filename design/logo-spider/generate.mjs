// Генератор вариантов логотипа Spider.
// Запуск: node design/logo-spider/generate.mjs → SVG-файлы + index.html (галерея) в этой папке.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = dirname(fileURLToPath(import.meta.url))
const VIOLET = '#a78bfa'
const CYAN = '#67e8f9'

// ── Геометрия ───────────────────────────────────────────────
const r1 = (n) => Math.round(n * 100) / 100
const mir = (pts) => pts.map(([x, y]) => [64 - x, y])
const line = (pts) => 'M' + pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')
/** 4 ноги правой стороны → 8 ног (зеркально по оси x = 32). */
const legs = (right) => right.flatMap((l) => [line(l), line(mir(l))]).join('')

/**
 * Лапка-«игла»: залитый контур, который держит толщину w почти до конца
 * и резко сужается в острый кончик. pts — от тела к кончику.
 */
function taper(pts, w) {
  const n = pts.length
  const len = [0]
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const total = len[n - 1]
  const segN = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
    return [-dy / l, dx / l]
  }
  const L = [], R = []
  for (let i = 0; i < n - 1; i++) {
    const t = len[i] / total
    const hw = (w / 2) * (1 - Math.pow(t, 1.8)) * (i === 0 ? 1 : 1.04)
    let [nx, ny] = segN(pts[i], pts[i + 1])
    let k = 1
    if (i > 0) {
      const [px, py] = segN(pts[i - 1], pts[i])
      const ax = px + nx, ay = py + ny, al = Math.hypot(ax, ay) || 1
      const mx = ax / al, my = ay / al
      k = 1 / Math.max(0.55, mx * nx + my * ny) // митра: одинаковая толщина на изгибе
      nx = mx; ny = my
    }
    L.push([pts[i][0] + nx * hw * k, pts[i][1] + ny * hw * k])
    R.push([pts[i][0] - nx * hw * k, pts[i][1] - ny * hw * k])
  }
  const tip = pts[n - 1]
  // основание скругляем небольшой «шапкой», чтобы лапка мягко входила в тело
  const b = pts[0]
  return 'M' + [...L, tip, ...R.reverse()].map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L') + 'Z' +
    `M${r1(b[0] - w / 2)} ${r1(b[1])}a${r1(w / 2)} ${r1(w / 2)} 0 1 0 ${r1(w)} 0a${r1(w / 2)} ${r1(w / 2)} 0 1 0 ${r1(-w)} 0Z`
}
const legsT = (right, w) => right.flatMap((l) => [taper(l, w), taper(mir(l), w)]).join('')
/** Точка на окружности: угол в градусах, 0° — вверх, по часовой. */
const pol = (cx, cy, r, deg) => {
  const a = (deg * Math.PI) / 180
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)]
}
/** Правильный многоугольник (кольцо паутины). */
const ring = (cx, cy, r, n, rot = 0) => line(Array.from({ length: n + 1 }, (_, i) => pol(cx, cy, r, rot + (360 / n) * i))) + 'Z'
/** Кольцо паутины с провисанием нитей к центру (квадратичные дуги между радиусами). */
const sagRing = (cx, cy, r, n, sag = 0.86, rot = 0) => {
  let d = ''
  for (let i = 0; i < n; i++) {
    const a = rot + (360 / n) * i
    const b = a + 360 / n
    const [x0, y0] = pol(cx, cy, r, a)
    const [x1, y1] = pol(cx, cy, r, b)
    const [qx, qy] = pol(cx, cy, r * sag, (a + b) / 2)
    d += `${i ? '' : `M${r1(x0)} ${r1(y0)}`}Q${r1(qx)} ${r1(qy)} ${r1(x1)} ${r1(y1)}`
  }
  return d + 'Z'
}

// Классический силуэт паука (вид сверху): ноги правой стороны, база у головогруди.
const LEGS_STD = [
  [[34, 25], [41, 14], [44, 5]], // передняя — вперёд
  [[35, 27], [47, 19], [57, 23]], // вторая — дугой в сторону
  [[35, 30], [48, 33], [56, 44]], // третья
  [[34, 32], [43, 42], [47, 57]], // задняя — назад
]

// Компактный паук (ноги поджаты) — для висящих вариантов.
const LEGS_HANG = [
  [[34, 25], [42, 16], [45, 10]],
  [[35, 27], [46, 22], [53, 26]],
  [[35, 30], [46, 32], [51, 41]],
  [[34, 32], [40, 40], [41, 48]],
]

/** Стандартный паук (LEGS_STD), повёрнутый и уменьшенный. x,y — центр, sw — толщина ног в итоговых единицах. */
const spider = ({ fg, x = 32, y = 34, rot = 0, s = 1, sw = 3.8, set = LEGS_STD }) => `
  <g transform="translate(${x} ${y}) rotate(${rot}) scale(${s}) translate(-32 -34)">
    <path d="${legsT(set, (r1(sw / s)) * 1.35)}" fill="${fg}" fill-rule="nonzero"/>
    <circle cx="32" cy="27" r="5.6" fill="${fg}"/>
    <circle cx="32" cy="41" r="9" fill="${fg}"/>
  </g>`

// Каждый глиф рисуется в поле 64×64. fg — основной цвет, bg — цвет плитки (для «вырезов»), id — префикс для defs.
const LOGOS = [
  {
    id: '01-geometric',
    name: 'Геометричный',
    idea: 'Круглое тело и восемь угловатых ног — чистый, спокойный знак без лишних деталей.',
    glyph: ({ fg }) => `
      <path d="${legsT(LEGS_STD, 5.13)}" fill="${fg}" fill-rule="nonzero"/>
      <circle cx="32" cy="27" r="5.6" fill="${fg}"/>
      <circle cx="32" cy="41" r="9" fill="${fg}"/>`,
  },
  {
    id: '02-thread',
    name: 'На нити',
    idea: 'Паук спускается на одной паутинке сверху — лёгкий, «висящий» силуэт.',
    glyph: ({ fg }) => {
      const L = [
        [[34, 37], [42, 28], [46, 22]],
        [[35, 39], [46, 34], [53, 38]],
        [[35, 42], [46, 44], [51, 53]],
        [[34, 44], [40, 52], [41, 60]],
      ]
      return `
      <path d="M32 1V36" stroke="${fg}" stroke-width="3" stroke-linecap="round" opacity=".8"/>
      <path d="${legsT(L, 4.86)}" fill="${fg}" fill-rule="nonzero"/>
      <circle cx="32" cy="39" r="5" fill="${fg}"/>
      <circle cx="32" cy="51" r="7.6" fill="${fg}"/>`
    },
  },
  {
    id: '03-web-center',
    name: 'В центре паутины',
    idea: 'Маленькая паутина: кольца и радиусы, паук сидит точно в центре — «ты в центре своих проектов».',
    glyph: ({ fg }) => {
      const rad = Array.from({ length: 8 }, (_, i) => line([pol(32, 32, 0, 0), pol(32, 32, 29, 22.5 + i * 45)])).join('')
      const L = [
        [[33.5, 29.5], [37.5, 24], [38.5, 19]],
        [[34, 31], [40, 28], [44.5, 30]],
        [[34, 33], [40, 35], [43.5, 40]],
        [[33.5, 34.5], [37, 40], [37.5, 45]],
      ]
      return `
      <g fill="none" stroke="${fg}" stroke-linejoin="round">
        <path d="${rad}" stroke-width="2.2" opacity=".42"/>
        <path d="${sagRing(32, 32, 28.5, 8, 0.88, 22.5)}" stroke-width="2.4" opacity=".55"/>
        <path d="${sagRing(32, 32, 20.5, 8, 0.86, 22.5)}" stroke-width="2.2" opacity=".38"/>
      </g>
      <path d="${legsT(L, 4.05)}" fill="${fg}" fill-rule="nonzero"/>
      <circle cx="32" cy="30" r="3.6" fill="${fg}"/>
      <circle cx="32" cy="38" r="5.4" fill="${fg}"/>`
    },
  },
  {
    id: '04-web-network',
    name: 'Сеть',
    idea: 'Только паутина: шестиугольные кольца и радиусы — знак-«сеть», связи между проектами.',
    glyph: ({ fg }) => {
      const rad = Array.from({ length: 6 }, (_, i) => line([pol(32, 32, 5, i * 60), pol(32, 32, 27, i * 60)])).join('')
      const nodes = Array.from({ length: 6 }, (_, i) => pol(32, 32, 27, i * 60))
        .map(([x, y]) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="3.4" fill="${fg}"/>`)
        .join('')
      return `
      <g fill="none" stroke="${fg}" stroke-linejoin="round" stroke-linecap="round">
        <path d="${rad}" stroke-width="3" opacity=".55"/>
        <path d="${ring(32, 32, 27, 6)}" stroke-width="3.6"/>
        <path d="${ring(32, 32, 18, 6)}" stroke-width="3.2" opacity=".75"/>
        <path d="${ring(32, 32, 9.5, 6)}" stroke-width="3" opacity=".55"/>
      </g>
      ${nodes}
      <circle cx="32" cy="32" r="3.6" fill="${fg}"/>`
    },
  },
  {
    id: '05-s-thread',
    name: 'S-нить',
    idea: 'Буква S — это паутинка: нить вьётся «эской», а на её хвосте висит паук. Имя и образ в одном знаке.',
    glyph: ({ fg }) => `
      <path d="M49 10.5C45 5 33 3.5 27.5 8C22 12.5 25.5 18 34 20.5C43.5 23.5 51 27 49.5 33.5C48 39.5 40 40.5 32 39.5C24 38.5 18 40 17.5 45" fill="none" stroke="${fg}" stroke-width="5.6" stroke-linecap="round"/>
      <path d="M17.5 45V51" stroke="${fg}" stroke-width="2.4" stroke-linecap="round"/>
      ${spider({ fg, x: 17.5, y: 56, s: 0.42, sw: 2.6, set: LEGS_HANG })}`,
  },
  {
    id: '06-node',
    name: 'Узел',
    idea: 'Тело — светящийся узел, ноги — линии связей с точками на концах. Автоматизация и сеть.',
    glyph: ({ fg, id }) => {
      // ноги-«дорожки»: под 45° и горизонтально, как трассы на плате
      const L = [
        [[32, 32], [41, 19], [43, 7]],
        [[32, 32], [47, 23], [57, 27]],
        [[32, 32], [47, 36], [55, 46]],
        [[32, 32], [40, 45], [40, 57]],
      ]
      const ends = L.flatMap((l) => [l[2], mir(l)[2]])
        .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.6" fill="${fg}"/>`)
        .join('')
      return `
      <defs>
        <radialGradient id="${id}g">
          <stop offset="0" stop-color="${CYAN}" stop-opacity=".75"/>
          <stop offset=".45" stop-color="${CYAN}" stop-opacity=".22"/>
          <stop offset="1" stop-color="${CYAN}" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="22" fill="url(#${id}g)"/>
      <path d="${legsT(L, 4.05)}" fill="${fg}" fill-rule="nonzero" opacity=".9"/>
      ${ends}
      <circle cx="32" cy="32" r="9" fill="${fg}"/>`
    },
  },
  {
    id: '07-bold',
    name: 'Жирный силуэт',
    idea: 'Плотный залитый силуэт с толстыми ногами — самый читаемый на 16 px.',
    glyph: ({ fg }) => {
      const L = [
        [[33, 24], [41, 13], [43, 5]],
        [[34, 27], [48, 18], [58, 24]],
        [[34, 31], [49, 33], [57, 45]],
        [[33, 33], [43, 43], [46, 58]],
      ]
      return `
      <path d="${legsT(L, 8.1)}" fill="${fg}" fill-rule="nonzero"/>
      <circle cx="32" cy="26" r="8" fill="${fg}"/>
      <ellipse cx="32" cy="42" rx="11.5" ry="13" fill="${fg}"/>`
    },
  },
  {
    id: '08-violet',
    name: 'Фиолетовое сердце',
    idea: 'Белые ноги, а брюшко светится фиолетовым — один акцент цвета на чёрном.',
    glyph: ({ fg, id }) => `
      <defs>
        <radialGradient id="${id}glow">
          <stop offset="0" stop-color="${VIOLET}" stop-opacity=".7"/>
          <stop offset=".5" stop-color="${VIOLET}" stop-opacity=".2"/>
          <stop offset="1" stop-color="${VIOLET}" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="${id}body" cx="38%" cy="32%" r="75%">
          <stop offset="0" stop-color="#ddd6fe"/><stop offset=".5" stop-color="${VIOLET}"/><stop offset="1" stop-color="#7c3aed"/>
        </radialGradient>
      </defs>
      <circle cx="32" cy="41" r="22" fill="url(#${id}glow)"/>
      <path d="${legsT(LEGS_STD, 5.13)}" fill="${fg}" fill-rule="nonzero"/>
      <circle cx="32" cy="27" r="5.6" fill="${fg}"/>
      <circle cx="32" cy="41" r="9" fill="url(#${id}body)"/>`,
  },
  {
    id: '09-ring',
    name: 'Паук-аватар',
    idea: 'Тело — кольцо, как рамка фото профиля: большой паук в центре паутины — это ты.',
    glyph: ({ fg }) => {
      const L = [
        [[34, 20], [41, 10], [43, 3]],
        [[35, 22], [48, 15], [58, 20]],
        [[35, 25], [50, 28], [58, 38]],
        [[34, 27], [51, 37], [55, 53]],
      ]
      return `
      <path d="${legsT(L, 4.86)}" fill="${fg}" fill-rule="nonzero"/>
      <circle cx="32" cy="22.5" r="5.4" fill="${fg}"/>
      <circle cx="32" cy="43" r="12.5" fill="${fg}" fill-opacity=".14" stroke="${fg}" stroke-width="4.6"/>`
    },
  },
  {
    id: '10-moon',
    name: 'Негатив',
    idea: 'Белый диск, в нём вырезан силуэт паука на нити — сильный знак за счёт пустого пространства.',
    glyph: ({ fg, bg }) => {
      const L = [
        [[33.5, 32], [39, 25], [41, 19]],
        [[34.5, 34], [43, 29], [49, 32]],
        [[34.5, 37], [43, 38.5], [47, 46]],
        [[33.5, 39], [39, 45], [40, 52]],
      ]
      return `
      <circle cx="32" cy="34" r="27" fill="${fg}"/>
      <path d="M32 2V31" stroke="${bg}" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M32 2V7" stroke="${fg}" stroke-width="2.4" stroke-linecap="round" opacity=".7"/>
      <path d="${legsT(L, 4.59)}" fill="${bg}" fill-rule="nonzero"/>
      <circle cx="32" cy="34" r="4.4" fill="${bg}"/>
      <circle cx="32" cy="44" r="6.8" fill="${bg}"/>`
    },
  },
]

let uid = 0
/** Иконка приложения: плитка + глиф. */
function icon(logo, { size = 256, dark = true, tile = true } = {}) {
  const gid = `t${uid++}`
  const fg = dark ? '#fff' : '#0a0a0a'
  const tileBg = dark ? '#0e0e12' : '#f4f4f5'
  const tileFill = dark ? `url(#${gid})` : tileBg
  const grad = `<radialGradient id="${gid}" cx="28%" cy="18%" r="95%">
      <stop offset="0" stop-color="#26262c"/><stop offset=".55" stop-color="#0e0e12"/><stop offset="1" stop-color="#000"/>
    </radialGradient>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <defs>${grad}</defs>
  ${
    tile
      ? `<rect width="64" height="64" rx="14.5" fill="${tileFill}"/>
  <rect x=".5" y=".5" width="63" height="63" rx="14" fill="none" stroke="${dark ? '#fff' : '#000'}" stroke-opacity=".09"/>
  <g transform="translate(6.4 6.4) scale(.8)">${logo.glyph({ fg, bg: tileBg, id: gid })}</g>`
      : logo.glyph({ fg, bg: '#0b0b0d', id: gid })
  }
</svg>`
}

for (const logo of LOGOS) {
  uid = 0
  writeFileSync(join(OUT, `${logo.id}.svg`), icon(logo, { size: 512 }))
}

const card = (l, i) => `
  <article>
    <div class="hero">${icon(l, { size: 168 })}</div>
    <div class="sizes">
      ${icon(l, { size: 64 })}${icon(l, { size: 32 })}${icon(l, { size: 16 })}
      <span class="light">${icon(l, { size: 52, dark: false })}</span>
    </div>
    <div class="wordmark">${icon(l, { size: 28, tile: false })}<b>Spider</b></div>
    <h2><span>${i + 1}</span>${l.name}</h2>
    <p>${l.idea}</p>
  </article>`

writeFileSync(
  join(OUT, 'index.html'),
  `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Spider — варианты логотипа</title>
<style>
  *{box-sizing:border-box} body{margin:0;background:#000;color:#fff;font:14px/1.45 'Segoe UI Variable','Segoe UI',-apple-system,system-ui,sans-serif;padding:32px 36px}
  h1{font-size:22px;font-weight:600;margin:0 0 4px;letter-spacing:-.01em} .sub{color:#ffffff80;margin:0 0 24px}
  .grid{display:grid;grid-template-columns:repeat(5,1fr);gap:16px}
  article{background:#0b0b0d;border:1px solid #ffffff14;border-radius:22px;padding:18px}
  .hero{display:flex;justify-content:center;padding:4px 0 12px} .hero svg{filter:drop-shadow(0 18px 30px #0009)}
  .sizes{display:flex;align-items:center;justify-content:center;gap:14px;padding:10px 0 12px;border-top:1px solid #ffffff0f}
  .light{background:#fff;border-radius:14px;padding:6px;display:flex}
  .wordmark{display:flex;align-items:center;gap:8px;justify-content:center;padding:10px 0;border-top:1px solid #ffffff0f;font-size:17px}
  .wordmark b{font-weight:650;letter-spacing:-.02em}
  h2{font-size:15px;margin:8px 0 4px;font-weight:600;display:flex;gap:8px;align-items:center}
  h2 span{display:inline-flex;width:22px;height:22px;border-radius:7px;background:#fff;color:#000;font-size:12px;align-items:center;justify-content:center;flex:none}
  p{margin:0;color:#ffffff8c;font-size:13px}
</style></head><body>
<h1>Spider — варианты логотипа</h1>
<p class="sub">Иконка программы · размеры 64 / 32 / 16 px · на светлом фоне · со словесным знаком</p>
<div class="grid">${LOGOS.map(card).join('')}</div>
</body></html>`,
)
console.log(`✓ ${LOGOS.length} вариантов → ${OUT}`)
