import { Block, Board, type Hole, type Tone } from './scene.ts'
import { isShapeName, type ShapeName } from './shapes.ts'

const SEAT = 20 // はまったブロックが板から出る高さ
const LIFT = 96 // つかんだブロックの高さ

const $ = <T extends HTMLElement>(q: string, root: ParentNode = document) =>
  root.querySelector<T>(q)!
const $$ = <T extends HTMLElement>(q: string, root: ParentNode = document) => [
  ...root.querySelectorAll<T>(q),
]

const reduced = matchMedia('(prefers-reduced-motion: reduce)')

const pageRect = (el: Element) => {
  const r = el.getBoundingClientRect()
  return {
    x: r.left + scrollX,
    y: r.top + scrollY,
    w: r.width,
    h: r.height,
  }
}

// ---- 状態 -------------------------------------------------------------

type Phase = 'deviation' | 'resolved' | 'settled'

const real = JSON.parse($('#landing-stories').textContent!) as Record<
  string,
  string
>
const linked = new Set<string>()
let phase: Phase = 'deviation'

const SECOND_O = 'wordmark.secondO'
const LINKABLE = Object.keys(real).filter(
  (id) => id !== SECOND_O && !['uncovered', 'external'].includes(real[id]),
)

const statusOf = (id: string) => {
  if (id === SECOND_O)
    return phase === 'deviation'
      ? real[id]
      : phase === 'resolved'
        ? 'deviation-resolved'
        : 'passed'
  if (LINKABLE.includes(id)) return linked.has(id) ? real[id] : 'uncovered'
  return real[id]
}

const strictBox = $<HTMLInputElement>('#strict')
const STOPS = ['failed', 'unknown', 'deviation-resolved']
const STRICT_STOPS = ['uncovered', 'not-run', 'skipped']

const EMOJI: Record<string, string> = {
  passed: '✅',
  uncovered: '⬜',
  external: '↗',
  deviation: '🔶',
}

let board: Board | undefined

const paint = (immediate = false) => {
  const ids = Object.keys(real)
  const count: Record<string, number> = {}
  for (const id of ids) {
    const status = statusOf(id)
    count[status] = (count[status] ?? 0) + 1
    for (const el of $$(`[data-status="${id}"]`)) {
      el.textContent = `${EMOJI[status] ?? '❌'} ${status}`
      el.dataset.state = status
    }
    for (const el of $$(`[data-story="${id}"]`))
      el.classList.toggle('is-linked', linked.has(id) || !LINKABLE.includes(id))
  }
  const order = [
    'passed',
    'uncovered',
    'deviation',
    'deviation-resolved',
    'external',
    'failed',
    'unknown',
    'not-run',
    'skipped',
  ]
  $('#counts').textContent = [
    `stories ${ids.length}`,
    ...order.filter((s) => count[s]).map((s) => `${s} ${count[s]}`),
  ].join(' / ')
  for (const el of $$('[data-uncovered-count]'))
    el.textContent = String(count.uncovered ?? 0)

  const stops = ids.filter((id) =>
    [...STOPS, ...(strictBox.checked ? STRICT_STOPS : [])].includes(
      statusOf(id),
    ),
  )
  const fail = stops.length > 0
  document.documentElement.dataset.gate = fail ? 'fail' : 'ok'
  $('#gate').textContent = fail ? 'gate: FAIL' : 'gate: OK'
  $('#resolved').hidden = phase !== 'resolved'
  document.documentElement.toggleAttribute('data-jam', phase !== 'settled')
  $('#link-all').hidden = LINKABLE.every((id) => linked.has(id))
  const slab = getComputedStyle(document.documentElement)
    .getPropertyValue(fail ? '--slab-fail' : '--slab-ok')
    .trim()
  board?.setColor(slab, immediate || reduced.matches)
  wake()
}

const say = (text: string) => {
  $('#say').textContent = text
}

// ---- ブロック ---------------------------------------------------------

