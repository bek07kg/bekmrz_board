// Spider — логотип v3: спокойные «нормальные» знаки уровня иконок приложений.
// Ровная толщина, аккуратные изломы, симметрия. Запуск: node design/logo-spider-v3/generate.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = dirname(fileURLToPath(import.meta.url))
const r1 = (n) => Math.round(n * 100) / 100
const mir = (pts) => pts.map(([x, y]) => [100 - x, y])
const line = (pts) => 'M' + pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')
const legs = (set) => set.flatMap((l) => [line(l), line(mir(l))]).join('')

// Классический паук (вид сверху): база у головогруди → колено → кончик.
const LEGS = [
  [[54, 40], [64, 27], [62, 11]],
  [[56, 43], [74, 35], [86, 23]],
  [[56, 48], [74, 54], [86, 68]],
  [[54, 51], [64, 64], [62, 82]],
]
// Компактный (для знаков внутри круга/паутины).
const LEGS_SMALL = [
  [[53.5, 42], [61, 32], [60, 21]],
  [[55, 44.5], [68, 38], [76, 29]],
  [[55, 48.5], [68, 53], [76, 63]],
  [[53.5, 51], [61, 61], [60, 73]],
]

const spider = (fg, { set = LEGS, sw = 4.4, head = [50, 44, 6.2], abd = [50, 59, 9.5, 12] } = {}) => `
  <path d="${legs(set)}" fill="none" stroke="${fg}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="${head[0]}" cy="${head[1]}" r="${head[2]}" fill="${fg}"/>
  <ellipse cx="${abd[0]}" cy="${abd[1]}" rx="${abd[2]}" ry="${abd[3]}" fill="${fg}"/>`

const LOGOS = [
  {
    id: '01-classic',
    name: 'Классика',
    idea: 'Простой узнаваемый паук: ровные лапы с одним изломом, круглая голова и овальное брюшко.',
    glyph: (fg) => spider(fg),
  },
  {
    id: '02-light',
    name: 'Лёгкий',
    idea: 'Тот же паук, но тоньше и изящнее — спокойный, «дорогой» вид.',
    glyph: (fg) => spider(fg, { sw: 3, head: [50, 44, 5.4], abd: [50, 58.5, 8.2, 10.5] }),
  },
  {
    id: '03-badge',
    name: 'Значок в круге',
    idea: 'Паук внутри кольца — аккуратный значок, хорошо смотрится на панели задач.',
    glyph: (fg) => `
      <circle cx="50" cy="47" r="40" fill="none" stroke="${fg}" stroke-width="4.5"/>
      ${spider(fg, { set: LEGS_SMALL, sw: 3.8, head: [50, 45, 5], abd: [50, 57.5, 7.8, 9.8] })}`,
  },
  {
    id: '04-web',
    name: 'В паутине',
    idea: 'Простая паутина из колец и нитей, паук в центре — как главный экран программы.',
    glyph: (fg) => {
      const rays = Array.from({ length: 8 }, (_, i) => {
        const a = (Math.PI / 4) * i + Math.PI / 8
        return `M50 47L${r1(50 + Math.cos(a) * 42)} ${r1(47 + Math.sin(a) * 42)}`
      }).join('')
      const ring = (r) =>
        'M' +
        Array.from({ length: 9 }, (_, i) => {
          const a = (Math.PI / 4) * i + Math.PI / 8
          return `${r1(50 + Math.cos(a) * r)} ${r1(47 + Math.sin(a) * r)}`
        }).join('L')
      return `
      <g fill="none" stroke="${fg}" stroke-linejoin="round" stroke-linecap="round" opacity=".45">
        <path d="${rays}" stroke-width="1.6"/>
        <path d="${ring(42)}" stroke-width="2.4"/>
        <path d="${ring(30)}" stroke-width="1.8"/>
      </g>
      ${spider(fg, { set: LEGS_SMALL, sw: 3.8, head: [50, 45, 5], abd: [50, 57.5, 7.8, 9.8] })}`
    },
  },
  {
    id: '05-thread',
    name: 'На нити',
    idea: 'Паук спускается на паутинке — лёгкий, дружелюбный образ.',
    glyph: (fg) => `
      <path d="M50 2V38" stroke="${fg}" stroke-width="2.6" stroke-linecap="round" opacity=".7"/>
      ${spider(fg, { set: LEGS.map((l) => l.map(([x, y]) => [x, y + 6])), head: [50, 50, 6.2], abd: [50, 65, 9.5, 12] })}`,
  },
  {
    id: '06-violet',
    name: 'Классика · акцент',
    idea: '«Классика» с фиолетовым брюшком — один цветной акцент, иконку сразу видно.',
    glyph: (fg) => `
      <path d="${legs(LEGS)}" fill="none" stroke="${fg}" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="50" cy="44" r="6.2" fill="${fg}"/>
      <ellipse cx="50" cy="59" rx="9.5" ry="12" fill="#a78bfa"/>`,
  },
]

