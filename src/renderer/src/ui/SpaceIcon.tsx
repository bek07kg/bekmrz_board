import {
  Bot,
  Book,
  Box,
  Boxes,
  Brain,
  Briefcase,
  Building2,
  ChartColumn,
  Clapperboard,
  Code,
  Coffee,
  Coins,
  Camera,
  Cpu,
  Database,
  Dumbbell,
  Film,
  Flag,
  Flame,
  Folder,
  Gamepad2,
  GitBranch,
  Globe,
  GraduationCap,
  Handshake,
  Heart,
  House,
  Image,
  Key,
  Laptop,
  Layers,
  Leaf,
  Library,
  Lightbulb,
  Mic,
  Music,
  Notebook,
  Package,
  Palette,
  PenTool,
  Plane,
  Puzzle,
  Rocket,
  Server,
  Shapes,
  Shield,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Target,
  Terminal,
  TrendingUp,
  Truck,
  Users,
  Video,
  Wallet,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { ICON_GROUPS, iconKey } from '@shared/icons'

/** Ключ значка → значок. Набор ключей — в src/shared/icons.ts. */
export const ICONS: Record<string, LucideIcon> = {
  folder: Folder,
  layers: Layers,
  rocket: Rocket,
  puzzle: Puzzle,
  database: Database,
  target: Target,
  star: Star,
  flag: Flag,
  zap: Zap,
  flame: Flame,
  sparkles: Sparkles,
  lightbulb: Lightbulb,
  laptop: Laptop,
  code: Code,
  terminal: Terminal,
  server: Server,
  cpu: Cpu,
  globe: Globe,
  smartphone: Smartphone,
  bot: Bot,
  'git-branch': GitBranch,
  shield: Shield,
  key: Key,
  wrench: Wrench,
  film: Film,
  clapperboard: Clapperboard,
  video: Video,
  camera: Camera,
  image: Image,
  music: Music,
  mic: Mic,
  box: Box,
  boxes: Boxes,
  shapes: Shapes,
  palette: Palette,
  'pen-tool': PenTool,
  briefcase: Briefcase,
  building: Building2,
  users: Users,
  handshake: Handshake,
  wallet: Wallet,
  coins: Coins,
  chart: ChartColumn,
  'trending-up': TrendingUp,
  'shopping-cart': ShoppingCart,
  store: Store,
  package: Package,
  truck: Truck,
  book: Book,
  library: Library,
  'graduation-cap': GraduationCap,
  notebook: Notebook,
  brain: Brain,
  heart: Heart,
  dumbbell: Dumbbell,
  home: House,
  plane: Plane,
  leaf: Leaf,
  coffee: Coffee,
  gamepad: Gamepad2,
}

/**
 * Значок паука: монохромный контур со свечением. Неизвестное эмодзи (например, от агента) — чёрно-белое со свечением.
 * Пусто — папка.
 */
export function SpaceIcon({ icon, size = 18, className = '' }: { icon?: string | null; size?: number; className?: string }) {
  const key = iconKey(icon) ?? (icon?.trim() ? null : 'folder')
  const Icon = key ? ICONS[key] : undefined
  if (Icon) return <Icon size={size} strokeWidth={1.6} className={`sp-icon ${className}`} aria-hidden />
  return (
    <span className={`sp-emoji ${className}`} style={{ fontSize: size * 0.95 }} aria-hidden>
      {icon}
    </span>
  )
}

/** Выбор значка: группы монохромных значков. */
export function IconPicker({ value, onChange }: { value: string; onChange: (i: string) => void }) {
  const current = iconKey(value)
  return (
    <div className="space-y-2.5">
      {ICON_GROUPS.map((g) => (
        <div key={g.label}>
          <div className="mb-1 text-[11px] text-white/35">{g.label}</div>
          <div className="grid grid-cols-12 gap-1">
            {g.keys.map((k) => (
              <button
                key={k}
                type="button"
                title={k}
                onClick={() => onChange(k)}
                className={`icon-pick ${current === k ? 'is-on' : ''}`}
              >
                <SpaceIcon icon={k} size={17} />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
