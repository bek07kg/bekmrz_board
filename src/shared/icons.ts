/**
 * Значки пауков — монохромные контурные значки (рисуются в программе со свечением).
 * В базе хранится ключ (`laptop`, `film`…). Старые эмодзи по-прежнему понимаются: известные переводятся
 * в ключ (EMOJI_ICON), остальные программа показывает чёрно-белыми. Общий модуль: программа, MCP, поиск.
 */

/** Ключи значков по группам — в таком порядке они стоят в выборе. */
export const ICON_GROUPS: { label: string; keys: string[] }[] = [
  { label: 'Основное', keys: ['folder', 'layers', 'rocket', 'puzzle', 'database', 'target', 'star', 'flag', 'zap', 'flame', 'sparkles', 'lightbulb'] },
  { label: 'IT', keys: ['laptop', 'code', 'terminal', 'server', 'cpu', 'globe', 'smartphone', 'bot', 'git-branch', 'shield', 'key', 'wrench'] },
  { label: 'Медиа и 3D', keys: ['film', 'clapperboard', 'video', 'camera', 'image', 'music', 'mic', 'box', 'boxes', 'shapes', 'palette', 'pen-tool'] },
  { label: 'Работа', keys: ['briefcase', 'building', 'users', 'handshake', 'wallet', 'coins', 'chart', 'trending-up', 'shopping-cart', 'store', 'package', 'truck'] },
  { label: 'Жизнь', keys: ['book', 'library', 'graduation-cap', 'notebook', 'brain', 'heart', 'dumbbell', 'home', 'plane', 'leaf', 'coffee', 'gamepad'] },
]

export const ICON_KEYS: readonly string[] = ICON_GROUPS.flatMap((g) => g.keys)
const KEY_SET = new Set(ICON_KEYS)

/** Значки по умолчанию для ролей. */
export const DEFAULT_ROLE_ICON = { section: 'folder', project: 'rocket', module: 'puzzle', database: 'database' } as const

/** Прежние эмодзи → ключ значка. */
export const EMOJI_ICON: Record<string, string> = {
  '🗂️': 'folder',
  '🗂': 'folder',
  '📁': 'folder',
  '📂': 'folder',
  '🚀': 'rocket',
  '🧩': 'puzzle',
  '🗄️': 'database',
  '🗄': 'database',
  '💻': 'laptop',
  '🖥️': 'laptop',
  '🎬': 'clapperboard',
  '🎥': 'video',
  '📺': 'video',
  '🧊': 'box',
  '📦': 'package',
  '💼': 'briefcase',
  '🏢': 'building',
  '📚': 'library',
  '📖': 'book',
  '🎓': 'graduation-cap',
  '🏠': 'home',
  '🎯': 'target',
  '💡': 'lightbulb',
  '🛠️': 'wrench',
  '🔧': 'wrench',
  '💰': 'coins',
  '💵': 'wallet',
  '❤️': 'heart',
  '🏋️': 'dumbbell',
  '✈️': 'plane',
  '🎨': 'palette',
  '🎵': 'music',
  '🎤': 'mic',
  '📷': 'camera',
  '🖼️': 'image',
  '🧠': 'brain',
  '🌱': 'leaf',
  '🧾': 'notebook',
  '📝': 'notebook',
  '🛒': 'shopping-cart',
  '👥': 'users',
  '🤝': 'handshake',
  '📈': 'trending-up',
  '📊': 'chart',
  '⭐': 'star',
  '🔥': 'flame',
  '⚡': 'zap',
  '✨': 'sparkles',
  '🤖': 'bot',
  '🌐': 'globe',
  '📱': 'smartphone',
  '🔒': 'shield',
  '🔑': 'key',
  '🎮': 'gamepad',
  '☕': 'coffee',
  '🚚': 'truck',
  '🏪': 'store',
  '🚩': 'flag',
}

/** Ключ значка, если это значок (или известное эмодзи); иначе null. */
export function iconKey(icon: string | null | undefined): string | null {
  const v = (icon ?? '').trim()
  if (!v) return null
  if (KEY_SET.has(v)) return v
  return EMOJI_ICON[v] ?? EMOJI_ICON[v.replace(/️/g, '')] ?? null
}

/** Значок для текста (подписи в поиске, подсказки): ключи в тексте не показываем, эмодзи — оставляем. */
export const iconText = (icon: string | null | undefined): string => (icon && !iconKey(icon) ? icon : '')