let uid = 0
function art(logo, { size, dark = true }) {
  const id = `t${uid++}`
  const fg = dark ? '#ffffff' : '#111114'
  const tile = dark ? `url(#${id})` : '#f2f2f4'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
  <defs><radialGradient id="${id}" cx="30%" cy="18%" r="95%"><stop offset="0" stop-color="#26262c"/><stop offset=".55" stop-color="#0e0e12"/><stop offset="1" stop-color="#000"/></radialGradient></defs>
  <rect width="100" height="100" rx="22.5" fill="${tile}"/>
  ${dark ? '<rect x=".75" y=".75" width="98.5" height="98.5" rx="22" fill="none" stroke="#fff" stroke-opacity=".08"/>' : ''}
  <g transform="translate(12 12) scale(.76)">${logo.glyph(fg)}</g>
</svg>`
}

for (const l of LOGOS) {
  uid = 0
  writeFileSync(join(OUT, `${l.id}.svg`), art(l, { size: 512 }))
}

const cards = LOGOS.map(
  (l, i) => `
  <article>
    <div class="hero">${art(l, { size: 170 })}${art(l, { size: 170, dark: false })}</div>
    <div class="sizes">${art(l, { size: 64 })}${art(l, { size: 32 })}${art(l, { size: 16 })}</div>
    <h2><span>${i + 1}</span>${l.name}</h2><p>${l.idea}</p>
  </article>`,
).join('')

writeFileSync(
  join(OUT, 'index.html'),
  `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Spider — логотип v3</title><style>
  *{box-sizing:border-box}body{margin:0;background:#000;color:#fff;font:14px/1.45 'Segoe UI Variable','Segoe UI',system-ui,sans-serif;padding:28px 34px}
  h1{font-size:22px;font-weight:600;margin:0 0 4px}.sub{color:#ffffff80;margin:0 0 20px}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
  article{background:#0b0b0d;border:1px solid #ffffff12;border-radius:22px;padding:18px}
  .hero{display:flex;justify-content:center;gap:14px;padding:2px 0 12px}
  .hero svg{filter:drop-shadow(0 14px 26px #0008)}
  .sizes{display:flex;align-items:center;justify-content:center;gap:14px;padding:10px 0;border-top:1px solid #ffffff0f}
  h2{font-size:15px;margin:8px 0 4px;font-weight:600;display:flex;gap:8px;align-items:center}
  h2 span{display:inline-flex;width:22px;height:22px;border-radius:7px;background:#fff;color:#000;font-size:12px;align-items:center;justify-content:center}
  p{margin:0;color:#ffffff8c;font-size:13px}
</style></head><body><h1>Spider — логотип v3 (спокойные варианты)</h1>
<p class="sub">Иконка на тёмном и светлом · размеры 64 / 32 / 16 px</p>
<div class="grid">${cards}</div></body></html>`,
)
console.log(`✓ ${LOGOS.length} вариантов → ${OUT}`)
