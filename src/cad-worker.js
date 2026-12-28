// 캐드 도면(dwg, dxf)을 읽어서 "선·면·글자" 목록으로 푼다. 따로 도는 워커에서만 돈다 (cad.js 가 띄운다).
// 앞에 acad-ts(MIT)가 붙어서 self.ACAD 로 들어온다. 화면에 그리는 일은 cad.js 가 한다
/* global ACAD */
const A = self.ACAD
const MAX_POINTS = 5e6 // 휴대폰이 버티는 크기. 넘으면 앞부분만 보여 준다
const MAX_DEPTH = 12
const FG = -1 // 바탕색에 따라 희거나 검게 보이는 색 (캐드 7번 색)

// ── 3차원 행렬 (3행 4열). 도면은 위에서 내려다본 모습만 그린다 ──
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
const mul = (a, b) => {
  const r = new Array(12)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) r[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0)
  return r
}
const move = (x, y, z = 0) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]
const scale = (x, y, z = 1) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0]
const turn = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0] }
const px = (m, x, y, z) => m[0] * x + m[1] * y + m[2] * z + m[3]
const py = (m, x, y, z) => m[4] * x + m[5] * y + m[6] * z + m[7]
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const unit = (v) => { const l = Math.hypot(v.x, v.y, v.z || 0); return l ? { x: v.x / l, y: v.y / l, z: (v.z || 0) / l } : null }
// 물체마다 가진 좌표계(OCS): 거울로 뒤집은 도면은 법선이 (0,0,-1) 이다
const ocs = (n) => {
  const z = n && unit(n)
  if (!z || (Math.abs(z.x) < 1e-9 && Math.abs(z.y) < 1e-9 && z.z > 0)) return null
  const x = unit(cross(Math.abs(z.x) < 1 / 64 && Math.abs(z.y) < 1 / 64 ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 }, z)), y = cross(z, x)
  return [x.x, y.x, z.x, 0, x.y, y.y, z.y, 0, x.z, y.z, z.z, 0]
}
const inOcs = (m, n) => { const o = ocs(n); return o ? mul(m, o) : m }

const list = (x) => (x ? [...x] : [])
const dec = (s) => String(s ?? '').replace(/\\U\+([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(+n)).replace(/%%c/gi, 'Ø').replace(/%%d/gi, '°').replace(/%%p/gi, '±').replace(/%%[uok]/gi, '').replace(/%%%/g, '%')

// ── 그릴 목록 하나 (모형 공간, 배치 하나마다) ──
class Out {
  constructor(st) { this.st = st; this.fills = []; this.hatches = []; this.texts = []; this.strokes = new Map(); this.rays = []; this.boxes = [] }
  room(n) { this.st.points += n; if (this.st.points > MAX_POINTS) { this.st.more = true; return false } return true }
  // pts: [x0,y0,x1,y1…] 도면 좌표
  line(pts, s, ww = 0) {
    if (pts.length < 4 || !this.room(pts.length / 2)) return
    const key = `${s.c}|${s.w}|${s.l}|${ww}|${s.d ? s.d.join(',') : ''}`
    let q = this.strokes.get(key)
    // 덩어리를 작게 나눠 두면 화면 밖의 것은 건너뛸 수 있다
    if (!q || q.p.length > 6000) { q = { t: 's', c: s.c, w: s.w, l: s.l, ww, d: s.d, p: [], n: [] }; this.strokes.set(key, q); this.fills.push(q) }
    for (const v of pts) q.p.push(v)
    q.n.push(pts.length / 2)
    this.box(pts)
  }
  fill(rings, s, a = 1) {
    const p = [], n = []
    for (const r of rings) if (r.length >= 6) { for (const v of r) p.push(v); n.push(r.length / 2) }
    if (!n.length || !this.room(p.length / 2)) return null
    const q = { t: 'f', c: s.c, l: s.l, a, p, n }
    this.hatches.push(q); this.box(p)
    return q
  }
  text(q, s, box) { if (this.room(4)) { this.texts.push({ t: 't', c: s.c, l: s.l, ...q, b: box }); this.box([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], box) } }
  box(p, b) {
    if (!b) {
      b = [Infinity, Infinity, -Infinity, -Infinity]
      for (let i = 0; i < p.length; i += 2) { const x = p[i], y = p[i + 1]; if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y }
    }
    if (b.every(Number.isFinite)) this.boxes.push(b)
  }
  done() {
    const all = this.boxes
    let box = null, fit = null
    if (all.length) {
      const span = (bs) => bs.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity])
      box = fit = span(all)
      // 멀리 떨어진 점 하나 때문에 도면이 깨알같이 보이지 않게, 대부분이 모인 곳에 맞춘다
      if (all.length > 9) {
        const at = (i, q) => { const v = all.map((b) => (b[i] + b[i + 2]) / 2).sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.floor(q * v.length))] }
        const x0 = at(0, 0.1), x1 = at(0, 0.9), y0 = at(1, 0.1), y1 = at(1, 0.9), r = 3 * Math.max(x1 - x0, y1 - y0)
        if (r > 0 && Math.max(box[2] - box[0], box[3] - box[1]) > r * 5) {
          const near = all.filter((b) => b[0] > x0 - r && b[2] < x1 + r && b[1] > y0 - r && b[3] < y1 + r)
          if (near.length) fit = span(near)
        }
      }
      const far = Math.max(fit[2] - fit[0], fit[3] - fit[1], 1) * 4, cx = (fit[0] + fit[2]) / 2, cy = (fit[1] + fit[3]) / 2
      for (const r of this.rays) { // 끝없는 선
        const k = far + Math.hypot(r.x - cx, r.y - cy)
        this.line([r.x - (r.both ? r.dx * k : 0), r.y - (r.both ? r.dy * k : 0), r.x + r.dx * k, r.y + r.dy * k], r.s)
      }
    }
    // 면을 먼저, 그 위에 선, 맨 위에 글자
    const ops = [...this.hatches, ...this.fills, ...this.texts], move = []
    for (const o of ops) {
      if (!o.p) continue
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (let i = 0; i < o.p.length; i += 2) { const x = o.p[i], y = o.p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
      o.b = [x0, y0, x1, y1]
      o.p = Float64Array.from(o.p); o.n = Uint32Array.from(o.n)
      move.push(o.p.buffer, o.n.buffer)
    }
    return { ops, box, fit, move }
  }
}

