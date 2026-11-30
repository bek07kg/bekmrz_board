/**
 * Логотип Spider. По умолчанию — паук «Строгий · мощный» (design/logo-spider-12, 12 лап).
 * Если пользователь выбрал свой значок («Данные» → «Значок программы») — показываем его.
 * Иконки программы для установщика: npm run icons.
 */
import { useAppIcon } from '../lib/appIcon'
import spiderIcon from '../assets/spider-icon.svg'

/** Иконка программы (плитка). */
export function LogoIcon({ size = 44 }: { size?: number }) {
  const custom = useAppIcon()
  return (
    <img
      src={custom ?? spiderIcon}
      width={size}
      height={size}
      alt="Spider"
      draggable={false}
      className="shrink-0 object-cover"
      style={{ borderRadius: size * 0.225 }}
    />
  )
}

/** Стандартная иконка (без учёта своего значка) — для превью «вернуть паука». */
export function DefaultLogoIcon({ size = 44 }: { size?: number }) {
  return <img src={spiderIcon} width={size} height={size} alt="" draggable={false} style={{ borderRadius: size * 0.225 }} />
}
