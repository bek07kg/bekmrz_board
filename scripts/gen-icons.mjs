// Генерация PNG-иконок PWA из фирменного глифа «слои» (как IconLayers).
// Запуск: node scripts/gen-icons.mjs  → пишет иконки в public/.
import sharp from 'sharp'

const OUT = 'public'

// Глиф в координатах 24×24 (совпадает с IconLayers из UI)
const glyph = `
  <g fill="none" stroke="#ffffff" stroke-width="1.7"
     stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3l9 5-9 5-9-5 9-5z"/>
    <path d="M3 13l9 5 9-5M3 8l9 5 9-5" opacity="0.6"/>
  </g>`

/** SVG иконки заданного размера. rounded — скруглить плитку; scale — доля глифа. */
function svg({ size, rounded, scale }) {
  const r = rounded ? size * 0.22 : 0
  const g = size * scale
  const off = (size - g) / 2
  const s = g / 24
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <defs>
      <radialGradient id="bg" cx="30%" cy="22%" r="90%">
        <stop offset="0%" stop-color="#1a1a20"/>
        <stop offset="55%" stop-color="#0b0b0f"/>
        <stop offset="100%" stop-color="#000000"/>
      </radialGradient>
    </defs>
    <rect width="${size}" height="${size}" rx="${r}" ry="${r}" fill="url(#bg)"/>
    <g transform="translate(${off},${off}) scale(${s})">${glyph}</g>
  </svg>`
}

async function png(name, cfg) {
  await sharp(Buffer.from(svg(cfg))).png().toFile(`${OUT}/${name}`)
  console.log('✓', name)
}

await png('pwa-192x192.png', { size: 192, rounded: true, scale: 0.62 })
await png('pwa-512x512.png', { size: 512, rounded: true, scale: 0.62 })
// maskable — фон на всю площадь, глиф в «безопасной зоне» (по центру, мельче)
await png('maskable-512x512.png', { size: 512, rounded: false, scale: 0.5 })
await png('apple-touch-icon.png', { size: 180, rounded: false, scale: 0.6 })