// ── 곡선을 짧은 선으로 ──
const arcPts = (m, cx, cy, cz, r, a0, sweep) => {
  const n = Math.max(24, Math.ceil(Math.abs(sweep) * 11)), out = []
  for (let i = 0; i <= n; i++) { const a = a0 + (sweep * i) / n, x = cx + r * Math.cos(a), y = cy + r * Math.sin(a); out.push(px(m, x, y, cz), py(m, x, y, cz)) }
  return out
}
const TAU = Math.PI * 2
const ccw = (a0, a1) => { let s = (a1 - a0) % TAU; if (s <= 1e-9) s += TAU; return s }
// 호로 부푼 변(bulge)이 있는 폴리선 → 점 목록 [x,y,…] (자기 좌표계)
const bulged = (vs, closed) => {
  const out = [], n = vs.length
  for (let i = 0; i < n; i++) {
    const a = vs[i], b = vs[(i + 1) % n]
    out.push(a.x, a.y)
    if (!a.b || (!closed && i === n - 1)) continue
    const dx = b.x - a.x, dy = b.y - a.y, ch = Math.hypot(dx, dy)
    if (!ch) continue
    const sw = 4 * Math.atan(a.b), r = ch / 2 / Math.sin(sw / 2), h = r * Math.cos(sw / 2)
    const cx = (a.x + b.x) / 2 - (dy / ch) * h, cy = (a.y + b.y) / 2 + (dx / ch) * h, a0 = Math.atan2(a.y - cy, a.x - cx), k = Math.max(8, Math.ceil(Math.abs(sw) * 11))
    for (let j = 1; j < k; j++) { const t = a0 + (sw * j) / k; out.push(cx + Math.abs(r) * Math.cos(t), cy + Math.abs(r) * Math.sin(t)) }
  }
  if (closed && n) out.push(vs[0].x, vs[0].y)
  return out
}
const flat = (m, p, z = 0) => { const o = new Array(p.length); for (let i = 0; i < p.length; i += 2) { o[i] = px(m, p[i], p[i + 1], z); o[i + 1] = py(m, p[i], p[i + 1], z) } return o }
const flat3 = (m, ps) => ps.flatMap((p) => [px(m, p.x, p.y, p.z || 0), py(m, p.x, p.y, p.z || 0)])
// 조절점으로 된 곡선 (de Boor)
function nurbs({ controlPoints: cp, knots, weights, degree: k, fitPoints }) {
  cp = list(cp)
  if (cp.length < 2 || knots.length < cp.length + k + 1) return cp.length > 1 ? cp : list(fitPoints)
  const n = cp.length, u0 = knots[k], u1 = knots[n], cnt = Math.min(2000, Math.max(24, n * 8)), out = []
  for (let i = 0; i <= cnt; i++) {
    const u = i === cnt ? u1 : u0 + ((u1 - u0) * i) / cnt
    let s = k
    while (s < n - 1 && u >= knots[s + 1]) s++
    const d = []
    for (let j = 0; j <= k; j++) { const c = cp[s - k + j], w = weights?.[s - k + j] || 1; d.push([c.x * w, c.y * w, (c.z || 0) * w, w]) }
    for (let r = 1; r <= k; r++) for (let j = k; j >= r; j--) {
      const lo = knots[s - k + j], hi = knots[s + 1 + j - r], a = hi > lo ? (u - lo) / (hi - lo) : 0
      for (let q = 0; q < 4; q++) d[j][q] = (1 - a) * d[j - 1][q] + a * d[j][q]
    }
    out.push({ x: d[k][0] / d[k][3], y: d[k][1] / d[k][3], z: d[k][2] / d[k][3] })
  }
  return out
}

// 지나는 점만 적힌 곡선: 점들을 부드럽게 잇는다 (Catmull-Rom)
function through(f, closed) {
  const n = f.length, out = []
  if (n < 3) return list(f)
  const at = (i) => (closed ? f[(i + n) % n] : f[Math.min(n - 1, Math.max(0, i))])
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2)
    const mix = (k, t) => (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t) / 2
    for (let j = 0; j < 12; j++) out.push({ x: mix('x', j / 12), y: mix('y', j / 12), z: b.z || 0 })
  }
  out.push(closed ? out[0] : f[n - 1])
  return out
}

// ── 물체 풀기 ──
const NAMES = 'Arc Circle Line Ellipse Spline LwPolyline Polyline PolyfaceMesh PolygonMesh TextEntity AttributeDefinition MText Hatch Insert Dimension Solid Face3D Leader MultiLeader MLine Point XLine Ray Viewport RasterImage Wipeout PdfUnderlay Solid3D Region CadBody Surface Mesh Tolerance'.split(' ')
const is = Object.fromEntries(NAMES.map((n) => [n, (e) => !!A[n] && e instanceof A[n]]))

