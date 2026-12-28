// 캐드 도면(dwg, dxf). acad-ts(MIT)로 읽는다. 파일 해석은 따로 도는 워커(cad-worker.js)가 하고, 여기서는 풀어 온 선·면·글자를 캔버스에 그린다
import { BROKEN, fail, getFile, loadEngine, once } from './viewer.js'
import workerCode from './cad-worker.js?raw'

const engine = once((onProgress) => loadEngine(`cad-${__CAD__}.js.gz`, (b) => URL.createObjectURL(new Blob([b, '\n;', workerCode], { type: 'text/javascript' })), onProgress))

const NOTE = { xref: '따로 있는 참조 도면', image: '도면에 넣은 그림', solid: '3D 물체', other: '일부 특수한 물체' }
export async function readCad(url, onStep, name) {
  const file = getFile(url)
  file.catch(() => {})
  const src = await engine(onStep)
  onStep?.('file')
  const buf = await file
  const w = new Worker(src)
  try {
    const r = await new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('시간 초과')), 90000)
      w.onmessage = (e) => { clearTimeout(t); ok(e.data) }
      w.onerror = (e) => { clearTimeout(t); no(new Error(e.message || 'worker')) }
      w.postMessage({ buf, dxf: /\.dxf$/i.test(name) }, [buf])
    })
    if (r.error) throw new Error(r.error)
    const sheets = r.sheets.filter((s) => s.box || s.views.length)
    if (!sheets.length) throw new Error('빈 도면')
    const miss = r.notes.map((n) => NOTE[n]).filter(Boolean)
    const note = [r.more && '도면이 아주 커서 앞부분만 보여요.', miss.length && `여기서 안 보이는 것: ${miss.join(', ')}`].filter(Boolean).join(' ')
    return { kind: 'cad', sheets, model: r.sheets[0], note, free: () => {} }
  } catch (e) {
    console.warn('cad open', e)
    throw fail(BROKEN)
  } finally { w.terminate() }
}

// ── 그리기 ──
// view: { k 배율(도면 1 → 화면 k 픽셀), x, y } 화면 = (도면x·k + x, y − 도면y·k)
export const fitView = (box, w, h) => {
  const bw = box[2] - box[0], bh = box[3] - box[1], k = 0.94 * Math.min(w / (bw || bh || 1), h / (bh || bw || 1))
  return { k, x: w / 2 - ((box[0] + box[2]) / 2) * k, y: h / 2 + ((box[1] + box[3]) / 2) * k }
}
// 바탕에 묻히는 색은 살짝 밝게(검은 바탕) 또는 어둡게(흰 바탕) 바꾼다
const inks = new Map()
function ink(c, dark) {
  if (c < 0) return dark ? '#fff' : '#000'
  const key = c * 2 + (dark ? 1 : 0)
  let v = inks.get(key)
  if (!v) {
    let r = c >> 16, g = (c >> 8) & 255, b = c & 255
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    if (dark && lum < 0.25) { const k = (0.25 - lum) * 1.6; r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k }
    if (!dark && lum > 0.45) { const k = 0.45 / lum; r *= k; g *= k; b *= k }
    inks.set(key, (v = `rgb(${r | 0},${g | 0},${b | 0})`))
  }
  return v
}
const FONT = '"맑은 고딕","Malgun Gothic",Pretendard,"Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif'
const EM = 1.36 // 캐드의 글자 높이는 대문자 높이라서 글꼴 크기는 그보다 크다

// m: 도면 → 화면 [a,b,c,d,e,f] (x' = a·x + c·y + e, y' = b·x + d·y + f). see: 화면에 보이는 도면 범위
function paint(g, ops, m, see, dark, off) {
  const [a, b, c, d, e, f] = m, k = Math.hypot(a, b)
  let last = ''
  const path = (o) => {
    const p = o.p
    for (let i = 0, q = 0; i < o.n.length; i++) {
      const n = o.n[i]
      let x = p[q], y = p[q + 1], sx = a * x + c * y + e, sy = b * x + d * y + f
      g.moveTo(sx, sy); q += 2
      let any = false
      for (let j = 1; j < n; j++, q += 2) {
        x = p[q]; y = p[q + 1]
        const nx = a * x + c * y + e, ny = b * x + d * y + f
        if (j < n - 1 && Math.abs(nx - sx) < 0.4 && Math.abs(ny - sy) < 0.4) continue // 한 점으로 보이는 잔선은 건너뛴다
        sx = nx; sy = ny; any = true
        g.lineTo(sx, sy)
      }
      if (any && n === 2 && p[q - 2] === p[q - 4] && p[q - 1] === p[q - 3]) g.lineTo(sx + 0.01, sy) // 점
    }
  }
  g.lineCap = 'round'; g.lineJoin = 'round'
  for (const o of ops) {
    const B = o.b
    if (B[2] < see[0] || B[0] > see[2] || B[3] < see[1] || B[1] > see[3] || off?.has(o.l)) continue
    const col = ink(o.c, dark)
    if (o.t === 's') {
      const w = o.ww ? Math.max(o.ww * k, 1) : o.w
      const len = o.d ? o.d.reduce((x, y) => x + y, 0) * k : 0
      const dash = len > 4 && len < 4000 ? o.d.map((x) => Math.max(x * k, 0.8)) : null
      if (dash || last) { g.setLineDash(dash || []); last = dash ? 'd' : '' }
      g.lineCap = o.ww || dash ? 'butt' : 'round'
      g.strokeStyle = col; g.lineWidth = w
      g.beginPath(); path(o); g.stroke()
    } else if (o.t === 'f') {
      g.fillStyle = col; g.globalAlpha = o.a
      g.beginPath(); path(o); g.fill('evenodd'); g.globalAlpha = 1
    } else if (o.t === 'h') hatch(g, o, m, k, see, col, path)
    else text(g, o, m, k, col, dark)
  }
  if (last) g.setLineDash([])
}

