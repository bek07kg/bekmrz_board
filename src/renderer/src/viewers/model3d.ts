/**
 * 3D-модели (glb/gltf/obj/stl/fbx/ply/3mf) на three.js: загрузка, сцена со светом, орбитальная камера, снимок для превью.
 * Модуль грузится лениво — three попадает в отдельный кусок сборки.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js'

export interface ModelStats {
  meshes: number
  triangles: number
  vertices: number
}

export interface LoadedModel {
  object: THREE.Object3D
  animations: THREE.AnimationClip[]
  stats: ModelStats
}

const defaultMaterial = (vertexColors = false) =>
  new THREE.MeshStandardMaterial({
    color: vertexColors ? 0xffffff : 0xc9c3e6,
    metalness: 0.05,
    roughness: 0.55,
    side: THREE.DoubleSide,
    vertexColors,
  })

function explainGltfError(e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e)
  if (/draco/i.test(msg)) return new Error('Модель сжата Draco — такой формат внутри программы пока не открывается.')
  if (/meshopt|EXT_meshopt/i.test(msg)) return new Error('Модель сжата meshopt — такой формат внутри программы пока не открывается.')
  if (/ktx|basis/i.test(msg)) return new Error('Текстуры в формате KTX2/Basis не поддерживаются.')
  if (/fetch|load|uri|url/i.test(msg))
    return new Error('Модель .gltf ссылается на внешние файлы (.bin, текстуры). Прикрепите модель одним файлом .glb.')
  return new Error(msg)
}

export async function loadModel(buf: ArrayBuffer, ext: string): Promise<LoadedModel> {
  let object: THREE.Object3D
  let animations: THREE.AnimationClip[] = []
  const e = ext.toLowerCase()
  if (e === 'glb' || e === 'gltf') {
    try {
      const data = e === 'gltf' ? new TextDecoder().decode(buf) : buf.slice(0)
      const gltf = await new GLTFLoader().parseAsync(data, '')
      object = gltf.scene
      animations = gltf.animations
    } catch (err) {
      throw explainGltfError(err)
    }
  } else if (e === 'obj') {
    object = new OBJLoader().parse(new TextDecoder().decode(buf))
    object.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && (!m.material || (m.material as THREE.Material).type === 'MeshPhongMaterial')) {
        const old = m.material as THREE.MeshPhongMaterial
        const hasColor = !!m.geometry.getAttribute('color')
        const mat = defaultMaterial(hasColor)
        if (old?.color && old.name) mat.color.copy(old.color)
        old?.dispose?.()
        m.material = mat
      }
    })
  } else if (e === 'stl') {
    const geo = new STLLoader().parse(buf.slice(0))
    if (!geo.getAttribute('normal')) geo.computeVertexNormals()
    object = new THREE.Mesh(geo, defaultMaterial(!!geo.getAttribute('color')))
  } else if (e === 'ply') {
    const geo = new PLYLoader().parse(buf.slice(0))
    const colors = !!geo.getAttribute('color')
    if (geo.index) {
      if (!geo.getAttribute('normal')) geo.computeVertexNormals()
      object = new THREE.Mesh(geo, defaultMaterial(colors))
    } else {
      object = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.01, sizeAttenuation: true, vertexColors: colors, color: colors ? 0xffffff : 0xc9c3e6 }))
    }
  } else if (e === 'fbx') {
    const group = new FBXLoader().parse(buf.slice(0), '')
    object = group
    animations = group.animations ?? []
  } else if (e === '3mf') {
    object = new ThreeMFLoader().parse(buf.slice(0))
  } else {
    throw new Error(`Формат .${ext} не поддерживается`)
  }

  const stats: ModelStats = { meshes: 0, triangles: 0, vertices: 0 }
  object.traverse((o) => {
    const m = o as THREE.Mesh
    if (!(m.isMesh || (o as THREE.Points).isPoints)) return
    stats.meshes++
    const g = m.geometry
    const pos = g?.getAttribute('position')
    if (!pos) return
    stats.vertices += pos.count
    if (m.isMesh) stats.triangles += Math.floor((g.index ? g.index.count : pos.count) / 3)
  })
  if (!stats.vertices) throw new Error('В файле нет геометрии.')
  return { object, animations, stats }
}

/** Сцена с моделью: свет, окружение, камера, (опционально) управление мышью. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000)
  private controls: OrbitControls | null = null
  private grid: THREE.GridHelper | null = null
  private model: LoadedModel | null = null
  private mixer: THREE.AnimationMixer | null = null
  private clock = new THREE.Clock()
  private raf = 0
  private envTarget: THREE.WebGLRenderTarget | null = null
  private home: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null

  constructor(canvas: HTMLCanvasElement, interactive: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !interactive })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04)
    this.scene.environment = this.envTarget.texture
    pmrem.dispose()

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2633, 0.9))
    const key = new THREE.DirectionalLight(0xffffff, 1.6)
    key.position.set(3, 5, 4)
    this.scene.add(key)
    const rim = new THREE.DirectionalLight(0xb9a8ff, 0.6)
    rim.position.set(-4, 2, -3)
    this.scene.add(rim)

    if (interactive) {
      this.controls = new OrbitControls(this.camera, canvas)
      this.controls.enableDamping = true
      this.controls.dampingFactor = 0.08
      this.controls.screenSpacePanning = true
    }
  }

  setModel(model: LoadedModel): void {
    this.model = model
    const obj = model.object
    this.scene.add(obj)
    // центр модели — в начало координат, низ — на «пол»
    const box = new THREE.Box3().setFromObject(obj)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    obj.position.sub(center)
    obj.position.y += size.y / 2
    const maxDim = Math.max(size.x, size.y, size.z) || 1

    // точки облака — размер от масштаба модели
    obj.traverse((o) => {
      const p = o as THREE.Points
      if (p.isPoints) (p.material as THREE.PointsMaterial).size = maxDim / 400
    })

    this.grid = new THREE.GridHelper(maxDim * 3, 24, 0x5b4f8a, 0x2a2638)
    const gm = this.grid.material as THREE.Material
    gm.transparent = true
    gm.opacity = 0.5
    this.scene.add(this.grid)

    const fov = (this.camera.fov * Math.PI) / 180
    const dist = (maxDim / 2 / Math.tan(fov / 2)) * 1.45
    const target = new THREE.Vector3(0, size.y / 2, 0)
    const pos = new THREE.Vector3(dist * 0.62, size.y / 2 + dist * 0.38, dist * 0.78)
    this.camera.near = Math.max(dist / 1000, 0.0005)
    this.camera.far = dist * 100
    this.camera.updateProjectionMatrix()
    this.home = { pos, target }
    this.resetView()

    if (model.animations.length) {
      this.mixer = new THREE.AnimationMixer(obj)
      this.mixer.clipAction(model.animations[0]).play()
    }
  }

  resetView(): void {
    if (!this.home) return
    this.camera.position.copy(this.home.pos)
    this.camera.lookAt(this.home.target)
    if (this.controls) {
      this.controls.target.copy(this.home.target)
      this.controls.update()
    }
  }

  setGrid(on: boolean): void {
    if (this.grid) this.grid.visible = on
  }

  setWireframe(on: boolean): void {
    this.model?.object.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        ;(mat as THREE.MeshStandardMaterial).wireframe = on
      }
    })
  }

  setAnimation(on: boolean): void {
    if (!this.mixer) return
    this.mixer.timeScale = on ? 1 : 0
  }

  setAutoRotate(on: boolean): void {
    if (!this.controls) return
    this.controls.autoRotate = on
    this.controls.autoRotateSpeed = 1.2
  }

  resize(w: number, h: number): void {
    if (w <= 0 || h <= 0) return
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  renderOnce(): void {
    this.renderer.render(this.scene, this.camera)
  }

  start(): void {
    const loop = () => {
      this.raf = requestAnimationFrame(loop)
      const dt = this.clock.getDelta()
      this.mixer?.update(dt)
      this.controls?.update()
      this.renderer.render(this.scene, this.camera)
    }
    loop()
  }

  dispose(): void {
    cancelAnimationFrame(this.raf)
    this.controls?.dispose()
    this.mixer?.stopAllAction()
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh
      m.geometry?.dispose?.()
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : []
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose()
        mat.dispose()
      }
    })
    this.envTarget?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

/** Снимок модели для превью (data-URL). Контекст WebGL сразу освобождается. */
export async function modelSnapshot(buf: ArrayBuffer, ext: string, w = 480, h = 360): Promise<{ src: string; stats: ModelStats }> {
  const model = await loadModel(buf, ext)
  const canvas = document.createElement('canvas')
  const stage = new Stage(canvas, false)
  try {
    stage.renderer.setPixelRatio(1)
    stage.resize(w, h)
    stage.setModel(model)
    stage.setGrid(false)
    stage.renderOnce()
    return { src: canvas.toDataURL('image/png'), stats: model.stats }
  } finally {
    stage.dispose()
  }
}
