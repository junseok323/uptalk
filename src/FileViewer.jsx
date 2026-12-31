// 한글·엑셀·워드·PDF·캐드·압축파일 보기 창. 채팅·업무·공지 어디서든 openViewer(url, name) 으로 열고, 닫으면 보던 큐엠톡 화면 그대로다
import { openModal } from './keypad.js'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { BROKEN, closeViewer, fail, getFile, kindOf, openInner, viewerStore } from './viewer.js'
import { readHwp } from './hwp.js'
import { readSheet } from './sheet.js'
import { readDocx } from './docx.js'
import { readPdf } from './pdf.js'
import { readCad, drawCad, fitView } from './cad.js'
import { readArchive } from './archive.js'
import { isNative, openUrl } from './platform.js'
import { sizeText } from './files.js'
import { openable, peekFile, withDownload } from './fileurl.js'
import { desktop } from './util.js'

// 압축파일 안의 사진과 글
async function readImage(url, _, name) {
  const buf = await getFile(url)
  const type = { png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }[name.split('.').pop().toLowerCase()] || 'image/jpeg'
  const src = URL.createObjectURL(new Blob([buf], { type }))
  const free = () => URL.revokeObjectURL(src)
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { free(); throw fail(BROKEN) }
  return { kind: 'image', src, width: img.naturalWidth, free }
}
async function readText(url) {
  const buf = await getFile(url)
  const part = buf.slice(0, 1e6)
  const u16 = new Uint8Array(part)
  let text
  if (u16[0] === 0xff && u16[1] === 0xfe) text = new TextDecoder('utf-16le').decode(part)
  // 자른 자리에서 글자가 반 토막 날 수 있어서 stream 으로 읽는다
  else try { text = new TextDecoder('utf-8', { fatal: true }).decode(part, { stream: true }) } catch { text = new TextDecoder('euc-kr').decode(part) }
  return { kind: 'text', text, more: buf.byteLength > part.byteLength, free: () => {} }
}
const READ = { hwp: readHwp, sheet: readSheet, docx: readDocx, pdf: readPdf, cad: readCad, archive: readArchive, image: readImage, text: readText }

// 압축파일 안의 파일 하나를 이 기기에 받는다 (PC·브라우저)
async function saveInner(load, name) {
  const u = URL.createObjectURL(new Blob([await load()])), a = document.createElement('a')
  a.href = u; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(u), 60000)
}

const clamp = (z) => Math.min(4, Math.max(0.5, z))

export function ViewerHost() {
  const cur = useSyncExternalStore(viewerStore.sub, viewerStore.get)
  return cur.map((c, i) => <Viewer key={i + ':' + (c.inner ? c.name : c.url)} {...c} />)
}

