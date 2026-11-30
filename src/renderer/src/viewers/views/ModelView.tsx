/** 3D-модель: вращение мышью, сброс вида, сетка, каркас, анимация. */
import { useEffect, useRef, useState } from 'react'
import { Box, Grid3x3, Pause, Play, RefreshCw, Rotate3d, RotateCcw } from 'lucide-react'
import { extOf } from '../formats'
import { fetchBytes } from '../load'
import type { LoadedModel, Stage } from '../model3d'
import type { ViewProps } from '../store'
import { ErrorNote, Loading, Pane, ToolBtn, ToolNote, useAsync } from '../ui'

type Mod = typeof import('../model3d')

export default function ModelView({ file }: ViewProps) {
  const ext = extOf(file.name) || 'glb'
  const st = useAsync(async () => {
    const [m, buf] = await Promise.all([import('../model3d'), fetchBytes(file.url)])
    const model = await m.loadModel(buf, ext)
    return { m, model }
  }, [file.url, ext])
  if (st.status === 'loading') return <Loading text="Загружаю 3D-модель…" />
  if (st.status === 'error') return <ErrorNote text={`Не удалось открыть модель: ${st.error}`} />
  return <Scene m={st.data.m} model={st.data.model} />
}

function Scene({ m, model }: { m: Mod; model: LoadedModel }) {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<Stage | null>(null)
  const [grid, setGrid] = useState(true)
  const [wire, setWire] = useState(false)
  const [anim, setAnim] = useState(true)
  const [spin, setSpin] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const h = host.current
    if (!h) return
    // свежий <canvas> на каждый запуск: dispose() гасит WebGL-контекст своего canvas,
    // и повторный запуск эффекта (StrictMode, смена модели) на старом canvas получил бы мёртвый контекст
    const c = document.createElement('canvas')
    h.appendChild(c)
    canvas.current = c
    let s: Stage
    try {
      s = new m.Stage(c, true)
    } catch (e) {
      c.remove()
      setError(e instanceof Error ? e.message : String(e))
      return
    }
    stage.current = s
    s.resize(h.clientWidth, h.clientHeight)
    s.setModel(model)
    s.start()
    const ro = new ResizeObserver(() => s.resize(h.clientWidth, h.clientHeight))
    ro.observe(h)
    return () => {
      ro.disconnect()
      s.dispose()
      c.remove()
      stage.current = null
    }
  }, [m, model])

  useEffect(() => stage.current?.setGrid(grid), [grid])
  useEffect(() => stage.current?.setWireframe(wire), [wire])
  useEffect(() => stage.current?.setAnimation(anim), [anim])
  useEffect(() => stage.current?.setAutoRotate(spin), [spin])

  if (error) return <ErrorNote text={`WebGL недоступен: ${error}`} />
  const s = model.stats
  return (
    <Pane
      tools={
        <>
          <ToolBtn onClick={() => stage.current?.resetView()} title="Сбросить вид">
            <RotateCcw size={15} />
          </ToolBtn>
          <ToolBtn onClick={() => setSpin((v) => !v)} title="Вращать автоматически" active={spin}>
            <RefreshCw size={14} />
          </ToolBtn>
          <ToolBtn onClick={() => setGrid((v) => !v)} title="Сетка" active={grid}>
            <Grid3x3 size={15} />
          </ToolBtn>
          <ToolBtn onClick={() => setWire((v) => !v)} title="Каркас" active={wire}>
            <Box size={15} />
          </ToolBtn>
          {model.animations.length > 0 && (
            <ToolBtn onClick={() => setAnim((v) => !v)} title={anim ? 'Пауза анимации' : 'Запустить анимацию'} active={anim}>
              {anim ? <Pause size={15} /> : <Play size={15} />}
            </ToolBtn>
          )}
          <ToolNote>
            {s.triangles ? `${s.triangles.toLocaleString('ru')} треуг.` : `${s.vertices.toLocaleString('ru')} точек`} ·{' '}
            {s.meshes.toLocaleString('ru')} объект.
            {model.animations.length > 0 && ` · анимаций: ${model.animations.length}`}
          </ToolNote>
          <ToolNote>
            <Rotate3d size={13} className="mr-1 inline" />
            ЛКМ — вращать, ПКМ — сдвигать, колесо — масштаб
          </ToolNote>
        </>
      }
    >
      <div ref={host} className="fv-3d">
      </div>
    </Pane>
  )
}