function hatch(g, o, m, k, see, col, path) {
  const [a, b, c, d, e, f] = m, B = o.b
  if (Math.max(B[2] - B[0], B[3] - B[1]) * k < 2) return
  g.save(); g.beginPath(); path(o)
  // 무늬가 너무 촘촘하면 옅은 색으로 칠한다
  const x0 = Math.max(B[0], see[0]), y0 = Math.max(B[1], see[1]), x1 = Math.min(B[2], see[2]), y1 = Math.min(B[3], see[3])
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = Math.hypot(x1 - x0, y1 - y0) / 2
  const ls = o.h.map((l) => ({ ...l, gap: l.ux * l.oy - l.uy * l.ox }))
  if (ls.some((l) => !(Math.abs(l.gap) * k > 2.5) || R / Math.abs(l.gap) > 1500)) { g.globalAlpha = 0.3; g.fillStyle = col; g.fill('evenodd'); return g.restore() }
  g.clip('evenodd'); g.strokeStyle = col; g.lineWidth = 1; g.lineCap = 'butt'
  for (const l of ls) {
    const mid = (l.ux * (cy - l.y) - l.uy * (cx - l.x)) / l.gap, n = Math.ceil(R / Math.abs(l.gap))
    const len = l.d.reduce((s, x) => s + Math.abs(x), 0), dash = len * k > 3 ? l.d.map((x) => Math.max(Math.abs(x) * k, 0.8)) : null
    if (dash && dash.length % 2) dash.push(...dash)
    g.setLineDash(dash || []); g.beginPath()
    for (let i = Math.floor(mid) - n; i <= Math.ceil(mid) + n; i++) {
      const bx = l.x + l.ox * i, by = l.y + l.oy * i, t = (cx - bx) * l.ux + (cy - by) * l.uy
      let s = t - R
      if (len) s = Math.floor(s / len) * len // 끊긴 무늬가 제자리에서 시작하게
      const X0 = bx + l.ux * s, Y0 = by + l.uy * s, X1 = bx + l.ux * (t + R), Y1 = by + l.uy * (t + R)
      g.moveTo(a * X0 + c * Y0 + e, b * X0 + d * Y0 + f); g.lineTo(a * X1 + c * Y1 + e, b * X1 + d * Y1 + f)
    }
    g.stroke()
  }
  g.restore()
}