class Reader {
  constructor(doc) {
    this.doc = doc
    this.st = { points: 0, more: false, notes: new Set() }
    this.layers = new Map() // 이름 → 번호 (배치 창마다 끈 레이어를 가린다)
    this.lts = doc.header?.lineTypeScale || 1
  }
  rgb(c) {
    if (typeof c.getRgb !== 'function') return FG // 읽기에서 색이 숫자로만 남은 드문 경우
    return c.isTrueColor || c.index !== 7 ? (([r, g, b]) => (r << 16) | (g << 8) | b)(c.getRgb()) : FG
  }
  // ctx: { m 행렬, c 블록 색, layer 블록이 놓인 레이어, lw 블록 선 굵기, depth }
  style(e, ctx) {
    let ly = e.layer
    if (ctx.layer && (!ly || ly.name === '0')) ly = ctx.layer // 0번 레이어에 그린 블록 내용은 블록이 놓인 레이어를 따른다
    if (ly && (!ly.isOn || ly.layerFlags & 1)) return null
    const col = e.color, lw0 = e.lineWeight
    const c = !col || col.isByLayer ? (ly ? this.rgb(ly.color) : FG) : col.isByBlock ? ctx.c : this.rgb(col)
    const lw = lw0 === -2 ? ctx.lw : lw0 === -1 ? ly?.lineWeight ?? -3 : lw0
    let l = this.layers.get(ly?.name)
    if (l === undefined) this.layers.set(ly?.name, (l = this.layers.size))
    return { c, l, lw, w: lw >= 70 ? 3 : lw >= 35 ? 2 : 1, layer: ly }
  }
  dash(e, s, m) {
    let lt = e.lineType
    if (!lt || /^bylayer$/i.test(lt.name)) lt = s.layer?.lineType
    const seg = lt && !/^(continuous|byblock)$/i.test(lt.name) ? list(lt.segments) : []
    if (!seg.length) return s
    const k = this.lts * (e.lineTypeScale || 1) * Math.hypot(m[0], m[4]), d = seg.map((x) => Math.abs(x.length) * k)
    if (seg[0].length < 0) d.push(d.shift())
    if (d.length % 2) d.push(...d)
    return d.some((x) => x > 0) ? { ...s, d } : s
  }
  block(rec, ctx, out) {
    if (!rec) return
    if (rec.blockFlags & 12) this.st.notes.add('xref')
    for (const e of rec.entities) { if (this.st.more) return; this.safe(e, ctx, out) }
  }
  safe(e, ctx, out) { try { this.entity(e, ctx, out) } catch (x) { this.st.bad = (this.st.bad || 0) + 1; if (this.st.bad < 5) console.warn('cad', e?.constructor?.name, x) } }

