/* Набор минималистичных SVG-иконок (stroke-стиль, как в iOS). */
type P = { className?: string }

const base = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  viewBox: '0 0 24 24',
}

export const IconPlus = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)

export const IconClose = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
)

export const IconUser = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M20 21a8 8 0 0 0-16 0" />
    <circle cx="12" cy="7" r="4" />
  </svg>
)

export const IconCalendar = (p: P) => (
  <svg {...base} className={p.className}>
    <rect x="3" y="4" width="18" height="18" rx="3" />
    <path d="M16 2v4M8 2v4M3 10h18" />
  </svg>
)

export const IconTrash = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14" />
  </svg>
)

export const IconChart = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M4 5v14a1 1 0 0 0 1 1h15" />
    <path d="M8 16l3-4 3 2 4-6" />
  </svg>
)

export const IconRefresh = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
    <path d="M21 3v5h-5" />
  </svg>
)

export const IconLayers = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M12 3l9 5-9 5-9-5 9-5z" />
    <path d="M3 13l9 5 9-5M3 8l9 5 9-5" opacity="0.55" />
  </svg>
)

export const IconPencil = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
  </svg>
)

export const IconArrowLeft = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M19 12H5M12 19l-7-7 7-7" />
  </svg>
)

export const IconColumns = (p: P) => (
  <svg {...base} className={p.className}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16M15 4v16" />
  </svg>
)

export const IconImage = (p: P) => (
  <svg {...base} className={p.className}>
    <rect x="3" y="3" width="18" height="18" rx="3" />
    <circle cx="9" cy="9" r="1.6" />
    <path d="M21 15l-5-5L5 21" />
  </svg>
)

export const IconChevron = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M9 18l6-6-6-6" />
  </svg>
)

export const IconStar = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 18.8 6.2 21.9l1.1-6.5L2.6 9.8l6.5-.9L12 3z" />
  </svg>
)

export const IconBell = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.7 21a2 2 0 0 1-3.4 0" />
  </svg>
)

export const IconClock = (p: P) => (
  <svg {...base} className={p.className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
)

export const IconPalette = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M12 3a9 9 0 1 0 0 18c1.7 0 2.5-1.2 2.5-2.3 0-1.4-1.2-1.8-1.2-2.9 0-.8.6-1.3 1.4-1.3H16a5 5 0 0 0 5-5c0-3.6-4-6.5-9-6.5z" />
    <circle cx="7.5" cy="12" r="1" fill="currentColor" stroke="none" />
    <circle cx="10" cy="8" r="1" fill="currentColor" stroke="none" />
    <circle cx="14" cy="8" r="1" fill="currentColor" stroke="none" />
  </svg>
)

export const IconCheck = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M20 6L9 17l-5-5" />
  </svg>
)

export const IconLogout = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="M16 17l5-5-5-5M21 12H9" />
  </svg>
)

export const IconBox = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" />
    <path d="M3 8l9 5 9-5M12 13v8" opacity="0.6" />
  </svg>
)

export const IconLink = (p: P) => (
  <svg {...base} className={p.className}>
    <path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1" />
    <path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1" />
  </svg>
)
