import { Path, Shape, type Vector2 } from 'three'

// 形はすべて、幅と高さが 1 の枠（左下が原点）の中に描き、置く場所の大きさに引き伸ばして使う。
// 穴とブロックは同じ形から作る

type Draw = (p: Path) => void

const poly =
  (points: [number, number][]): Draw =>
  (p) => {
    points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)))
    p.closePath()
  }

// 高さ 1.55 の文字（b・h）を、高さ 1 の枠に収める
const ASC = 1.55
const y = (v: number) => v / ASC

const deg = (d: number) => (d * Math.PI) / 180

// 虫の右半分の輪郭。左半分は折り返して作る
const BUG_RIGHT: [number, number][] = [
  [0.5, 0.86],
  [0.545, 0.86],
  [0.6, 0.985],
  [0.66, 0.96],
  [0.605, 0.84],
  [0.64, 0.77],
  [0.655, 0.7],
  [0.74, 0.735],
  [0.8, 0.9],
  [0.87, 0.875],
  [0.8, 0.67],
  [0.7, 0.62],
  [0.715, 0.51],
  [0.97, 0.53],
  [0.975, 0.45],
  [0.72, 0.42],
  [0.7, 0.32],
  [0.82, 0.255],
  [0.9, 0.05],
  [0.83, 0.02],
  [0.755, 0.19],
  [0.655, 0.225],
  [0.6, 0.12],
  [0.5, 0.075],
]

const DRAW = {
  circle: (p) => p.absarc(0.5, 0.5, 0.5, 0, Math.PI * 2, false),
  square: poly([
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]),
  // 名札
  tag: poly([
    [0, 0],
    [0.68, 0],
    [1, 0.5],
    [0.68, 1],
    [0, 1],
    [0.14, 0.5],
  ]),
  // 3 つの円をつないだ形（Vitest・Playwright・Rust）
  trefoil: (p) => {
    const r = 0.27
    const centers: [number, number][] = [
      [0.73, 0.29],
      [0.5, 0.71],
      [0.27, 0.29],
    ]
    p.moveTo(0.5, 0.29 - 0.14)
    p.absarc(...centers[0], r, deg(-149), deg(90), false)
    p.absarc(...centers[1], r, deg(-33.7), deg(213.7), false)
    p.absarc(...centers[2], r, deg(90), deg(329), false)
    p.closePath()
  },
  // 一時停止の標識
  octagon: poly([
    [0.293, 0],
    [0.707, 0],
    [1, 0.293],
    [1, 0.707],
    [0.707, 1],
    [0.293, 1],
    [0, 0.707],
    [0, 0.293],
  ]),
  bug: poly([
    ...BUG_RIGHT,
    ...BUG_RIGHT.slice(1, -1)
      .reverse()
      .map(([x, v]): [number, number] => [1 - x, v]),
  ]),
  b: (p) => {
    p.moveTo(0, 0)
    p.lineTo(0.5, 0)
    // 円の部分は、縦に縮めた楕円になる
    p.absellipse(0.5, y(0.5), 0.5, y(0.5), deg(-90), deg(111), false, 0)
    p.lineTo(0.32, 1)
    p.lineTo(0, 1)
    p.closePath()
  },
  h: (p) => {
    p.moveTo(0, 0)
    p.lineTo(0.4, 0)
    p.lineTo(0.4, y(0.5))
    p.lineTo(0.6, y(0.5))
    p.lineTo(0.6, 0)
    p.lineTo(1, 0)
    p.lineTo(1, y(0.5))
    p.absellipse(0.5, y(0.5), 0.5, y(0.5), 0, deg(111), false, 0)
    p.lineTo(0.32, 1)
    p.lineTo(0, 1)
    p.closePath()
  },
  e: (p) => {
    p.moveTo(0.44, 0.43)
    p.lineTo(0.995, 0.43)
    p.absarc(0.5, 0.5, 0.5, deg(-8), deg(336.4), false)
    p.lineTo(0.44, 0.3)
    p.closePath()
  },
  v: poly([
    [0, 1],
    [0.42, 0],
    [0.58, 0],
    [1, 1],
  ]),
} satisfies Record<string, Draw>

export type ShapeName = keyof typeof DRAW

export const isShapeName = (name: string): name is ShapeName => name in DRAW

/** 枠を (x, y) を中心に w × h へ引き伸ばした輪郭。inset だけ内側に縮める */
export const outline = (
  name: ShapeName,
  cx: number,
  cy: number,
  w: number,
  h: number,
  inset = 0,
): Vector2[] => {
  const path = new Path()
  DRAW[name](path)
  const points = path.getPoints(48)
  const sw = w - inset * 2
  const sh = h - inset * 2
  const out: Vector2[] = []
  for (const p of points) {
    const q = p.clone()
    q.set(cx + (p.x - 0.5) * sw, cy + (p.y - 0.5) * sh)
    const last = out[out.length - 1]
    if (!last || last.distanceTo(q) > 0.01) out.push(q)
  }
  if (out.length > 1 && out[0].distanceTo(out[out.length - 1]) < 0.01) out.pop()
  return out
}

export const toShape = (points: Vector2[]) => new Shape(points)