  entity(e, ctx, out) {
    if (e.isInvisible) return
    const isInsert = is.Insert(e)
    const st = this.style(e, ctx)
    if (!st) return
    const m = ctx.m
    const s = isInsert || is.TextEntity(e) || is.MText(e) || is.Hatch(e) ? st : this.dash(e, st, m)

    if (is.Line(e)) return out.line(flat3(m, [e.startPoint, e.endPoint]), s)
    if (is.Arc(e)) { const o = inOcs(m, e.normal), c = e.center; return out.line(arcPts(o, c.x, c.y, c.z, e.radius, e.startAngle, ccw(e.startAngle, e.endAngle)), s) }
    if (is.Circle(e)) { const o = inOcs(m, e.normal), c = e.center; return out.line(arcPts(o, c.x, c.y, c.z, e.radius, 0, TAU), s) }
    if (is.Ellipse(e)) return out.line(flat3(m, this.ellipse(e)), s)
    if (is.Spline(e)) { const p = e.controlPoints.length ? nurbs(e) : through(e.fitPoints, e.isClosed); return out.line(flat3(m, p), s) }
    if (is.LwPolyline(e)) return this.wide(e.vertices.map((v) => ({ x: v.location.x, y: v.location.y, b: v.bulge, w0: v.startWidth || e.constantWidth, w1: v.endWidth || e.constantWidth })), e.isClosed, inOcs(m, e.normal), e.elevation || 0, s, out)
    if (is.PolyfaceMesh(e)) {
      const vs = list(e.vertices).filter((v) => v.location).map((v) => v.location)
      for (const f of e.faces || []) this.face([f.index1, f.index2, f.index3, f.index4].filter(Boolean).map((i) => ({ p: vs[Math.abs(i) - 1], hide: i < 0 })), m, s, out)
      return
    }
    if (is.PolygonMesh(e)) return out.line(flat3(m, list(e.vertices).map((v) => v.location).filter(Boolean)), s)
    if (is.Polyline(e)) {
      const vs = list(e.vertices).filter((v) => v.location && !(v.flags & 16)) // 16: 곡선의 조절점
      if (vs.some((v) => 'bulge' in v && v.constructor !== A.Vertex3D) && !(e.flags & 8)) return this.wide(vs.map((v) => ({ x: v.location.x, y: v.location.y, b: v.bulge, w0: v.startWidth || e.startWidth, w1: v.endWidth || e.endWidth })), e.isClosed, inOcs(m, e.normal), e.elevation || 0, s, out)
      const p = vs.map((v) => v.location)
      if (e.isClosed && p.length) p.push(p[0])
      return out.line(flat3(m, p), s)
    }
    if (is.AttributeDefinition(e)) { if (ctx.depth && !(e.flags & 2)) return; return this.text(e, ctx.depth ? e.value : e.tag, m, s, out) }
    if (is.TextEntity(e)) { if (e.flags & 1 && 'tag' in e) return; if (e.mText?.value) return this.mtext(e.mText, m, s, out); return this.text(e, e.value, m, s, out) }
    if (is.MText(e)) return this.mtext(e, m, s, out)
    if (is.Hatch(e)) return this.hatch(e, m, s, out)
    if (isInsert) return this.insert(e, ctx, s, out)
    if (is.Dimension(e)) { // 치수 모양은 캐드가 이름 없는 블록에 미리 그려 둔다
      if (!e.block) try { e.updateBlock() } catch { /* 모양이 없는 치수 */ }
      return this.block(e.block, { ...ctx, c: s.c, layer: s.layer, lw: s.lw, depth: ctx.depth + 1 }, out)
    }
    if (is.Solid(e)) return out.fill([flat3(inOcs(m, e.normal), [e.firstCorner, e.secondCorner, e.fourthCorner, e.thirdCorner])], s)
    if (is.Face3D(e)) return this.face([e.firstCorner, e.secondCorner, e.thirdCorner, e.fourthCorner].map((p, i) => ({ p, hide: e.flags & (1 << i) })), m, s, out)
    if (is.MultiLeader(e)) return this.mleader(e, ctx, s, out)
    if (is.Leader(e)) {
      const p = flat3(m, e.vertices)
      out.line(p, s)
      const d = e.style
      if (e.arrowHeadEnabled) this.arrow(p, (d?.arrowSize || 2.5) * (d?.scaleFactor || 1) * Math.hypot(m[0], m[4]), s, out)
      return
    }
    if (is.MLine(e)) return this.mline(e, m, s, out)
    if (is.Point(e)) { const p = e.location; if (/^defpoints$/i.test(s.layer?.name || '')) return; return out.line(flat3(m, [p, p]), { ...s, d: null, w: 3 }) }
    if (is.XLine(e) || is.Ray(e)) {
      const p = e.firstPoint || e.startPoint, d = unit(e.direction)
      if (d) { const x = m[0] * d.x + m[1] * d.y + m[2] * d.z, y = m[4] * d.x + m[5] * d.y + m[6] * d.z, l = Math.hypot(x, y); if (l) out.rays.push({ x: px(m, p.x, p.y, p.z), y: py(m, p.x, p.y, p.z), dx: x / l, dy: y / l, both: is.XLine(e), s: { ...s, d: null } }) }
      return
    }
    if (is.Viewport(e) || is.Wipeout(e)) return
    if (is.RasterImage(e) || is.PdfUnderlay(e)) { // 그림은 도면 파일 밖에 따로 있어서 자리만 보여 준다
      this.st.notes.add('image')
      const { insertPoint: p, uVector: u, vVector: v, size: z } = e
      if (u && v && z) { const q = (a, b) => ({ x: p.x + u.x * a + v.x * b, y: p.y + u.y * a + v.y * b, z: p.z }); out.line(flat3(m, [q(0, 0), q(z.x, 0), q(z.x, z.y), q(0, z.y), q(0, 0)]), s) }
      return
    }
    if (is.Mesh(e)) {
      for (const f of e.faces || []) this.face(list(f).map((i) => ({ p: e.vertices[i] })), m, s, out)
      return
    }
    // 토목·건축 전용 캐드가 만든 물체는 파일에 같이 저장된 겉모습으로 그린다
    if (e.proxyGeometries?.length) return this.proxy(e.proxyGeometries, ctx, s, out)
    this.st.notes.add(is.Solid3D(e) || is.Region(e) || is.CadBody(e) || is.Surface(e) ? 'solid' : 'other')
  }

