import {
  AmbientLight,
  Color,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  Path,
  PerspectiveCamera,
  Scene,
  ShadowMaterial,
  Shape,
  ShapeGeometry,
  WebGLRenderer,
} from 'three'
import { outline, toShape, type ShapeName } from './shapes.ts'

/*
 * ページそのものを 1 枚の板とみなす。1 単位 = 1px、z = 0 が文字の載っている面。
 * カメラは板を真上から見て、視点だけを横にずらす（off-axis 投影）。z = 0 は画面に固定されたままなので、
 * HTML の文字と穴の位置は常に一致し、穴の内側とブロックだけが立体に見える。
 * 板の上面は透明（影だけを描く）で、色は CSS の背景がそのまま見えている。
 */

export type Rect = { x: number; y: number; w: number; h: number }
export type Hole = Rect & { id: string; shape: ShapeName }

export const DEPTH = 300
const REST = { x: -0.2, y: 0.24 } // 視点の既定のずれ（画面の幅・高さに対する割合）

export type Tone = 'white' | 'yellow'
const TONES: Record<Tone, string> = { white: '#fbfaf4', yellow: '#ffc400' }

export class Block {
  readonly group = new Group()
  // ページの座標（y は下向き）と高さ
  x = 0
  y = 0
  z = 0
  rx = 0
  ry = 0
  rz = 0
  to = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }
  private v = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }
  private mesh: Mesh<ExtrudeGeometry, MeshStandardMaterial>
  stiffness = 190
  damping = 17

  constructor(
    readonly shape: ShapeName,
    tone: Tone,
    public thickness: number,
  ) {
    this.mesh = new Mesh(
      new ExtrudeGeometry(),
      new MeshStandardMaterial({ color: TONES[tone], roughness: 0.42 }),
    )
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.group.add(this.mesh)
  }

  size(w: number, h: number, clearance: number) {
    const bevel = Math.min(5, w * 0.035)
    this.mesh.geometry.dispose()
    this.mesh.geometry = new ExtrudeGeometry(
      toShape(outline(this.shape, 0, 0, w, h, clearance + bevel)),
      {
        depth: this.thickness - bevel * 2,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 4,
      },
    )
    // 原点を上面にそろえる
    this.mesh.geometry.translate(0, 0, -this.thickness + bevel)
  }

  jump(target: Partial<Block['to']> = {}) {
    Object.assign(this.to, target)
    Object.assign(this, this.to)
    this.v = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }
  }

  /** ページのレイアウトがずれた分だけ、動きを止めずに平行移動する */
  shift(target: Partial<Block['to']>) {
    if (target.x !== undefined) this.x += target.x - this.to.x
    if (target.y !== undefined) this.y += target.y - this.to.y
    Object.assign(this.to, target)
  }

  /** 動いている間は true を返す */
  step(dt: number) {
    let moving = false
    for (const k of ['x', 'y', 'z', 'rx', 'ry', 'rz'] as const) {
      const unit = k[0] === 'r' ? 200 : 1
      const d = this.to[k] - this[k]
      this.v[k] += (d * this.stiffness - this.v[k] * this.damping) * dt
      this[k] += this.v[k] * dt
      if (Math.abs(d) * unit > 0.1 || Math.abs(this.v[k]) * unit > 1)
        moving = true
      else {
        this[k] = this.to[k]
        this.v[k] = 0
      }
    }
    return moving
  }

  sync() {
    this.group.position.set(this.x, -this.y, this.z)
    this.group.rotation.set(this.rx, this.ry, this.rz)
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

const slabColor = { value: 1 }

// 奥へ行くほど暗くする
const deepen = (material: MeshLambertMaterial) => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDepth = { value: DEPTH }
    shader.uniforms.uLit = slabColor
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vZ;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvZ = (modelMatrix * vec4(transformed, 1.0)).z;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vZ;\nuniform float uDepth;',
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nfloat k = clamp(1.0 + vZ / uDepth, 0.0, 1.0);\ndiffuseColor.rgb *= mix(0.03, 1.0, pow(k, 1.7));',
      )
  }
  return material
}