type Piece = {
  id: string
  block: Block
  handle: HTMLButtonElement
  home: HTMLElement
  state: 'home' | 'free' | 'drag' | 'fit' | 'jam'
  tilt: number
}

const pieces: Piece[] = []
const letters: { block: Block; slot: HTMLElement }[] = []
let risen: Block | undefined // 2 つ目の o の下から出てくる、丸いブロック
let holes: Hole[] = []

const holeOf = (id: string) => holes.find((h) => h.id === id)
const center = (r: { x: number; y: number; w: number; h: number }) => ({
  x: r.x + r.w / 2,
  y: r.y + r.h / 2,
})

const shapeOf = (el: HTMLElement): ShapeName => {
  const name = el.dataset.shape ?? ''
  if (!isShapeName(name)) throw new Error(`unknown shape: ${name}`)
  return name
}

const moveBlock = (block: Block, target: Partial<Block['to']>) => {
  if (reduced.matches) block.jump(target)
  else Object.assign(block.to, target)
  wake()
}

const thicknessFor = (w: number) => Math.max(26, Math.min(96, w * 0.42))

// jump: その場に置く。shift: レイアウトのずれに合わせる。spring: ばねで動かす
type How = 'jump' | 'shift' | 'spring'
const place = (block: Block, target: Partial<Block['to']>, how: How) => {
  if (how === 'spring') moveBlock(block, target)
  else block[how](target)
}

const rest = (piece: Piece, how: How = 'spring') => {
  const c = center(pageRect(piece.home))
  const flat = { x: c.x, y: c.y, z: piece.block.thickness, rx: 0, ry: 0 }
  place(piece.block, { ...flat, rz: piece.tilt }, how)
}

const seat = (piece: Piece, how: How = 'spring') => {
  const hole = holeOf(piece.id)
  if (!hole) return
  place(piece.block, { ...center(hole), z: SEAT, rx: 0, ry: 0, rz: 0 }, how)
}

// 四角いブロックは、丸い穴に入りきらず、傾いて刺さっている
const jam = (piece: Piece, how: How = 'spring') => {
  const hole = holeOf(SECOND_O)
  if (!hole) return
  const target = {
    ...center(hole),
    z: hole.w * 0.42,
    rx: 0.34,
    ry: -0.42,
    rz: 0.3,
  }
  place(piece.block, target, how)
}

const fit = (piece: Piece) => {
  piece.state = 'fit'
  linked.add(piece.id)
  piece.handle.hidden = true
  seat(piece)
  paint()
  const status = statusOf(piece.id)
  const left = LINKABLE.filter((id) => !linked.has(id)).length
  say(
    status !== 'passed'
      ? `${piece.id}: ${status}`
      : left
        ? `${piece.id}: passed`
        : 'はめられる穴は、これで全部。残った穴には、テストがない。',
  )
}

const pullOut = (piece: Piece) => {
  phase = 'resolved'
  if (risen) {
    const hole = holeOf(SECOND_O)!
    risen.jump({ ...center(hole), z: -240 })
    risen.group.visible = true
    moveBlock(risen, { z: letterSeat(hole.w) })
  }
  paint()
  say('仕様どおりに直った。直ったので、止まった。')
  piece.handle.setAttribute('aria-label', '四角いブロック')
}

const settle = () => {
  if (phase !== 'resolved') return
  phase = 'settled'
  paint()
  say('通った。四角いブロックは、合う穴のそばに置いておく。')
  const piece = pieces.find((p) => p.state === 'free' && p.id === SQUARE_HOME)
  if (piece) {
    piece.state = 'home'
    piece.block.stiffness = 40
    piece.block.damping = 12
    piece.tilt = -0.3
    piece.handle.setAttribute('aria-label', linkLabel(piece.home))
    rest(piece)
  }
  $('#wordmark-status').focus({ preventScroll: true })
}

const SQUARE_HOME = 'claims.staysUncovered'
const letterSeat = (w: number) => Math.max(14, w * 0.2)