// 글자 폭은 100px 글꼴로 한 번만 재 둔다
let gauge = null
const widths = new Map()
const measure = (s) => {
  let w = widths.get(s)
  if (w === undefined) {
    if (!gauge) { gauge = document.createElement('canvas').getContext('2d'); gauge.font = `100px ${FONT}` }
    if (widths.size > 50000) widths.clear()
    widths.set(s, (w = (gauge.measureText(s).width / 100) * EM))
  }
  return w
}
// 여러 줄 글자: 상자 폭에 맞춰 줄을 바꾼다 (한 번만)
function wrap(o) {
  const rows = []
  for (const line of o.lines) {
    let row = [], w = 0
    const end = () => { rows.push({ row, w, k: Math.max(...row.map((r) => r.k), row.length ? 0 : line[0]?.k || 1) }); row = []; w = 0 }
    for (const r of line) for (const word of r.s.match(/\s+|[^\s]+/g) || []) {
      const ww = measure(word) * r.k * r.w
      if (o.wid && w && w + ww > o.wid * 1.02 && word.trim()) end()
      if (!w && !word.trim() && rows.length && row.length === 0 && o.wid) continue
      const p = row[row.length - 1]
      if (p && p.r === r) { p.s += word; p.ww += ww } else row.push({ r, s: word, ww, k: r.k, w: r.w, c: r.c })
      w += ww
    }
    end()
  }
  return rows
}
function text(g, o, m, k, col, dark) {
  const t = o.m, px = Math.hypot(t[2], t[3]) * k
  if (px < 1.2) return
  const [a, b, c, d, e, f] = m
  // 글자 좌표(위쪽이 +y, 높이 1) → 화면
  const A = a * t[0] + c * t[1], Bb = b * t[0] + d * t[1], C = a * t[2] + c * t[3], D = b * t[2] + d * t[3], E = a * t[4] + c * t[5] + e, F = b * t[4] + d * t[5] + f
  g.save()
  if (px < 3) { // 너무 작은 글자는 줄로만
    const w = o.mt ? 0 : o.fit || measure(o.s) * o.wf
    if (w) { const x = -w * o.ax; g.globalAlpha = 0.5; g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); g.moveTo(E + A * x + C * 0.4, F + Bb * x + D * 0.4); g.lineTo(E + A * (x + w) + C * 0.4, F + Bb * (x + w) + D * 0.4); g.stroke(); g.restore(); return }
  }
  const S = 100 // 글꼴 크기를 고정하고 행렬로 줄여야 확대해도 폭이 안 흔들린다
  g.dpr ||= 1
  const q = g.dpr
  g.setTransform((A * q) / S, (Bb * q) / S, (-C * q) / S, (-D * q) / S, E * q, F * q)
  g.font = `${S * EM}px ${FONT}`; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = col
  if (!o.mt) {
    const w0 = measure(o.s), w = o.fit || w0 * o.wf, y = o.ay === 3 ? 1 : o.ay === 2 ? 0.5 : o.ay === 1 ? -0.25 : 0
    g.translate(-w * o.ax * S, y * S); g.scale(w / (w0 || 1), 1); g.fillText(o.s, 0, 0)
  } else {
    o.rows ||= wrap(o)
    const step = 1.66 * o.ls, H = 1 * o.rows[0].k + o.rows.slice(1).reduce((s, r) => s + step * r.k, 0)
    let y = (o.ay === 0 ? 0 : o.ay === 1 ? H / 2 : H) - o.rows[0].k // 첫 줄의 밑줄 자리
    o.rows.forEach((r, i) => {
      if (i) y -= step * r.k
      let x = -r.w * o.ax
      for (const u of r.row) {
        g.save(); g.fillStyle = u.c == null ? col : ink(u.c, dark)
        g.translate(x * S, -y * S); g.scale(u.k * u.w, u.k); g.fillText(u.s, 0, 0); g.restore()
        x += u.ww
      }
    })
  }
  g.restore()
}

// 화면 전체를 다시 그린다
export function drawCad(cv, doc, sheet, view, w, h, dark) {
  const q = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * q), H = Math.round(h * q)
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
  const g = cv.getContext('2d', { alpha: false })
  g.dpr = q
  g.setTransform(q, 0, 0, q, 0, 0); g.setLineDash([])
  g.fillStyle = dark ? '#1e1f22' : '#fff'; g.fillRect(0, 0, w, h)
  const see = [-view.x / view.k, (view.y - h) / view.k, (w - view.x) / view.k, view.y / view.k]
  const M = [view.k, 0, 0, -view.k, view.x, view.y]
  for (const v of sheet.views) { // 종이 배치: 모형 공간을 창으로 비춘다
    const c = v.clip
    if (c[2] < see[0] || c[0] > see[2] || c[3] < see[1] || c[1] > see[3]) continue
    const n = v.m, m = [view.k * n[0], -view.k * n[1], view.k * n[2], -view.k * n[3], view.k * n[4] + view.x, view.y - view.k * n[5]]
    const X = Math.max(c[0], see[0]), Y = Math.max(c[1], see[1]), X1 = Math.min(c[2], see[2]), Y1 = Math.min(c[3], see[3]), kk = v.k * v.k
    const back = (x, y) => { x -= n[4]; y -= n[5]; return [(n[0] * x + n[1] * y) / kk, (n[2] * x + n[3] * y) / kk] }
    const cs = [back(X, Y), back(X1, Y), back(X1, Y1), back(X, Y1)], xs = cs.map((p) => p[0]), ys = cs.map((p) => p[1])
    g.save(); g.beginPath(); g.rect(c[0] * view.k + view.x, view.y - c[3] * view.k, (c[2] - c[0]) * view.k, (c[3] - c[1]) * view.k); g.clip()
    paint(g, doc.model.ops, m, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], dark, new Set(v.off))
    g.restore()
  }
  paint(g, sheet.ops, M, see, dark)
}