function Viewer({ url, name, inner, any, local }) {
  const dlg = useRef(null), box = useRef(null)
  const [doc, setDoc] = useState(null)
  const [msg, setMsg] = useState('여는 중…')
  const [err, setErr] = useState(null) // { message, retry }
  const [turn, setTurn] = useState(0) // 다시 시도
  const [zoom, setZoom] = useState(1) // 1 = 화면 너비에 맞춤
  const [page, setPage] = useState(1)
  const [tab, setTab] = useState(0) // 엑셀 시트
  const [say, setSay] = useState('') // 아래쪽 짧은 안내
  const cad = useRef(null) // 도면은 크기와 자리를 스스로 다룬다
  const pickTab = (i) => { setTab(i); box.current.scrollTo(0, 0) }

  // <dialog> 라서 업무 창 같은 다른 창 위에도 뜬다
  useEffect(() => { openModal(dlg.current) }, [])
  useEffect(() => {
    let live = true, d = null
    setErr(null); setMsg('여는 중…'); setTab(0)
    READ[kindOf(name, inner || any)](url, (step, n) => live && setMsg(step === 'engine' ? `파일 뷰어를 받는 중… ${n}% (처음 한 번만)` : '여는 중…'), name)
      .then((x) => { if (live) { d = x; setDoc(x) } else x.free() }, (e) => live && setErr(e.shown ? e : { message: '열지 못했어요.', retry: true }))
    return () => { live = false; setDoc(null); d?.free() }
  }, [url, turn])

  // 크기를 바꿔도 보던 자리를 지킨다
  const zoomTo = (f) => cad.current ? cad.current(f) : setZoom((z) => {
    const n = clamp(f(z)), b = box.current
    if (b && n !== z) {
      const x = (b.scrollLeft + b.clientWidth / 2) / b.scrollWidth, y = (b.scrollTop + b.clientHeight / 2) / b.scrollHeight
      requestAnimationFrame(() => { b.scrollLeft = x * b.scrollWidth - b.clientWidth / 2; b.scrollTop = y * b.scrollHeight - b.clientHeight / 2 })
    }
    return n
  })
  // 두 손가락으로 벌려 크게, PC 는 Ctrl+휠
  const bindZoom = (b) => { // 워드는 iframe 안쪽에도 단다
    let d0 = 0
    const dist = (e) => Math.hypot(e.touches[0].screenX - e.touches[1].screenX, e.touches[0].screenY - e.touches[1].screenY)
    const start = (e) => { d0 = e.touches.length === 2 ? dist(e) : 0 }
    const move = (e) => {
      if (!d0 || e.touches.length !== 2) return
      e.preventDefault()
      const d = dist(e), k = d / d0
      if (Math.abs(k - 1) > 0.03) { d0 = d; zoomTo((z) => z * k) }
    }
    const wheel = (e) => { if (e.ctrlKey) { e.preventDefault(); zoomTo((z) => z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)) } }
    b.addEventListener('touchstart', start, { passive: true }); b.addEventListener('touchmove', move, { passive: false }); b.addEventListener('wheel', wheel, { passive: false })
    return () => { b.removeEventListener('touchstart', start); b.removeEventListener('touchmove', move); b.removeEventListener('wheel', wheel) }
  }
  useEffect(() => bindZoom(box.current), []) // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    if (!doc?.pages) return
    const b = box.current, mid = b.getBoundingClientRect().top + b.clientHeight / 2
    const i = [...b.querySelectorAll('.hwpp')].findIndex((x) => x.getBoundingClientRect().bottom > mid)
    if (i >= 0) setPage(i + 1)
  }
  const dl = async (e) => {
    const now = peekFile(url)
    if (now && !isNative) { e.currentTarget.href = withDownload(now, name); return }
    e.preventDefault()
    openUrl(withDownload(await openable(url), name))
  }
  const save = (load, n) => { setSay('받는 중…'); saveInner(load, n).then(() => setSay(''), (e) => setSay(e.shown ? e.message : '받지 못했어요.')) }
  const tabs = doc?.kind === 'sheet' || doc?.kind === 'cad' ? doc.sheets : []

  return (
    <dialog ref={dlg} className={`hwpv ${desktop?.frameless ? 'frameless' : ''}`} aria-label="파일 보기" onCancel={(e) => { e.preventDefault(); closeViewer() }} onKeyDown={(e) => e.stopPropagation()}>
      <div className="hwpbar">
        <b data-notr title={name}>{name}</b>
        {doc?.pages && <span className="hwpn">{page} / {doc.pages.length}</span>}
        {doc && doc.kind !== 'archive' && <span className="hwpz">
          <button type="button" aria-label="작게" onClick={() => zoomTo((z) => z / 1.25)}>−</button>
          <button type="button" aria-label="화면에 맞추기" onClick={() => zoomTo(() => 1)}>{Math.round(zoom * 100)}%</button>
          <button type="button" aria-label="크게" onClick={() => zoomTo((z) => z * 1.25)}>+</button>
        </span>}
        {local ? null : inner ? !isNative && <button type="button" onClick={() => save(url, name)}>받기</button>
          : <a href="#" target="_blank" rel="noreferrer" onClick={dl}>받기</a>}
        <button type="button" className="hwpx" autoFocus onClick={closeViewer}>{inner ? '목록으로' : '닫기'}</button>
      </div>
      <div className={`hwpbox ${{ sheet: 'xlbox', cad: 'cadbox', archive: 'zipbox', text: 'xlbox' }[doc?.kind] || ''}`} ref={box} onScroll={onScroll}>
        {doc && !err ? <>
          {doc.kind === 'hwp' && doc.pages.map((p, i) => <HwpPage key={i} doc={doc} i={i} p={p} zoom={zoom} box={box} />)}
          {doc.kind === 'pdf' && doc.pages.map((p, i) => <PdfPage key={i} doc={doc} i={i} p={p} zoom={zoom} box={box} />)}
          {doc.kind === 'docx' && <DocxBody doc={doc} zoom={zoom} box={box} bindZoom={bindZoom} onBad={() => setErr({ message: BROKEN })} />}
          {doc.kind === 'cad' && doc.sheets[tab] && <CadBody key={tab} doc={doc} sheet={doc.sheets[tab]} api={cad} onZoom={setZoom} />}
          {doc.kind === 'archive' && <ArchiveBody doc={doc} onSave={save} />}
          {doc.kind === 'image' && <img className="imgv" src={doc.src} alt={name} draggable={false} style={{ width: `calc(min(100%, ${doc.width}px) * ${zoom})` }} />}
          {doc.kind === 'text' && <div className="txtv" style={{ zoom }} data-notr>{doc.more && <p className="xlnote">글이 아주 길어서 앞부분만 보여요.</p>}<pre>{doc.text}</pre></div>}
          {doc.kind === 'sheet' && doc.sheets[tab] && <SheetBody key={tab} doc={doc} sheet={doc.sheets[tab]} zoom={zoom} box={box} />}
        </>
          : <div className="hwpmsg" role="status">
            <p>{err?.message || msg}</p>
            {err?.retry && <button type="button" onClick={() => setTurn((x) => x + 1)}>다시 열기</button>}
          </div>}
      </div>
      {say && <p className="hwpsay" role="status">{say}</p>}
      {tabs.length > 1 && <div className="xltabs" role="tablist" data-notr>
        {tabs.map((s, i) => <button key={i} type="button" role="tab" aria-selected={i === tab} onClick={() => pickTab(i)}>{s.name}</button>)}
      </div>}
    </dialog>
  )
}