const locked = () => {
  if (phase !== 'resolved') return false
  say('ゲートで止まっている。deviation の行を消すと、また動く。')
  return true
}

// 抜いたブロックを記録の上から外し、記録が読める場所まで画面を送る
const setAside = ({ block }: Piece) => {
  const record = pageRect($('#resolved .record'))
  const { w, h } = holeOf(SECOND_O)!
  const { x } = block.to
  let { y } = block.to
  const covers =
    x + w * 0.7 > record.x &&
    x - w * 0.7 < record.x + record.w &&
    y + h * 0.7 > record.y &&
    y - h * 0.7 < record.y + record.h
  if (covers) y = record.y - h * 0.8
  moveBlock(block, { x, y, z: block.thickness, rx: 0, ry: 0 })
  const under =
    $('#resolved').getBoundingClientRect().bottom +
    24 -
    $('.hud').getBoundingClientRect().top
  if (under > 0)
    scrollBy({ top: under, behavior: reduced.matches ? 'auto' : 'smooth' })
}

const wiggle = (piece: Piece) => {
  if (reduced.matches) return
  const t = piece.block
  t.z += 34
  t.rz += 0.16
  t.rx += 0.12
  wake()
}

const release = (piece: Piece) => {
  const { x, y } = piece.block.to
  const near = holes.find((h) => {
    const c = center(h)
    const reach = Math.max(46, Math.min(h.w, h.h) * 0.42)
    return Math.hypot(c.x - x, c.y - y) < reach
  })
  if (near?.id === piece.id) return fit(piece)
  if (near) {
    say(
      real[near.id] === 'uncovered'
        ? 'この穴に合うブロックはない。テストがないから。'
        : 'この穴には合わない。',
    )
    piece.state = 'home'
    return rest(piece)
  }
  piece.state = 'free'
  moveBlock(piece.block, { z: piece.block.thickness, rx: 0, ry: 0 })
}

const bindHandle = (piece: Piece) => {
  const { handle, block } = piece
  let start: { x: number; y: number; dx: number; dy: number } | undefined
  let last = { x: 0, y: 0 }

  const follow = () => {
    if (!start) return
    const p = board!.unproject(last.x, last.y + scrollY, LIFT, scrollY)
    const x = p.x - start.dx
    const y = p.y - start.dy
    moveBlock(block, {
      x,
      y,
      z: LIFT + block.thickness,
      rx: Math.max(-0.5, Math.min(0.5, (y - block.y) * 0.006)),
      ry: Math.max(-0.5, Math.min(0.5, (x - block.x) * 0.006)),
      rz: 0,
    })
  }

  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    if (locked()) return wiggle(piece)
    const p = board!.unproject(e.clientX, e.clientY + scrollY, block.z, scrollY)
    start = {
      x: e.clientX,
      y: e.clientY,
      dx: p.x - block.x,
      dy: p.y - block.y,
    }
    last = { x: e.clientX, y: e.clientY }
    handle.setPointerCapture(e.pointerId)
  })
  handle.addEventListener('pointermove', (e) => {
    if (!start) return
    last = { x: e.clientX, y: e.clientY }
    const far = Math.hypot(e.clientX - start.x, e.clientY - start.y)
    if (piece.state !== 'drag') {
      if (far < 6) return
      if (piece.state === 'jam') {
        // 引っかかっているので、強く引くまで抜けない
        if (far < 34) {
          block.rz = 0.3 + far * 0.01
          block.z = block.to.z + far * 0.6
          return wake()
        }
        pullOut(piece)
      }
      piece.state = 'drag'
      dragging = follow
      block.stiffness = 190
      block.damping = 17
      handle.classList.add('is-drag')
    }
    follow()
  })
  const end = () => {
    if (!start) return
    start = undefined
    handle.classList.remove('is-drag')
    dragging = undefined
    if (piece.state === 'drag') {
      if (phase === 'resolved') {
        piece.state = 'free'
        setAside(piece)
      } else release(piece)
    } else {
      if (piece.state === 'jam') jam(piece)
      wiggle(piece)
      say(
        piece.state === 'jam'
          ? '刺さっている。引っ張れば抜けそう。'
          : 'つかめる。同じ形の穴がある。',
      )
    }
  }
  handle.addEventListener('pointerup', end)
  handle.addEventListener('pointercancel', end)
  // キーボードと支援技術からの操作
  handle.addEventListener('click', (e) => {
    if (e.detail !== 0) return
    if (piece.state === 'jam') {
      pullOut(piece)
      piece.state = 'free'
      const hole = holeOf(SECOND_O)!
      block.to.x = center(hole).x
      block.to.y = hole.y + hole.h * 2
      setAside(piece)
      $('#delete-deviation').focus({ preventScroll: true })
      return
    }
    if (!locked()) fit(piece)
  })
}

