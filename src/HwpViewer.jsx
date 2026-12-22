// 한글 파일 보기 창. 채팅·업무·공지 어디서든 openHwp(url, name) 으로 열고, 닫으면 보던 큐엠톡 화면 그대로다
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { closeHwp, hwpStore, readHwp } from './hwp.js'
import { isNative, openUrl } from './platform.js'
import { desktop } from './util.js'

const clamp = (z) => Math.min(4, Math.max(0.5, z))

export function HwpHost() {
  const cur = useSyncExternalStore(hwpStore.sub, hwpStore.get)
  return cur && <Viewer key={cur.url} {...cur} />
}

function Viewer({ url, name }) {
  const dlg = useRef(null), box = useRef(null)
  const [doc, setDoc] = useState(null)
  const [msg, setMsg] = useState('여는 중…')
  const [err, setErr] = useState(null) // { message, retry }
  const [turn, setTurn] = useState(0) // 다시 시도
  const [zoom, setZoom] = useState(1) // 1 = 화면 너비에 맞춤
  const [page, setPage] = useState(1)

  // <dialog> 라서 업무 창 같은 다른 창 위에도 뜬다
  useEffect(() => { dlg.current?.showModal() }, [])
  useEffect(() => {
    let live = true, d = null
    setErr(null); setMsg('여는 중…')
    readHwp(url, (step, n) => live && setMsg(step === 'engine' ? `한글 뷰어를 받는 중… ${n}% (처음 한 번만)` : '여는 중…'))
      .then((x) => { if (live) { d = x; setDoc(x) } else x.free() }, (e) => live && setErr(e.shown ? e : { message: '열지 못했어요.', retry: true }))
    return () => { live = false; setDoc(null); d?.free() }
  }, [url, turn])

  // 크기를 바꿔도 보던 자리를 지킨다
  const zoomTo = (f) => setZoom((z) => {
    const n = clamp(f(z)), b = box.current
    if (b && n !== z) {
      const x = (b.scrollLeft + b.clientWidth / 2) / b.scrollWidth, y = (b.scrollTop + b.clientHeight / 2) / b.scrollHeight
      requestAnimationFrame(() => { b.scrollLeft = x * b.scrollWidth - b.clientWidth / 2; b.scrollTop = y * b.scrollHeight - b.clientHeight / 2 })
    }
    return n
  })
  // 두 손가락으로 벌려 크게, PC 는 Ctrl+휠
  useEffect(() => {
    const b = box.current
    let d0 = 0
    const dist = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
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
  }, [])
  const onScroll = () => {
    const b = box.current, mid = b.getBoundingClientRect().top + b.clientHeight / 2
    const i = [...b.querySelectorAll('.hwpp')].findIndex((x) => x.getBoundingClientRect().bottom > mid)
    if (i >= 0) setPage(i + 1)
  }
  const dl = url + (url.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(name)

  return (
    <dialog ref={dlg} className={`hwpv ${desktop?.frameless ? 'frameless' : ''}`} aria-label="한글 파일 보기" onCancel={(e) => { e.preventDefault(); closeHwp() }} onKeyDown={(e) => e.stopPropagation()}>
      <div className="hwpbar">
        <b data-notr title={name}>{name}</b>
        {doc && <span className="hwpn">{page} / {doc.pages.length}</span>}
        {doc && <span className="hwpz">
          <button type="button" aria-label="작게" onClick={() => zoomTo((z) => z / 1.25)}>−</button>
          <button type="button" aria-label="화면에 맞추기" onClick={() => zoomTo(() => 1)}>{Math.round(zoom * 100)}%</button>
          <button type="button" aria-label="크게" onClick={() => zoomTo((z) => z * 1.25)}>+</button>
        </span>}
        <a href={dl} target="_blank" rel="noreferrer" onClick={(e) => { if (isNative) { e.preventDefault(); openUrl(dl) } }}>받기</a>
        <button type="button" className="hwpx" autoFocus onClick={closeHwp}>닫기</button>
      </div>
      <div className="hwpbox" ref={box} onScroll={onScroll}>
        {doc ? doc.pages.map((p, i) => <Page key={i} doc={doc} i={i} p={p} zoom={zoom} box={box} />)
          : <div className="hwpmsg" role="status">
            <p>{err?.message || msg}</p>
            {err?.retry && <button type="button" onClick={() => setTurn((x) => x + 1)}>다시 열기</button>}
          </div>}
      </div>
    </dialog>
  )
}

// 화면 가까이 온 쪽만 그린다. SVG 를 <img> 로 보여 주므로 문서 안에 스크립트가 숨어 있어도 돌지 않는다
function Page({ doc, i, p, zoom, box }) {
  const el = useRef(null)
  const [near, setNear] = useState(false)
  const [src, setSrc] = useState(null)
  const [bad, setBad] = useState(false)
  useEffect(() => {
    const o = new IntersectionObserver(([x]) => setNear(x.isIntersecting), { root: box.current, rootMargin: '1200px 0px' })
    o.observe(el.current)
    return () => o.disconnect()
  }, [box])
  useEffect(() => {
    if (!near) return
    let u = null
    try { u = URL.createObjectURL(new Blob([doc.svg(i)], { type: 'image/svg+xml' })); setSrc(u); setBad(false) } catch (e) { console.warn('hwp page', i, e); setBad(true) }
    return () => { setSrc(null); if (u) URL.revokeObjectURL(u) }
  }, [near, doc, i])
  return (
    <div className="hwpp" ref={el} style={{ width: `calc(min(100%, ${Math.round(p.width * 1.25)}px) * ${zoom})`, aspectRatio: `${p.width} / ${p.height}` }}>
      {src && <img src={src} alt={`${i + 1}쪽`} draggable={false} onError={() => setBad(true)} />}
      {bad && <p className="hwpbad">이 쪽은 그리지 못했어요.</p>}
    </div>
  )
}