// 화면 가까이 온 쪽만 true
function useNear(el, box) {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const o = new IntersectionObserver(([x]) => setNear(x.isIntersecting), { root: box.current, rootMargin: '1200px 0px' })
    o.observe(el.current)
    return () => o.disconnect()
  }, [el, box])
  return near
}
const pageStyle = (p, zoom) => ({ width: `calc(min(100%, ${Math.round(p.width * 1.25)}px) * ${zoom})`, aspectRatio: `${p.width} / ${p.height}` })

// 한글 한 쪽. SVG 를 <img> 로 보여 주므로 문서 안에 스크립트가 숨어 있어도 돌지 않는다
function HwpPage({ doc, i, p, zoom, box }) {
  const el = useRef(null)
  const near = useNear(el, box)
  const [src, setSrc] = useState(null)
  const [bad, setBad] = useState(false)
  useEffect(() => {
    if (!near) return
    let u = null
    try { u = URL.createObjectURL(new Blob([doc.svg(i)], { type: 'image/svg+xml' })); setSrc(u); setBad(false) } catch (e) { console.warn('hwp page', i, e); setBad(true) }
    return () => { setSrc(null); if (u) URL.revokeObjectURL(u) }
  }, [near, doc, i])
  return (
    <div className="hwpp" ref={el} style={pageStyle(p, zoom)}>
      {src && <img src={src} alt={`${i + 1}쪽`} draggable={false} onError={() => setBad(true)} />}
      {bad && <p className="hwpbad">이 쪽은 그리지 못했어요.</p>}
    </div>
  )
}