let dragging: (() => void) | undefined

// ---- 組み立てと描画 ---------------------------------------------------

const placeHandle = ({ block, handle, home }: Piece) => {
  if (handle.hidden) return
  const p = board!.project(
    block.x,
    block.y,
    Math.max(0, block.z - block.thickness * 0.4),
    scrollY,
  )
  const r = home.getBoundingClientRect()
  handle.style.width = `${r.width}px`
  handle.style.height = `${r.height}px`
  handle.style.transform = `translate(${p.x - r.width / 2}px, ${p.y - r.height / 2}px)`
}

let measuredWidth = 0
const measure = () => {
  if (!board) return
  const vw = document.documentElement.clientWidth
  const resized = vw !== measuredWidth
  measuredWidth = vw
  const how: How = resized ? 'jump' : 'shift'
  holes = $$('[data-hole]').map((el) => ({
    id: el.dataset.hole!,
    shape: shapeOf(el),
    ...pageRect(el),
  }))
  board.layout(vw, innerHeight, document.documentElement.scrollHeight, holes)
  for (const { block, slot } of letters) {
    const r = pageRect(slot)
    if (resized) {
      block.thickness = letterSeat(r.w) + 4
      block.size(r.w, r.h, 0)
    }
    block.jump({ ...center(r), z: letterSeat(r.w) })
  }
  if (risen) {
    const hole = holeOf(SECOND_O)!
    if (resized) {
      risen.thickness = thicknessFor(hole.w)
      risen.size(hole.w, hole.h, 2)
    }
    if (phase !== 'deviation')
      place(risen, { ...center(hole), z: letterSeat(hole.w) }, how)
  }
  for (const piece of pieces) {
    if (resized) {
      const r = piece.home.getBoundingClientRect()
      piece.block.thickness = thicknessFor(r.width)
      piece.block.size(r.width, r.height, 3)
    }
    if (piece.state === 'fit') seat(piece, how)
    else if (piece.state === 'jam') jam(piece, how)
    else if (piece.state === 'home') rest(piece, how)
    else if (piece.state === 'free' && resized && phase !== 'resolved') {
      piece.state = 'home'
      rest(piece, how)
    }
  }
  draw()
}

const draw = () => {
  if (!board) return
  for (const p of pieces) {
    p.block.sync()
    placeHandle(p)
  }
  for (const l of letters) l.block.sync()
  risen?.sync()
  board.render(scrollY)
}

let frame = 0
let before = 0
const tick = (now: number) => {
  frame = 0
  const dt = Math.min(0.032, before ? (now - before) / 1000 : 0.016)
  before = now
  if (dragging) dragging()
  let moving = board!.step(dt, reduced.matches)
  // ばねが発散しないように細かく刻む
  for (const b of [
    ...pieces.map((p) => p.block),
    ...(risen?.group.visible ? [risen] : []),
  ])
    for (let i = 0; i < 4; i++) moving = b.step(dt / 4) || moving
  draw()
  if (moving) wake()
  else before = 0
}
function wake() {
  if (board && !frame) frame = requestAnimationFrame(tick)
}

