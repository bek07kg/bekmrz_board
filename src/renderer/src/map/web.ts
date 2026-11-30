/**
 * Геометрия паутины. Общие константы: по ним рисуется фон (SpiderWeb)
 * и раскладывает узлы «Упорядочить» (layout.ts) — узлы ложатся точно на кольца.
 */

/** Радиус первого (самого внутреннего) кольца ловчей спирали. */
export const WEB_HUB = 150
/** Шаг между кольцами. */
export const WEB_STEP = 100
/** Каждое N-е кольцо — «главное» (ярче), на главных кольцах стоят узлы. */
export const WEB_MAIN_EVERY = 3
/** Докуда тянется паутина. */
export const WEB_RADIUS = 2500
/** Количество радиальных нитей. */
export const WEB_SPOKES = 18

/** Радиус n-го главного кольца (n = 0, 1, 2…): 450, 750, 1050… */
export const webRing = (n: number) => WEB_HUB + WEB_STEP * WEB_MAIN_EVERY * (n + 1)

const TAU = Math.PI * 2

/** Детерминированный ГПСЧ — паутина одинаковая при каждом запуске. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const f = (n: number) => Math.round(n * 10) / 10

export interface WebGeometry {
  radials: string
  mainRings: string
  minorRings: string
  drops: { x: number; y: number; r: number; o: number }[]
}

let cached: WebGeometry | null = null

/** Строит пути паутины один раз (центр — 0,0). */
export function webGeometry(): WebGeometry {
  if (cached) return cached
  const rnd = mulberry32(20241128)
  const R = WEB_RADIUS
  const N = WEB_SPOKES

  // радиальные нити — с лёгкой неровностью углов, как у настоящей паутины
  const spokes = Array.from({ length: N }, (_, i) => -Math.PI / 2 + ((i + (rnd() - 0.5) * 0.32) * TAU) / N)
  let radials = ''
  for (const a of spokes) {
    const len = R * (0.94 + rnd() * 0.06)
    radials += `M${f(Math.cos(a) * 40)} ${f(Math.sin(a) * 40)}L${f(Math.cos(a) * len)} ${f(Math.sin(a) * len)}`
  }

  // кольца: отрезки между соседними радиусами слегка провисают к центру
  let mainRings = ''
  let minorRings = ''
  const drops: WebGeometry['drops'] = []
  for (let k = 0; WEB_HUB + k * WEB_STEP <= R - 80; k++) {
    const r = WEB_HUB + k * WEB_STEP
    const isMain = k > 0 && k % WEB_MAIN_EVERY === 0
    const jitter = isMain ? 0.004 : 0.018
    const pts = spokes.map((a) => {
      const rr = r * (1 + (rnd() - 0.5) * 2 * jitter)
      return [Math.cos(a) * rr, Math.sin(a) * rr] as const
    })
    let d = `M${f(pts[0][0])} ${f(pts[0][1])}`
    for (let i = 0; i < N; i++) {
      const p = pts[i]
      const q = pts[(i + 1) % N]
      const sag = 1 - (0.045 + rnd() * 0.02)
      const cx = ((p[0] + q[0]) / 2) * sag
      const cy = ((p[1] + q[1]) / 2) * sag
      d += `Q${f(cx)} ${f(cy)} ${f(q[0])} ${f(q[1])}`
      // роса на некоторых пересечениях
      if (rnd() < (isMain ? 0.3 : 0.07)) {
        const fade = 1 - r / R
        drops.push({ x: f(p[0]), y: f(p[1]), r: f(1.6 + rnd() * 1.6), o: f((0.2 + rnd() * 0.22) * fade * 100) / 100 })
      }
    }
    if (isMain) mainRings += d
    else minorRings += d
  }

  cached = { radials, mainRings, minorRings, drops }
  return cached
}