// PDF 한 쪽. 크기를 바꾸면 잠깐 늘려 보여 주다가 또렷하게 다시 그린다
function PdfPage({ doc, i, p, zoom, box }) {
  const el = useRef(null)
  const near = useNear(el, box)
  const [size, setSize] = useState(p)
  const [bad, setBad] = useState(false)
  useEffect(() => {
    if (!near) return
    let live = true, cancel = null
    const t = setTimeout(async () => {
      try {
        const s = await doc.size(i)
        if (!live) return
        setSize((o) => (o.width === s.width && o.height === s.height ? o : s))
        const c = document.createElement('canvas') // 다 그린 다음 바꿔 끼워야 깜빡이지 않는다
        await doc.draw(i, c, el.current.clientWidth, (f) => { cancel = f; if (!live) f() })
        if (!live) return
        el.current.querySelector('canvas')?.remove()
        el.current.prepend(c); setBad(false)
      } catch (e) { if (live) { console.warn('pdf page', i, e); setBad(true) } }
    }, el.current.querySelector('canvas') ? 200 : 0)
    return () => { live = false; clearTimeout(t); cancel?.() }
  }, [near, doc, i, zoom, size])
  // 멀어진 쪽의 그림은 버려서 휴대폰 메모리를 아낀다
  useEffect(() => { const e = el.current; if (!near) e.querySelectorAll('canvas').forEach((c) => { c.width = c.height = 0; c.remove() }) }, [near])
  return <div className="hwpp" ref={el} role="img" aria-label={`${i + 1}쪽`} style={pageStyle(size, zoom)}>{bad && <p className="hwpbad">이 쪽은 그리지 못했어요.</p>}</div>
}

// 워드. 스크립트를 막은(sandbox) iframe 안에 그려서 문서가 큐엠톡 화면을 건드리지 못한다
const DOCX_CSS = 'html,body{margin:0;background:transparent;overflow:hidden}body{width:max-content;font-family:"맑은 고딕","Malgun Gothic",Pretendard,"Apple SD Gothic Neo",sans-serif;color:#000}section.docx{background:#fff;margin:0 0 12px;box-shadow:0 1px 6px #0006;box-sizing:border-box;overflow:hidden}a{cursor:pointer}'
function DocxBody({ doc, zoom, box, onBad, bindZoom }) {
  const fr = useRef(null)
  const [size, setSize] = useState(null)
  const [boxW, setBoxW] = useState(0)
  useEffect(() => {
    const o = new ResizeObserver(() => box.current && setBoxW(box.current.clientWidth - 24))
    o.observe(box.current)
    return () => o.disconnect()
  }, [box])
  useEffect(() => {
    let live = true, o = null, off = null
    ;(async () => {
      try {
        const nodes = await doc.nodes()
        if (!live) return
        const d = fr.current.contentDocument
        const st = d.createElement('style'); st.textContent = DOCX_CSS
        d.body.append(...nodes); d.head.append(st)
        d.addEventListener('click', (e) => {
          const a = e.target.closest?.('a')
          if (!a) return
          e.preventDefault()
          if (/^(https?|mailto|tel):/i.test(a.href)) openUrl(a.href)
        })
        d.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeViewer() })
        off = bindZoom(d)
        const fit = () => live && setSize({ w: d.body.scrollWidth, h: d.body.scrollHeight })
        o = new fr.current.contentWindow.ResizeObserver(fit); o.observe(d.body)
        fit()
      } catch (e) { console.warn('docx draw', e); if (live) onBad() }
    })()
    return () => { live = false; o?.disconnect(); off?.() }
  }, [doc]) // eslint-disable-line react-hooks/exhaustive-deps
  const k = size ? Math.min(1.25, boxW / size.w) * zoom : 1
  return (
    <div className="docxv" style={size ? { width: size.w * k, height: size.h * k } : { visibility: 'hidden' }}>
      <iframe ref={fr} title="워드 문서" sandbox="allow-same-origin" scrolling="no" style={{ width: size?.w || 1200, height: size?.h || 800, transform: `scale(${k})` }} />
    </div>
  )
}