export class Board {
  readonly renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera()
  private light = new DirectionalLight('#fffdf2', 2.5)
  private slab = new Group()
  private wall = deepen(new MeshLambertMaterial())
  private mask = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide })
  private shade = new ShadowMaterial({ color: '#03170b', opacity: 0.42 })
  private bottom = new MeshBasicMaterial({ color: '#04140b' })
  private vw = 1
  private vh = 1
  private pad = 0
  // 視点のずれ。0 なら板は完全に平らに見える
  eye = { x: 0, y: 0 }
  eyeTo = { x: 0, y: 0 }
  private colorTo = new Color()

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setClearColor(0, 0)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.light.castShadow = true
    this.light.shadow.radius = 3
    this.light.shadow.bias = -0.0006
    this.light.shadow.normalBias = 1.5
    this.scene.add(new AmbientLight('#eafff2', 1.35))
    this.scene.add(this.light, this.light.target, this.slab)
  }

  add(block: Block) {
    this.scene.add(block.group)
  }

  setColor(css: string, immediate = false) {
    this.colorTo.set(css)
    if (immediate) this.wall.color.copy(this.colorTo)
  }

  /** ページの大きさか、穴の位置が変わったときに板を作り直す */
  layout(vw: number, vh: number, docH: number, holes: Hole[]) {
    const small = vw < 700
    this.vw = vw
    this.vh = vh
    // スクロールの描画の遅れで端が欠けないように、画面より少し広く描く
    this.pad = Math.round(vh * 0.2)
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 2 : 1.75))
    this.renderer.setSize(vw, vh + this.pad * 2)
    const reach = Math.max(vw, vh + this.pad * 2) * 0.62 + 200
    const cam = this.light.shadow.camera
    Object.assign(cam, {
      left: -reach,
      right: reach,
      top: reach,
      bottom: -reach,
      near: 10,
      far: 2600,
    })
    cam.updateProjectionMatrix()
    const map = small ? 1536 : 2560
    if (this.light.shadow.mapSize.x !== map) {
      this.light.shadow.mapSize.set(map, map)
      this.light.shadow.map?.dispose()
      this.light.shadow.map = null
    }

    for (const child of [...this.slab.children]) {
      ;(child as Mesh).geometry.dispose()
      this.slab.remove(child)
    }
    const m = 600
    const shape = new Shape()
    shape.moveTo(-m, m)
    shape.lineTo(-m, -docH - m)
    shape.lineTo(vw + m, -docH - m)
    shape.lineTo(vw + m, m)
    shape.closePath()
    // 表示されていない要素の穴は、大きさが 0 になる
    const outlines = holes
      .filter((h) => h.w > 1 && h.h > 1)
      .map((h) => outline(h.shape, h.x + h.w / 2, -(h.y + h.h / 2), h.w, h.h))
    for (const points of outlines) shape.holes.push(new Path(points))
    const top = new ShapeGeometry(shape)
    const mask = new Mesh(top, this.mask)
    mask.renderOrder = -10
    mask.castShadow = true
    const shade = new Mesh(top.clone(), this.shade)
    shade.receiveShadow = true
    const sides = new ExtrudeGeometry(shape, {
      depth: DEPTH,
      bevelEnabled: false,
    })
    sides.translate(0, 0, -DEPTH)
    // 上面と底面は別に描くので、側面だけを使う
    const walls = new Mesh(sides, [
      new MeshBasicMaterial({ visible: false }),
      this.wall,
    ])
    walls.receiveShadow = true
    // 底は穴の形にだけ敷く。全面に敷くと、上面の三角形の継ぎ目から透けて点が見える
    const floor = new Mesh(
      new ShapeGeometry(outlines.map(toShape)),
      this.bottom,
    )
    floor.position.z = -DEPTH
    this.slab.add(mask, shade, walls, floor)
  }

  private get height() {
    return Math.max(900, this.vh * 1.15)
  }

  private eyeAt(scrollY: number) {
    return {
      x: this.vw / 2 + this.eye.x,
      y: scrollY + this.vh / 2 - this.eye.y,
    }
  }

  /** 画面上で (px, py) に見える、高さ z の点（ページの座標） */
  unproject(px: number, py: number, z: number, scrollY: number) {
    const e = this.eyeAt(scrollY)
    const k = (this.height - z) / this.height
    return { x: e.x + (px - e.x) * k, y: e.y + (py - e.y) * k }
  }

  /** ページの座標にある高さ z の点が、板の面のどこに重なって見えるか */
  project(x: number, y: number, z: number, scrollY: number) {
    const e = this.eyeAt(scrollY)
    const k = this.height / (this.height - z)
    return { x: e.x + (x - e.x) * k, y: e.y + (y - e.y) * k }
  }

  look(px: number, py: number, amount: number) {
    this.eyeTo.x = (REST.x + px * 0.16) * Math.min(this.vw, 1100) * amount
    this.eyeTo.y = (REST.y - py * 0.16) * Math.min(this.vh, 900) * amount
  }

  /** 視点と色を目標に近づける。動いている間は true */
  step(dt: number, immediate: boolean) {
    const k = immediate ? 1 : 1 - Math.exp(-dt * 5)
    this.eye.x += (this.eyeTo.x - this.eye.x) * k
    this.eye.y += (this.eyeTo.y - this.eye.y) * k
    const c = this.wall.color
    c.lerp(this.colorTo, immediate ? 1 : 1 - Math.exp(-dt * 9))
    return (
      Math.abs(this.eyeTo.x - this.eye.x) > 0.2 ||
      Math.abs(this.eyeTo.y - this.eye.y) > 0.2 ||
      Math.abs(c.r - this.colorTo.r) + Math.abs(c.g - this.colorTo.g) > 0.004
    )
  }

  render(scrollY: number) {
    const top = scrollY - this.pad
    const H = this.height
    const e = this.eyeAt(scrollY)
    this.canvas.style.transform = `translate3d(0, ${top}px, 0)`
    this.camera.position.set(e.x, -e.y, H)
    this.camera.updateMatrixWorld()
    const near = 20
    const k = near / H
    this.camera.projectionMatrix.makePerspective(
      -e.x * k,
      (this.vw - e.x) * k,
      (e.y - top) * k,
      (e.y - (top + this.vh + this.pad * 2)) * k,
      near,
      H + DEPTH + 50,
      this.camera.coordinateSystem,
    )
    this.camera.projectionMatrixInverse
      .copy(this.camera.projectionMatrix)
      .invert()
    const cx = this.vw / 2
    const cy = -(scrollY + this.vh / 2)
    this.light.target.position.set(cx, cy, 0)
    this.light.position.set(cx - 520, cy + 760, 1150)
    this.light.target.updateMatrixWorld()
    this.renderer.render(this.scene, this.camera)
  }
}