const linkLabel = (home: HTMLElement) =>
  `「${home.dataset.label}」のテストをはめる`

const makePiece = (
  id: string,
  home: HTMLElement,
  tone: Tone,
  state: Piece['state'],
) => {
  const shape = shapeOf(home)
  const handle = document.createElement('button')
  handle.type = 'button'
  handle.className = 'handle'
  handle.setAttribute(
    'aria-label',
    state === 'jam'
      ? '2 つ目の o に刺さった四角いブロックを抜く'
      : linkLabel(home),
  )
  $('#handles').append(handle)
  const block = new Block(shape, tone, 60)
  board!.add(block)
  const piece: Piece = {
    id,
    block,
    handle,
    home,
    state,
    tilt: Number(home.dataset.tilt ?? 0),
  }
  pieces.push(piece)
  bindHandle(piece)
}

const start = () => {
  try {
    board = new Board($<HTMLCanvasElement>('#board'))
  } catch {
    // WebGL が使えなければ、全部はまった平らなページとして読ませる
    return
  }
  document.documentElement.classList.add('is-solid')

  for (const slot of $$('[data-letter]')) {
    const block = new Block(shapeOf(slot), 'white', 30)
    board.add(block)
    letters.push({ block, slot })
  }
  risen = new Block('circle', 'white', 60)
  risen.group.visible = false
  board.add(risen)
  for (const home of $$('[data-peg]')) {
    const id = home.dataset.peg!
    const square = id === SQUARE_HOME
    makePiece(
      id,
      home,
      square ? 'yellow' : 'white',
      square && real[SECOND_O] === 'deviation' ? 'jam' : 'home',
    )
  }

  paint(true)
  if (reduced.matches) {
    board.look(0, 0, 1)
    board.step(0, true)
  }
  measure()

  // 高さが変わったら、描画される前に板を作り直して、文字と穴をずらさない
  new ResizeObserver(measure).observe(document.body)
  addEventListener('resize', measure)
  document.fonts.ready.then(measure)

  addEventListener(
    'scroll',
    () => {
      if (dragging) dragging()
      draw()
    },
    { passive: true },
  )
  // 平らに見えていたページが、少し待つか、動かすと立体になる
  let opened = reduced.matches
  const open = (px = 0, py = 0) => {
    opened = true
    board!.look(px, py, 1)
    wake()
  }
  setTimeout(() => opened || open(), 900)
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || reduced.matches) return
    open((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1)
  })
  // 端まで運んだら、ページを送る
  let edge = 0
  addEventListener('pointermove', (e) => {
    edge = !dragging
      ? 0
      : e.clientY > innerHeight - 110
        ? 1
        : e.clientY < 70
          ? -1
          : 0
  })
  setInterval(() => {
    if (dragging && edge) scrollBy(0, edge * 14)
  }, 16)

  $('#link-all').addEventListener('click', () => {
    if (locked()) return
    const rest = pieces.filter((p) => p.state === 'home' || p.state === 'free')
    rest.forEach((p, i) =>
      setTimeout(
        () => {
          if (!linked.has(p.id) && phase !== 'resolved') fit(p)
          if (i === rest.length - 1 && phase === 'deviation')
            say('1 つ足りない。四角いブロックが、別の穴に刺さっている。')
        },
        reduced.matches ? 0 : i * 140,
      ),
    )
    if (!rest.length)
      say('あと 1 つ。四角いブロックが、ロゴの o に刺さっている。')
  })
  $('#delete-deviation').addEventListener('click', settle)
  strictBox.addEventListener('change', () => {
    paint()
    say(
      strictBox.checked
        ? '--strict は、uncovered でも止める。'
        : '--strict なし。uncovered は数えるだけで、止めない。',
    )
  })
}

$('#copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#install').textContent!.trim())
    $('#copy').textContent = 'コピーした'
  } catch {
    $('#copy').textContent = 'コピーできなかった'
  }
  setTimeout(() => ($('#copy').textContent = 'コピー'), 1600)
})

start()