  ellipse(e) {
    const a = e.majorAxisEndPoint, n = unit(e.normal) || { x: 0, y: 0, z: 1 }, b = cross(n, a), k = e.radiusRatio, c = e.center
    const t0 = e.startParameter || 0, sw = e.isFullEllipse ? TAU : ccw(t0, e.endParameter), cnt = Math.max(24, Math.ceil(sw * 11)), out = []
    for (let i = 0; i <= cnt; i++) { const t = t0 + (sw * i) / cnt, x = Math.cos(t), y = Math.sin(t) * k; out.push({ x: c.x + a.x * x + b.x * y, y: c.y + a.y * x + b.y * y, z: c.z }) }
    return out
  }
  // 두께가 있는 폴리선 (화살표처럼 점점 넓어지는 것도 있다)
  wide(vs, closed, m, z, s, out) {
    if (!vs.length) return
    const w = vs[0].w0 || 0, k = Math.hypot(m[0], m[4]), segs = closed ? vs.length : vs.length - 1
    let same = true, any = false
    for (let i = 0; i < segs; i++) { if (vs[i].w0 !== w || vs[i].w1 !== w) same = false; if (vs[i].w0 || vs[i].w1) any = true }
    if (same || !any) return out.line(flat(m, bulged(vs, closed), z), s, (any ? w : 0) * k)
    for (let i = 0; i < segs; i++) {
      const a = vs[i], b = vs[(i + 1) % vs.length], p = bulged([a, b], false), n = p.length / 2
      if (!a.w0 && !a.w1) { out.line(flat(m, p, z), s); continue }
      const L = [], R = []
      for (let j = 0; j < n; j++) {
        const i0 = Math.max(0, j - 1) * 2, i1 = Math.min(n - 1, j + 1) * 2, dx = p[i1] - p[i0], dy = p[i1 + 1] - p[i0 + 1], l = Math.hypot(dx, dy) || 1, h = ((a.w0 || 0) + ((a.w1 || 0) - (a.w0 || 0)) * (j / (n - 1))) / 2
        L.push(p[j * 2] - (dy / l) * h, p[j * 2 + 1] + (dx / l) * h); R.unshift(p[j * 2] + (dy / l) * h, p[j * 2 + 1] - (dx / l) * h)
      }
      out.fill([flat(m, [...L, ...R], z)], s)
    }
  }
  face(c, m, s, out) {
    const p = c.filter((x) => x.p)
    for (let i = 0; i < p.length; i++) if (!p[i].hide) out.line(flat3(m, [p[i].p, p[(i + 1) % p.length].p]), s)
  }
  arrow(p, size, s, out) {
    if (p.length < 4) return
    const dx = p[2] - p[0], dy = p[3] - p[1], l = Math.hypot(dx, dy)
    if (!l || !size) return
    const x = (dx / l) * size, y = (dy / l) * size
    out.fill([[p[0], p[1], p[0] + x - y / 6, p[1] + y + x / 6, p[0] + x + y / 6, p[1] + y - x / 6]], s)
  }
  insert(e, ctx, s, out) {
    const b = e.block
    if (b && ctx.depth < MAX_DEPTH) {
      const o = inOcs(ctx.m, e.normal), p = e.insertPoint, base = b.blockEntity?.basePoint || { x: 0, y: 0, z: 0 }
      const rows = is.Insert(e) && e.rowCount > 1 ? e.rowCount : 1, cols = e.columnCount > 1 ? e.columnCount : 1
      for (let r = 0; r < rows && !this.st.more; r++) for (let c = 0; c < cols && !this.st.more; c++) {
        let m = mul(mul(o, move(p.x, p.y, p.z)), turn(e.rotation || 0))
        if (r || c) m = mul(m, move(c * e.columnSpacing, r * e.rowSpacing))
        m = mul(mul(m, scale(e.xScale, e.yScale, e.zScale)), move(-base.x, -base.y, -base.z))
        this.block(b, { m, c: s.c, layer: s.layer, lw: s.lw, depth: ctx.depth + 1 }, out)
      }
    }
    for (const a of list(e.attributes)) this.safe(a, { ...ctx, c: s.c, layer: s.layer }, out)
  }
  mline(e, m, s, out) {
    const el = list(e.style?.elements), vs = e.vertices, closed = e.flags & 2
    if (!vs.length) return
    const rows = Math.max(1, ...vs.map((v) => v.segments.length))
    for (let i = 0; i < rows; i++) {
      const p = vs.map((v) => { const k = v.segments[i]?.parameters?.[0] ?? 0; return { x: v.position.x + v.miter.x * k, y: v.position.y + v.miter.y * k, z: v.position.z } })
      if (closed) p.push(p[0])
      const c = el[i]?.color
      out.line(flat3(m, p), c && !c.isByLayer && !c.isByBlock ? { ...s, c: this.rgb(c) } : s)
    }
  }
  mleader(e, ctx, s, out) {
    const d = e.contextData, m = ctx.m
    const col = (c) => (!c || c.isByBlock || c.isByLayer ? s.c : this.rgb(c)), ls = { ...s, c: col(e.lineColor) }
    const size = (d.arrowheadSize || e.arrowheadSize || 0) * Math.hypot(m[0], m[4])
    if (e.pathType !== 0) for (const r of d.leaderRoots || []) {
      const end = r.connectionPoint
      for (const l of r.lines) {
        const p = flat3(m, [...l.points, ...(end ? [end] : [])])
        out.line(p, ls); this.arrow(p, size, ls, out)
      }
      if (e.enableDogleg && end && r.direction && r.landingDistance) out.line(flat3(m, [end, { x: end.x + r.direction.x * r.landingDistance, y: end.y + r.direction.y * r.landingDistance, z: end.z }]), ls)
    }
    if (d.hasTextContents && d.textLabel) {
      const at = { 1: 1, 2: 2, 3: 3 }[d.textAttachmentPoint] || 1
      this.mtext({ value: d.textLabel, height: d.textHeight, insertPoint: d.textLocation, alignmentPoint: d.direction, rotation: d.textRotation, normal: d.textNormal, attachmentPoint: at, rectangleWidth: d.boundaryWidth, lineSpacing: d.lineSpacingFactor || 1, style: d.textStyle }, m, { ...s, c: col(d.textColor) }, out)
    }
    if (d.hasContentsBlock && d.blockContent) {
      const p = d.blockContentLocation, k = d.blockContentScale
      const bm = mul(mul(mul(inOcs(m, d.blockContentNormal), move(p.x, p.y, p.z)), turn(d.blockContentRotation || 0)), scale(k.x, k.y, k.z))
      const bctx = { m: bm, c: col(d.blockContentColor), layer: s.layer, lw: s.lw, depth: ctx.depth + 1 }
      this.block(d.blockContent, bctx, out)
      for (const a of e.blockAttributes || []) if (a.attributeDefinition) this.text(a.attributeDefinition, a.text, bm, { ...s, c: bctx.c }, out)
    }
  }
  proxy(list0, ctx, s, out) {
    const G = A.GraphicsType, stack = []
    let m = ctx.m, st = s
    for (const g of list0) {
      const t = g.graphicsType
      if (g.points && g.points.length) { const p = [...g.points]; if (t === G.Polygon) p.push(p[0]); out.line(flat3(m, p), st) }
      else if (t === G.Circle) out.line(arcPts(inOcs(m, g.normal), g.center.x, g.center.y, g.center.z, g.radius, 0, TAU), st)
      else if (t === G.CircularArc) { const v = g.startVectorDirection; out.line(arcPts(m, g.center.x, g.center.y, g.center.z, g.radius, Math.atan2(v.y, v.x), g.sweepAngle * (g.normal?.z < 0 ? -1 : 1)), st) }
      else if (t === G.CircularArc3Pt || t === G.CirclePt3) out.line(flat3(m, [g.point1, g.point2, g.point3]), st)
      else if (t === G.Shell) for (const f of g.faces) out.line(flat3(m, [...f, f[0]].map((i) => g.vertices[i]).filter(Boolean)), st)
      else if (t === G.SubentColor && g.value > 0 && g.value < 256) st = { ...st, c: g.value === 7 ? FG : (([r, gg, b]) => (r << 16) | (gg << 8) | b)(A.Color.getIndexRGB(g.value)) }
      else if (t === G.PushModelTransform || t === G.PushModelTransform2) { const x = g.matrix; stack.push(m); if (x) m = mul(m, [x.m00, x.m01, x.m02, x.m03, x.m10, x.m11, x.m12, x.m13, x.m20, x.m21, x.m22, x.m23]) }
      else if (t === G.PopModelTransform) m = stack.pop() || ctx.m
      if (typeof g.text === 'string' && g.text && (g.startPoint || g.position)) {
        const p = g.startPoint || g.position, d = g.textDirection || { x: 1, y: 0, z: 0 }
        this.put({ s: dec(g.text), ax: 0, ay: 0 }, mul(mul(mul(m, move(p.x, p.y, p.z)), turn(Math.atan2(d.y, d.x))), scale(g.height || 1, g.height || 1)), g.text.length, 1, st, out)
      }
    }
  }

