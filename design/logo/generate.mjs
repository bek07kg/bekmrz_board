// Генератор вариантов логотипа Bekmrz Board.
// Запуск: node design/logo/generate.mjs → SVG-файлы + index.html (галерея) в этой папке.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = dirname(fileURLToPath(import.meta.url))
const ACCENT = '#34d399'

// Каждый глиф рисуется в поле 64×64. fg — основной цвет, bg — цвет плитки (для «вырезов»).
const LOGOS = [
  {
    id: '01-columns',
    name: 'Колонки',
    idea: 'Три колонки доски разной высоты — воронка задач, движение к завершению.',
    glyph: ({ fg }) => `
      <rect x="13" y="13" width="10" height="38" rx="5" fill="${fg}"/>
      <rect x="27" y="13" width="10" height="27" rx="5" fill="${fg}" opacity=".7"/>
      <rect x="41" y="13" width="10" height="16" rx="5" fill="${fg}" opacity=".45"/>`,
  },
  {
    id: '02-block-b',
    name: 'B из блоков',
    idea: 'Буква B, собранная из карточек: ствол + два блока. Имя и доска в одном знаке.',
    glyph: ({ fg }) => `
      <rect x="14" y="12" width="9" height="40" rx="3" fill="${fg}"/>
      <path d="M26 12h12a9 9 0 0 1 0 18H26z" fill="${fg}" opacity=".75"/>
      <path d="M26 34h14a9 9 0 0 1 0 18H26z" fill="${fg}" opacity=".5"/>`,
  },
  {
    id: '03-layers',
    name: 'Слои',
    idea: 'Знак старой версии: проект → модули → задачи, слоями.',
    glyph: ({ fg }) => `
      <g fill="none" stroke="${fg}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M32 10l22 12-22 12-22-12z"/>
        <path d="M10 33l22 12 22-12" opacity=".65"/>
        <path d="M10 43l22 12 22-12" opacity=".35"/>
      </g>`,
  },
  {
    id: '04-b-check',
    name: 'B с галочкой',
    idea: 'Контурная B и зелёный значок «готово» — задача закрыта.',
    glyph: ({ fg, bg }) => `
      <g fill="none" stroke="${fg}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M15 10v42h16a10.5 10.5 0 0 0 0-21H15M15 10h13a10.5 10.5 0 0 1 0 21"/>
      </g>
      <circle cx="46" cy="46" r="11" fill="${ACCENT}" stroke="${bg}" stroke-width="3.5"/>
      <path d="M41 46.2l3.4 3.4 6.6-7" fill="none" stroke="${bg}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  {
    id: '05-grid',
    name: 'Сетка',
    idea: 'Четыре плитки — модули проекта; одна «закрыта» и залита.',
    glyph: ({ fg }) => `
      <rect x="12" y="12" width="18" height="18" rx="5" fill="${fg}"/>
      <rect x="35.5" y="14.5" width="13" height="13" rx="3.5" fill="none" stroke="${fg}" stroke-width="5" opacity=".55"/>
      <rect x="14.5" y="37.5" width="13" height="13" rx="3.5" fill="none" stroke="${fg}" stroke-width="5" opacity=".55"/>
      <rect x="35.5" y="37.5" width="13" height="13" rx="3.5" fill="none" stroke="${fg}" stroke-width="5" opacity=".55"/>`,
  },
  {
    id: '06-lower-b',
    name: 'b-прогресс',
    idea: 'Строчная геометричная b: чаша — кольцо прогресса, заполненное на ¾.',
    glyph: ({ fg }) => `
      <rect x="13" y="9" width="7.5" height="46" rx="3.75" fill="${fg}"/>
      <circle cx="33.5" cy="40" r="11.5" fill="none" stroke="${fg}" stroke-width="7.5" opacity=".25"/>
      <path d="M33.5 28.5a11.5 11.5 0 1 1 -11.5 11.5" fill="none" stroke="${fg}" stroke-width="7.5" stroke-linecap="round"/>`,
  },
  {
    id: '07-cards',
    name: 'Стопка карточек',
    idea: 'Карточка задачи поверх стопки: цветная полоска статуса и строки текста.',
    glyph: ({ fg, bg }) => `
      <rect x="18" y="10" width="36" height="34" rx="7" fill="${fg}" opacity=".35"/>
      <rect x="10" y="19" width="38" height="35" rx="7" fill="${fg}"/>
      <rect x="15" y="26" width="4.5" height="21" rx="2.25" fill="${ACCENT}"/>
      <rect x="24" y="27" width="18" height="4.5" rx="2.25" fill="${bg}"/>
      <rect x="24" y="35" width="12" height="4.5" rx="2.25" fill="${bg}" opacity=".55"/>`,
  },
  {
    id: '08-steps',
    name: 'Ступени',
    idea: 'Три ступени-задачи и точка наверху — рост, движение к цели.',
    glyph: ({ fg }) => `
      <rect x="10" y="40" width="14" height="13" rx="4" fill="${fg}" opacity=".45"/>
      <rect x="25" y="29" width="14" height="24" rx="4" fill="${fg}" opacity=".7"/>
      <rect x="40" y="18" width="14" height="35" rx="4" fill="${fg}"/>
      <circle cx="47" cy="10" r="4" fill="${ACCENT}"/>`,
  },

  // ── Набор 2 ───────────────────────────────────────────────
  {
    id: '09-b-black',
    name: 'B на чёрном',
    idea: 'B из блоков на чёрной плитке, как остальные: блоки светлее и контрастнее, чем у №2.',
    glyph: ({ fg }) => `
      <rect x="14" y="12" width="9" height="40" rx="3" fill="${fg}"/>
      <path d="M26 12h12a9 9 0 0 1 0 18H26z" fill="${fg}" opacity=".85"/>
      <path d="M26 34h14a9 9 0 0 1 0 18H26z" fill="${fg}" opacity=".65"/>`,
  },
  {
    id: '09b-b-black-gradient',
    name: 'B на чёрном + градиент',
    idea: 'Чёрная плитка, а сам знак залит фиолетово-бирюзовым градиентом — цвет только в знаке.',
    glyph: () => `
      <defs>
        <linearGradient id="bgrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22d3ee"/>
        </linearGradient>
      </defs>
      <g fill="url(#bgrad)">
        <rect x="14" y="12" width="9" height="40" rx="3"/>
        <path d="M26 12h12a9 9 0 0 1 0 18H26z" opacity=".9"/>
        <path d="M26 34h14a9 9 0 0 1 0 18H26z" opacity=".75"/>
      </g>`,
  },
  {
    id: '10-petals',
    name: 'Лепестки статусов',
    idea: 'Четыре лепестка — четыре цвета статусов (срочно, в работе, проверка, готово).',
    glyph: () => {
      const leaf = 'M30 30H21a9 9 0 0 1-9-9a9 9 0 0 1 9-9a9 9 0 0 1 9 9z'
      const colors = ['#f43f5e', '#f59e0b', '#38bdf8', '#34d399']
      return colors
        .map((c, i) => `<path d="${leaf}" fill="${c}" transform="rotate(${i * 90} 32 32)"/>`)
        .join('')
    },
  },
  {
    id: '11-checkbox',
    name: 'Чекбокс',
    idea: 'Галочка «вырывается» из рамки — задача сделана и закрыта.',
    glyph: ({ fg }) => `
      <path d="M39 13H22a8 8 0 0 0-8 8v21a8 8 0 0 0 8 8h21a8 8 0 0 0 8-8V31" fill="none" stroke="${fg}" stroke-width="5.5" stroke-linecap="round" opacity=".9"/>
      <path d="M23 30l8.5 8.5L53 15" fill="none" stroke="${ACCENT}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  {
    id: '12-summit',
    name: 'Вершина',
    idea: 'Гора с флагом на пике — проект доведён до цели.',
    glyph: ({ fg }) => `
      <path d="M7 52L26 23l8 12 6-8 17 25z" fill="${fg}" stroke="${fg}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M26 23V9" stroke="${fg}" stroke-width="3" stroke-linecap="round"/>
      <path d="M27 9l11 4-11 4z" fill="${ACCENT}"/>`,
  },
  {
    id: '13-kanban',
    name: 'Канбан-окно',
    idea: 'Миниатюра самой программы: окно с колонками и карточками задач.',
    glyph: ({ fg }) => `
      <rect x="8" y="10" width="48" height="44" rx="9" fill="none" stroke="${fg}" stroke-width="4"/>
      <rect x="14" y="19" width="10" height="9" rx="2.5" fill="${fg}"/>
      <rect x="14" y="31" width="10" height="9" rx="2.5" fill="${fg}" opacity=".6"/>
      <rect x="14" y="43" width="10" height="5" rx="2.5" fill="${fg}" opacity=".35"/>
      <rect x="27" y="19" width="10" height="9" rx="2.5" fill="${fg}" opacity=".6"/>
      <rect x="27" y="31" width="10" height="9" rx="2.5" fill="${fg}" opacity=".35"/>
      <rect x="40" y="19" width="10" height="9" rx="2.5" fill="${ACCENT}"/>`,
  },
  {
    id: '14-pixel-b',
    name: 'Пиксель-B',
    idea: 'B из модулей-точек: проект собирается из маленьких задач. Последняя — зелёная.',
    glyph: ({ fg }) => {
      const map = ['1110', '1001', '1110', '1001', '111A']
      return map
        .flatMap((row, y) =>
          [...row].map((c, x) =>
            c === '0'
              ? ''
              : `<rect x="${13 + x * 10}" y="${8 + y * 10}" width="8" height="8" rx="2.4" fill="${c === 'A' ? ACCENT : fg}"/>`,
          ),
        )
        .join('')
    },
  },
  {
    id: '15-forward',
    name: 'Вперёд',
    idea: 'Кольцо прогресса и стрелка вверх-вправо — движение и рост.',
    glyph: ({ fg }) => `
      <circle cx="32" cy="32" r="21" fill="none" stroke="${fg}" stroke-width="5" opacity=".22"/>
      <path d="M32 11a21 21 0 1 1-21 21" fill="none" stroke="${fg}" stroke-width="5" stroke-linecap="round"/>
      <path d="M24 40l16-16M28.5 24H40v11.5" fill="none" stroke="${ACCENT}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  {
    id: '16-timeline',
    name: 'Таймлайн',
    idea: 'Полосы задач на шкале времени (как диаграмма Ганта) и линия «сегодня».',
    glyph: ({ fg }) => `
      <rect x="9" y="13" width="24" height="7" rx="3.5" fill="${fg}" opacity=".45"/>
      <rect x="19" y="24" width="26" height="7" rx="3.5" fill="${fg}"/>
      <rect x="29" y="35" width="26" height="7" rx="3.5" fill="${ACCENT}"/>
      <rect x="13" y="46" width="22" height="7" rx="3.5" fill="${fg}" opacity=".7"/>
      <path d="M38 8v48" stroke="${fg}" stroke-width="2" stroke-dasharray="3 3" opacity=".5"/>`,
  },
]

let uid = 0
/** Иконка приложения: плитка + глиф. */
function icon(logo, { size = 256, dark = true, tile = true } = {}) {
  const gid = `t${uid++}`
  const colored = Boolean(logo.tile) && tile
  const fg = dark || colored ? '#fff' : '#0a0a0a'
  const tileBg = dark ? '#0e0e12' : '#f4f4f5'
  const tileFill = dark || colored ? `url(#${gid})` : tileBg
  const grad = colored
    ? `<linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${logo.tile[0]}"/><stop offset="1" stop-color="${logo.tile[1]}"/>
    </linearGradient>`
    : `<radialGradient id="${gid}" cx="28%" cy="18%" r="95%">
      <stop offset="0" stop-color="#26262c"/><stop offset=".55" stop-color="#0e0e12"/><stop offset="1" stop-color="#000"/>
    </radialGradient>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <defs>${grad}</defs>
  ${
    tile
      ? `<rect width="64" height="64" rx="14.5" fill="${tileFill}"/>
  <rect x=".5" y=".5" width="63" height="63" rx="14" fill="none" stroke="${dark ? '#fff' : '#000'}" stroke-opacity=".09"/>
  <g transform="translate(6.4 6.4) scale(.8)">${logo.glyph({ fg, bg: tileBg })}</g>`
      : logo.glyph({ fg: dark ? '#fff' : '#0a0a0a', bg: '#000' })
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
    <div class="wordmark">${icon(l, { size: 28, tile: false })}<b>Bekmrz</b><i>Board</i></div>
    <h2><span>${i + 1}</span>${l.name}</h2>
    <p>${l.idea}</p>
  </article>`
const set1 = LOGOS.slice(0, 8).map((l, i) => card(l, i)).join('')
const set2 = LOGOS.slice(8).map((l, i) => card(l, i + 8)).join('')

writeFileSync(
  join(OUT, 'index.html'),
  `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Bekmrz Board — логотип</title>
<style>
  *{box-sizing:border-box} body{margin:0;background:#000;color:#fff;font:14px/1.45 'Segoe UI Variable','Segoe UI',-apple-system,system-ui,sans-serif;padding:32px 36px}
  h1{font-size:22px;font-weight:600;margin:0 0 4px;letter-spacing:-.01em} .sub{color:#ffffff80;margin:0 0 24px}
  .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}
  article{background:#0b0b0d;border:1px solid #ffffff14;border-radius:22px;padding:18px}
  .hero{display:flex;justify-content:center;padding:4px 0 12px} .hero svg{filter:drop-shadow(0 18px 30px #0009)}
  .sizes{display:flex;align-items:center;justify-content:center;gap:14px;padding:10px 0 12px;border-top:1px solid #ffffff0f}
  .light{background:#fff;border-radius:14px;padding:6px;display:flex}
  .wordmark{display:flex;align-items:center;gap:8px;justify-content:center;padding:10px 0;border-top:1px solid #ffffff0f;font-size:17px}
  .wordmark b{font-weight:650;letter-spacing:-.02em} .wordmark i{font-style:normal;color:#ffffff73;font-weight:450;margin-left:-3px}
  h2{font-size:15px;margin:8px 0 4px;font-weight:600;display:flex;gap:8px;align-items:center}
  h2 span{display:inline-flex;width:22px;height:22px;border-radius:7px;background:#fff;color:#000;font-size:12px;align-items:center;justify-content:center}
  p{margin:0;color:#ffffff8c;font-size:13px}
  h3{font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.08em;color:#ffffff66;margin:26px 0 12px}
</style></head><body>
<h1>Bekmrz Board — варианты логотипа</h1>
<p class="sub">Иконка программы · размеры 64 / 32 / 16 px · на светлом фоне · со словесным знаком</p>
<h3>Набор 2 — новые</h3>
<div class="grid">${set2}</div>
<h3>Набор 1</h3>
<div class="grid">${set1}</div>
</body></html>`,
)
console.log(`✓ ${LOGOS.length} вариантов → ${OUT}`)
