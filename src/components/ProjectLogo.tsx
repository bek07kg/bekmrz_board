interface Props {
  logo: string | null
  title: string
  color: string
  size?: number
}

/** Логотип проекта: загруженная картинка или цветной кружок с первой буквой. */
export function ProjectLogo({ logo, title, color, size = 40 }: Props) {
  const style = { width: size, height: size, borderRadius: size * 0.28 }

  if (logo) {
    return (
      <img
        src={logo}
        alt={title}
        style={{ ...style, objectFit: 'cover' }}
        className="shrink-0 border border-white/10"
      />
    )
  }

  return (
    <div
      className="grid shrink-0 place-items-center font-bold text-white"
      style={{
        ...style,
        background: `linear-gradient(135deg, ${color}dd, ${color}88)`,
        fontSize: size * 0.42,
      }}
    >
      {(title.trim()[0] ?? '?').toUpperCase()}
    </div>
  )
}