  // ── 글자. m 은 글자 높이를 1 로 본 자리에서 도면 좌표로 가는 행렬 ──
  put(q, m, w, h, s, out) {
    const x0 = -w * (q.ax || 0), pts = [[x0, -h], [x0 + w, -h], [x0 + w, h], [x0, h]].map(([x, y]) => [px(m, x, y, 0), py(m, x, y, 0)])
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
    if (![...xs, ...ys].every(Number.isFinite)) return
    out.text({ ...q, m: [m[0], m[4], m[1], m[5], m[3], m[7]] }, s, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])
  }
  text(e, raw, m, s, out) {
    const v = dec(raw)
    if (!v.trim() || !e.height) return
    const H = e.horizontalAlignment, V = e.verticalAlignment, fit = H === 3 || H === 5
    const p = (H || V) && !fit ? e.alignmentPoint : e.insertPoint, q = e.alignmentPoint
    let rot = e.rotation || 0, w = 0
    if (fit) { const dx = q.x - p.x, dy = q.y - p.y; w = Math.hypot(dx, dy) / e.height; if (w) rot = Math.atan2(dy, dx) }
    let t = mul(mul(inOcs(m, e.normal), move(p.x, p.y, p.z || 0)), turn(rot))
    const mir = e.mirror || 0
    t = mul(t, scale(e.height * (mir & 2 ? -1 : 1), e.height * (mir & 4 ? -1 : 1)))
    if (e.obliqueAngle) t = mul(t, [1, Math.tan(e.obliqueAngle), 0, 0, 0, 1, 0, 0, 0, 0, 1, 0])
    const wf = e.widthFactor || 1
    this.put({ s: v, ax: H === 1 || H === 4 ? 0.5 : H === 2 ? 1 : 0, ay: H === 4 ? 2 : V || 0, wf, fit: w, shx: this.shx(e.style) }, t, w || v.length * wf, 1.2, s, out)
  }
  shx(st) { return !/\.(ttf|ttc|otf)$/i.test(st?.filename || '') && !(st?.trueType > 0) }
  mtext(e, m, s, out) {
    const h = e.height || 1, lines = this.runs(String(e.value ?? ''), e.style?.width || 1, h)
    if (!lines.some((l) => l.some((r) => r.s.trim()))) return
    const p = e.insertPoint, d = e.alignmentPoint && unit(e.alignmentPoint), n = unit(e.normal || { z: 1 }) || { x: 0, y: 0, z: 1 }
    const x = d || { x: Math.cos(e.rotation || 0), y: Math.sin(e.rotation || 0), z: 0 }, y = cross(n, x)
    const t = mul(m, [x.x * h, y.x * h, 0, p.x, x.y * h, y.y * h, 0, p.y, x.z * h, y.z * h, 0, p.z || 0])
    const at = (e.attachmentPoint || 1) - 1, wid = (e.rectangleWidth || 0) / h
    const long = Math.max(...lines.map((l) => l.reduce((a, r) => a + r.s.length * r.k * r.w, 0))), rows = lines.length + (wid ? lines.reduce((a, l) => a + Math.floor(l.reduce((b, r) => b + r.s.length * r.k * r.w * 0.8, 0) / wid), 0) : 0)
    this.put({ lines, ax: (at % 3) / 2, ay: Math.floor(at / 3), wid, ls: e.lineSpacing || 1, shx: this.shx(e.style), mt: 1 }, t, wid ? Math.min(long, wid * 1.2) : long, rows * 1.7 * (e.lineSpacing || 1), s, out)
  }
  // 여러 줄 글자의 서식 글자(\P 줄바꿈, \H 크기, \C 색 …)를 푼다 → [[{ s, k 크기, w 폭, c 색 }]]
  runs(v, width, h) {
    v = v.replace(/\r\n?|\n/g, '\\P')
    const lines = [[]], stack = []
    let st = { k: 1, w: width, c: null }, buf = ''
    const flush = () => { if (buf) lines[lines.length - 1].push({ s: dec(buf), ...st }); buf = '' }
    for (let i = 0; i < v.length; i++) {
      const ch = v[i]
      if (ch === '{') { flush(); stack.push(st); continue }
      if (ch === '}') { flush(); st = stack.pop() || st; continue }
      if (ch === '^') { const n = v[i + 1]; if (n === 'I') { buf += '    '; i++; continue } if (n === 'J') { flush(); lines.push([]); i++; continue } if (n === 'M') { i++; continue } if (n === ' ') { buf += '^'; i++; continue } }
      if (ch !== '\\') { buf += ch; continue }
      const c = v[++i]
      if (c === 'P' || c === 'N' || c === 'X') { flush(); lines.push([]) }
      else if (c === '~') buf += '\u00a0'
      else if (c === '\\' || c === '{' || c === '}') buf += c
      else if (c === 'U' && v[i + 1] === '+') { buf += '\\U+' + v.slice(i + 2, i + 6); i += 5 }
      else if (c === 'M' && v[i + 1] === '+') { // \M+nXXXX: 코드페이지 글자 (4 = 한국어)
        const b = [parseInt(v.slice(i + 3, i + 5), 16), parseInt(v.slice(i + 5, i + 7), 16)]
        try { buf += new TextDecoder({ 1: 'shift_jis', 2: 'big5', 3: 'euc-kr', 4: 'euc-kr', 5: 'gbk' }[v[i + 2]] || 'euc-kr').decode(Uint8Array.from(b)) } catch { /* 모르는 글자 */ }
        i += 6
      } else if ('LlOoKk'.includes(c)) { /* 밑줄 등은 안 그린다 */ }
      else if (c && 'fFHWCcTQASp'.includes(c)) {
        const end = v.indexOf(';', i)
        if (end < 0) break
        const a = v.slice(i + 1, end)
        i = end
        if (c === 'S') { const f = a.replace(/\^ /g, '^').split(/(?<!\\)[/^#]/); buf += f.filter((x) => x.trim()).join(a.includes('^') ? ' ' : '/'); continue }
        flush()
        if (c === 'H') { const n = parseFloat(a); if (n > 0) st = { ...st, k: /x$/i.test(a) ? st.k * n : n / h } }
        else if (c === 'W') st = { ...st, w: parseFloat(a) || 1 }
        else if (c === 'C') { const n = +a; st = { ...st, c: n > 0 && n < 256 ? (n === 7 ? FG : (([r, g, b]) => (r << 16) | (g << 8) | b)(A.Color.getIndexRGB(n))) : null } }
        else if (c === 'c') { const n = +a; if (n >= 0) st = { ...st, c: ((n & 255) << 16) | (n & 0xff00) | ((n >> 16) & 255) } }
      } else if (c) buf += c
    }
    flush()
    return lines
  }

  hatch(e, m, s, out) {
    const o = inOcs(m, e.normal), z = e.elevation || 0, rings = []
    for (const b of e.paths) {
      let r = []
      const add = (p) => { // 변마다 방향이 뒤집혀 있을 수 있어서 가까운 끝끼리 잇는다
        const n = r.length
        if (n && p.length >= 4) { const d = (i) => Math.hypot(p[i] - r[n - 2], p[i + 1] - r[n - 1]); if (d(p.length - 2) < d(0) - 1e-9) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); p = q } }
        for (const v of p) r.push(v)
      }
      for (const g of b.edges) {
        const k = g.type
        if (k === 0) { if (r.length) { rings.push(r); r = [] } add(bulged(g.vertices.map((v) => ({ x: v.x, y: v.y, b: v.z })), true)) }
        else if (k === 1) {
          const a = [g.start.x, g.start.y, g.end.x, g.end.y]
          // 첫 변의 방향은 다음 변을 보고 정한다
          if (!r.length && b.edges[1]?.type === 1) { const q = b.edges[1], near = (x, y) => Math.min(Math.hypot(x - q.start.x, y - q.start.y), Math.hypot(x - q.end.x, y - q.end.y)); if (near(a[0], a[1]) < near(a[2], a[3])) a.push(...a.splice(0, 2)) }
          add(a)
        } else if (k === 2) {
          const sg = g.counterClockWise ? 1 : -1, sw = ccw(g.startAngle, g.endAngle)
          add(arcPts(I, g.center.x, g.center.y, 0, g.radius, sg * g.startAngle, sg * sw))
        } else if (k === 3) {
          const sg = g.counterClockWise ? 1 : -1, sw = ccw(g.startAngle, g.endAngle), a = g.majorAxisEndPoint, q = g.minorToMajorRatio, p = []
          for (let i = 0; i <= 48; i++) { const t = sg * (g.startAngle + (sw * i) / 48), x = Math.cos(t), y = Math.sin(t) * q; p.push(g.center.x + a.x * x - a.y * y, g.center.y + a.y * x + a.x * y) }
          add(p)
        } else add(nurbs({ ...g, controlPoints: g.controlPoints.map((c) => ({ x: c.x, y: c.y })), knots: g.knots, weights: g.isRational ? g.controlPoints.map((c) => c.z) : null, degree: g.degree, fitPoints: g.fitPoints }).flatMap((p) => [p.x, p.y]))
      }
      if (r.length) rings.push(r)
    }
    const w = rings.map((r) => flat(o, r, z))
    if (e.isSolid || !e.pattern?.lines?.length) return out.fill(w, s, e.gradientColor?.enabled ? 0.5 : 1)
    const q = out.fill(w, s)
    if (!q) return
    q.t = 'h'
    const v = (x, y) => [o[0] * x + o[1] * y, o[4] * x + o[5] * y]
    q.h = e.pattern.lines.map((l) => {
      const c = Math.cos(l.angle), n = Math.sin(l.angle), [ux, uy] = v(c, n), k = Math.hypot(ux, uy) || 1, [ox, oy] = v(l.offset.x, l.offset.y)
      return { x: px(o, l.basePoint.x, l.basePoint.y, z), y: py(o, l.basePoint.x, l.basePoint.y, z), ux: ux / k, uy: uy / k, ox, oy, d: list(l.dashLengths).map((x) => x * k) }
    })
  }

  // ── 배치(종이) 하나: 종이 위에 그린 것 + 모형 공간을 비춰 보는 창 ──
  sheet(layout) {
    const out = new Out(this.st), views = []
    const ents = list(layout.associatedBlock.entities)
    for (const e of ents) {
      if (!is.Viewport(e)) { this.safe(e, { m: I, c: FG, layer: null, lw: -3, depth: 0 }, out); continue }
      if (e.representsPaper || e.id === 1 || e.status & 131072 || !e.viewHeight || !e.height) continue
      const d = e.viewDirection
      const c = e.center, r = [c.x - e.width / 2, c.y - e.height / 2, c.x + e.width / 2, c.y + e.height / 2]
      const s = this.style(e, { c: FG })
      if (s) out.line([r[0], r[1], r[2], r[1], r[2], r[3], r[0], r[3], r[0], r[1]], s)
      else out.box(null, r)
      if (d && (Math.abs(d.x) > 1e-6 || Math.abs(d.y) > 1e-6)) { this.st.notes.add('solid'); continue }
      const k = e.height / e.viewHeight, a = e.twistAngle || 0, cs = Math.cos(a) * k, sn = Math.sin(a) * k, t = e.viewTarget || { x: 0, y: 0 }
      views.push({ clip: r, off: list(e.frozenLayers).map((l) => l.name), m: [cs, sn, -sn, cs, c.x - e.viewCenter.x * k - (cs * t.x - sn * t.y), c.y - e.viewCenter.y * k - (sn * t.x + cs * t.y)], k })
    }
    return { name: layout.name, paper: true, views, ...out.done() }
  }
}

