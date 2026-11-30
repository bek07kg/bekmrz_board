/** Дизайн: Photoshop (.psd/.psb) — итоговая картинка и слои; Figma/Sketch/XD — встроенное превью и артборды. */
import { useEffect, useState } from 'react'
import { Eye, EyeOff, Folder, Layers } from 'lucide-react'
import { extOf, plural } from '../formats'
import { fetchBytes } from '../load'
import type { ViewProps } from '../store'
import { ErrorNote, Loading, ToolBtn, ToolNote, useAsync, ZoomImage } from '../ui'

export default function DesignView({ file, kind }: ViewProps) {
  return kind === 'psd' ? <PsdView url={file.url} name={file.name} /> : <ContainerView url={file.url} name={file.name} />
}

function PsdView({ url, name }: { url: string; name: string }) {
  const st = useAsync(async () => {
    const [design, buf] = await Promise.all([import('../design'), fetchBytes(url)])
    const info = await design.readPsdFile(buf, true)
    const src = info.canvas ? await design.canvasToUrl(info.canvas) : null
    return { ...info, src }
  }, [url])
  const [side, setSide] = useState(false)

  useEffect(() => {
    if (st.status !== 'ok' || !st.data.src) return
    const src = st.data.src
    return () => URL.revokeObjectURL(src)
  }, [st])

  if (st.status === 'loading') return <Loading text="Читаю файл Photoshop…" />
  if (st.status === 'error') return <ErrorNote text={`Не удалось прочитать PSD: ${st.error}`} />
  const d = st.data
  if (!d.src) {
    return (
      <ErrorNote text="В файле нет сведённой картинки (в Photoshop выключена «Максимальная совместимость»). Откройте его в Photoshop." />
    )
  }
  return (
    <div className="flex h-full min-h-0 w-full gap-3">
      <div className="min-w-0 flex-1">
        <ZoomImage
          src={d.src}
          alt={name}
          extraTools={
            <>
              <ToolNote>
                {d.width} × {d.height} · {plural(d.layerCount, 'слой', 'слоя', 'слоёв')}
              </ToolNote>
              {d.thumbOnly && <ToolNote>Только миниатюра из файла</ToolNote>}
              {d.layers.length > 0 && (
                <ToolBtn onClick={() => setSide((s) => !s)} title="Список слоёв" active={side}>
                  <Layers size={15} />
                </ToolBtn>
              )}
            </>
          }
        />
      </div>
      {side && (
        <aside className="fv-side selectable">
          <div className="fv-side-title">Слои</div>
          {d.layers.map((l, i) => (
            <div key={i} className={`fv-layer ${l.hidden ? 'is-hidden' : ''}`} style={{ paddingLeft: 10 + l.depth * 14 }}>
              {l.group ? <Folder size={12} /> : l.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
              <span className="truncate">{l.name}</span>
            </div>
          ))}
          {d.layerCount > d.layers.length && <div className="fv-more">…и ещё {d.layerCount - d.layers.length}</div>}
        </aside>
      )}
    </div>
  )
}

const APP_NAME: Record<string, string> = { fig: 'Figma', sketch: 'Sketch', xd: 'Adobe XD' }

function ContainerView({ url, name }: { url: string; name: string }) {
  const ext = extOf(name)
  const st = useAsync(async () => {
    const [design, buf] = await Promise.all([import('../design'), fetchBytes(url)])
    return design.readDesignFile(buf)
  }, [url])
  const [side, setSide] = useState(true)

  useEffect(() => {
    if (st.status !== 'ok' || !st.data.preview) return
    const src = st.data.preview
    return () => URL.revokeObjectURL(src)
  }, [st])

  if (st.status === 'loading') return <Loading />
  if (st.status === 'error') return <ErrorNote text={`Не удалось прочитать файл: ${st.error}`} />
  const d = st.data
  const app = APP_NAME[ext] ?? 'программе дизайна'
  if (!d.preview) {
    return (
      <ErrorNote
        text={
          d.zip
            ? `Внутри файла нет картинки-превью. Полностью макет открывается в ${app}.`
            : ext === 'fig'
              ? 'Это .fig старого формата — внутри нет картинки-превью. Откройте его в Figma (Файл → Импорт) или прикрепите ссылку на макет — она покажется прямо в программе.'
              : `Файл не похож на архив ${app} — показать превью нельзя.`
        }
      />
    )
  }
  const boards = d.pages.reduce((s, p) => s + p.artboards.length, 0)
  return (
    <div className="flex h-full min-h-0 w-full gap-3">
      <div className="min-w-0 flex-1">
        <ZoomImage
          src={d.preview}
          alt={name}
          extraTools={
            <>
              <ToolNote>
                Превью из файла{d.title ? ` «${d.title}»` : ''} · полный макет — в {app}
              </ToolNote>
              {d.pages.length > 0 && (
                <ToolBtn onClick={() => setSide((s) => !s)} title="Страницы и артборды" active={side}>
                  <Layers size={15} />
                </ToolBtn>
              )}
            </>
          }
        />
      </div>
      {side && d.pages.length > 0 && (
        <aside className="fv-side selectable">
          <div className="fv-side-title">
            {plural(d.pages.length, 'страница', 'страницы', 'страниц')}
            {boards ? ` · ${plural(boards, 'артборд', 'артборда', 'артбордов')}` : ''}
          </div>
          {d.pages.map((p, i) => (
            <div key={i} className="mb-2">
              <div className="fv-layer font-medium text-white/80">
                <Folder size={12} />
                <span className="truncate">{p.name}</span>
              </div>
              {p.artboards.map((a, k) => (
                <div key={k} className="fv-layer" style={{ paddingLeft: 26 }}>
                  <span className="truncate">{a}</span>
                </div>
              ))}
            </div>
          ))}
        </aside>
      )}
    </div>
  )
}