// 엑셀. 시트 하나를 표로 보여 준다. 긴 표는 내려가면서 조금씩 더 그린다
const STEP = 200
function SheetBody({ doc, sheet, zoom, box }) {
  const [n, setN] = useState(STEP)
  const end = useRef(null)
  useEffect(() => {
    if (n >= sheet.rows.length) return
    const o = new IntersectionObserver(([x]) => x.isIntersecting && setN((v) => v + STEP), { root: box.current, rootMargin: '1500px 0px' })
    o.observe(end.current)
    return () => o.disconnect()
  }, [n, sheet, box])
  if (!sheet.rows.length) return <div className="hwpmsg"><p>{sheet.extra ? '이 시트에는 그림이나 차트만 있어요. 파일을 받아서 봐 주세요.' : '빈 시트예요.'}</p></div>
  return (
    <div className="xlv" style={{ zoom }}>
      {(sheet.extra || sheet.more) && <p className="xlnote">{sheet.more ? '표가 아주 커서 앞부분만 보여요. ' : ''}{sheet.extra ? '그림과 차트는 여기서 안 보여요. ' : ''}전체는 [받기]로 받아서 봐 주세요.</p>}
      <table className={sheet.grid ? 'xlgrid' : ''} style={{ width: 40 + sheet.cols.reduce((a, b) => a + b, 0) }} data-notr>
        <colgroup><col style={{ width: 40 }} />{sheet.cols.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <thead><tr><th />{sheet.letters.map((l) => <th key={l}>{l}</th>)}</tr></thead>
        <tbody>{sheet.rows.slice(0, n).map((r) => (
          <tr key={r.n} style={{ height: r.h || 20 }}>
            <th>{r.n}</th>
            {r.cells.map((c, i) => <Cell key={i} c={c} next={r.cells[i + 1]} styles={doc.styles} />)}
          </tr>))}</tbody>
      </table>
      <div ref={end} />
    </div>
  )
}
function Cell({ c, next, styles }) {
  const s = { ...styles[c.s] }
  if (c.bg) { s.background = c.bg; s.color = c.fg }
  if (c.e != null) for (const k of ['borderRight', 'borderBottom']) if (styles[c.e]?.[k]) s[k] = styles[c.e][k]
  if (!s.textAlign) s.textAlign = c.n ? 'right' : c.m ? 'center' : 'left'
  // 엑셀처럼 긴 글자는 옆 칸이 비어 있으면 넘쳐서 보인다
  if (c.t && !c.n && !c.cs && s.textAlign === 'left' && s.whiteSpace !== 'pre-wrap' && next && !next.t) s.overflow = 'visible'
  return <td colSpan={c.cs} rowSpan={c.rs} style={s}>{c.t}</td>
}

// 압축파일 목록
function ArchiveBody({ doc, onSave }) {
  let dir = null
  return (
    <div className="zipv">
      <p className="zipn">파일 {doc.files.length}개. 누르면 여기서 바로 열려요.</p>
      <ul data-notr>{doc.files.map((f, i) => {
        const can = kindOf(f.name, true), head = f.dir !== dir && f.dir
        dir = f.dir
        const act = f.locked ? '암호' : can ? '열기' : isNative ? '여기서는 못 열어요' : '받기'
        return <li key={i}>
          {head && <h4>{f.dir}</h4>}
          <button type="button" disabled={f.locked || (!can && isNative)} onClick={() => (can ? openInner(f.load, f.name) : onSave(f.load, f.name))}>
            <i>{(f.name.match(/\.([^.]{1,5})$/)?.[1] || '파일').toUpperCase()}</i><b>{f.name}</b><small>{sizeText(f.size)}</small><em>{act}</em>
          </button>
        </li>
      })}</ul>
    </div>
  )
}

// 캐드 도면 한 장. 끌어서 옮기고, 휠이나 두 손가락으로 크게 본다
const CAD_BG = 'qm-cad-white'
function CadBody({ doc, sheet, api, onZoom }) {
  const cv = useRef(null)
  const [dark, setDark] = useState(() => localStorage.getItem(CAD_BG) !== '1')
  const bg = useRef(dark)
  const redraw = useRef(null)
  useEffect(() => { bg.current = dark; redraw.current?.() }, [dark])
  useEffect(() => {
    const c = cv.current
    let w = 0, h = 0, v = null, base = 1, frame = 0, timer = 0, cost = 0, shot = null // shot: 마지막으로 제대로 그린 자리
    const full = () => {
      frame = 0; clearTimeout(timer)
      if (!v) return
      const t = performance.now()
      drawCad(c, doc, sheet, v, w, h, bg.current)
      cost = performance.now() - t; shot = { ...v }
      c.style.transform = ''
    }
    // 큰 도면은 움직이는 동안 그려 둔 그림을 옮기고 늘리다가, 멈추면 또렷하게 다시 그린다
    const show = () => {
      if (cost < 30 || !shot) { frame ||= requestAnimationFrame(full); return }
      const r = v.k / shot.k
      c.style.transform = `translate(${v.x - shot.x * r}px,${v.y - shot.y * r}px) scale(${r})`
      clearTimeout(timer); timer = setTimeout(full, 140)
    }
    redraw.current = full
    const zoomAt = (r, x, y) => {
      const k = Math.min(base * 4000, Math.max(base * 0.2, v.k * r)), q = k / v.k
      v = { k, x: x - (x - v.x) * q, y: y - (y - v.y) * q }
      onZoom(k / base); show()
    }
    const fit = () => { v = fitView(sheet.fit || sheet.box, w, h); base = v.k; onZoom(1) }
    api.current = (f) => { if (v) { const z = v.k / base, n = f(z); if (n === 1) { fit(); show() } else zoomAt(n / z, w / 2, h / 2) } }
    const o = new ResizeObserver(() => {
      const nw = c.parentElement.clientWidth, nh = c.parentElement.clientHeight
      if (!nw || !nh) return
      if (!v || Math.abs(v.k / base - 1) < 1e-6) { w = nw; h = nh; fit() } else { v = { ...v, x: v.x + (nw - w) / 2, y: v.y + (nh - h) / 2 }; w = nw; h = nh }
      full()
    })
    o.observe(c.parentElement)

    const el = c.parentElement, at = new Map()
    const xy = (e) => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }
    const down = (e) => { if (e.target.closest('button')) return; el.setPointerCapture(e.pointerId); at.set(e.pointerId, xy(e)) }
    const moved = (e) => {
      const p = at.get(e.pointerId)
      if (!p || !v) return
      const n = xy(e), q = [...at.entries()].find(([id]) => id !== e.pointerId)?.[1]
      at.set(e.pointerId, n)
      if (!q) { v = { ...v, x: v.x + n[0] - p[0], y: v.y + n[1] - p[1] }; return show() }
      const d0 = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1, d1 = Math.hypot(n[0] - q[0], n[1] - q[1]) || 1
      v = { ...v, x: v.x + (n[0] - p[0]) / 2, y: v.y + (n[1] - p[1]) / 2 }
      zoomAt(d1 / d0, (n[0] + q[0]) / 2, (n[1] + q[1]) / 2)
    }
    const up = (e) => at.delete(e.pointerId)
    const wheel = (e) => { e.preventDefault(); e.stopPropagation(); if (v) zoomAt(Math.exp(-Math.max(-150, Math.min(150, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.0018), ...xy(e)) }
    const stop = (e) => e.stopPropagation()
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', moved); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('touchstart', stop, { passive: true }); el.addEventListener('touchmove', stop, { passive: true })
    return () => { // el 은 이 도면과 함께 사라진다
      api.current = redraw.current = null; o.disconnect(); clearTimeout(timer); cancelAnimationFrame(frame); c.width = c.height = 0
    }
  }, [doc, sheet, api, onZoom])
  const flip = () => { localStorage.setItem(CAD_BG, dark ? '1' : '0'); setDark(!dark) }
  return (
    <div className="cadv" style={{ background: dark ? '#1e1f22' : '#fff' }}>
      <canvas ref={cv} role="img" aria-label="캐드 도면" />
      {doc.note && <p className={`cadn ${dark ? '' : 'w'}`}>{doc.note}</p>}
      <button type="button" className="cadbg" onClick={flip}>{dark ? '흰 바탕' : '검은 바탕'}</button>
    </div>
  )
}