// 2007 보다 오래된 dxf 는 한글이 완성형(cp949)이다. 읽는 쪽이 한글 코드를 놓쳐서, 미리 utf-8 로 바꿔 넘긴다
function toUtf8(u8) {
  const head = new TextDecoder('latin1').decode(u8.subarray(0, 65536))
  if (/^AutoCAD Binary/.test(head)) return u8
  const val = (n) => head.match(new RegExp('\\$' + n + '\\s+\\d+\\s+(\\S+)'))?.[1] || ''
  if (+val('ACADVER').slice(2) >= 1021) return u8
  const page = val('DWGCODEPAGE').toUpperCase(), name = { ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_950: 'big5', ANSI_949: 'euc-kr', KSC5601: 'euc-kr', JOHAB: 'euc-kr' }[page]
  let text = null
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(u8) } catch { /* utf-8 이 아니다 */ }
  if (text == null && name) text = new TextDecoder(name).decode(u8)
  // 코드가 영문으로 잘못 적힌 한글 도면도 많다
  if (text == null) { const t = new TextDecoder('euc-kr').decode(u8); if (/[가-힣]{2}/.test(t)) text = t }
  if (text == null) return u8
  return new TextEncoder().encode(text.replace(/(\$DWGCODEPAGE\s+\d+\s+)\S+/, '$1UTF-8'))
}

self.onmessage = ({ data: { buf, dxf } }) => {
  try {
    const u8 = new Uint8Array(buf), head = String.fromCharCode(...u8.subarray(0, 6))
    // 이름과 속이 다른 파일도 있다 (dwg 를 dxf 로 이름만 바꾼 것)
    const isDwg = /^AC1\d{3}|^AC[0-9.]+/.test(head)
    if (!isDwg && !dxf) throw new Error('not a drawing')
    const rd = isDwg ? new A.DwgReader(buf) : new A.DxfReader(toUtf8(u8))
    const doc = rd.read()
    const r = new Reader(doc), out = new Out(r.st)
    for (const e of doc.modelSpace.entities) { if (r.st.more) break; r.safe(e, { m: I, c: FG, layer: null, lw: -3, depth: 0 }, out) }
    const sheets = [{ name: '모형', views: [], ...out.done() }]
    for (const l of list(doc.layouts).filter((x) => x.isPaperSpace && x.associatedBlock).sort((a, b) => a.tabOrder - b.tabOrder)) {
      const s = r.sheet(l)
      if (s.ops.some((o) => o.t !== 's') || s.views.length || s.ops.length > 1) sheets.push(s)
    }
    for (const s of sheets) for (const v of s.views) v.off = v.off.map((n) => r.layers.get(n)).filter((x) => x !== undefined)
    const moves = sheets.flatMap((s) => { const m = s.move; delete s.move; return m })
    self.postMessage({ sheets, notes: [...r.st.notes], more: r.st.more, bad: r.st.bad || 0 }, moves)
  } catch (e) { self.postMessage({ error: String(e?.message || e) }) }
}
