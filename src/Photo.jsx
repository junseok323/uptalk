import { useEffect, useRef, useState } from 'react'
import { sizeText, thumbUrl } from './files.js'
import { isNative, openUrl, saveToGallery } from './platform.js'
import { openable, useFile, withDownload } from './fileurl.js'

// 채팅·사진 모음에 보이는 작은 사진: 저용량 미리보기를 먼저, 미리보기가 없으면 원본
export function Thumb({ url, alt, ...rest }) {
  const [bad, setBad] = useState(null) // 미리보기가 없는 사진의 주소
  const small = thumbUrl(url) !== url && bad !== url
  const [src, again] = useFile(small ? thumbUrl(url) : url)
  // 주소를 받는 동안에는 alt(파일 이름)가 글로 보이지 않게 비운다
  return <img src={src || undefined} alt={src ? alt : ''} loading="lazy" decoding="async" onError={() => { if (src && !again() && small) setBad(url) }} {...rest} />
}

// 크게 보기: 미리보기를 바로 띄우고, 원본을 다 받으면 바꿔 끼운다
export function FullPhoto({ url: orig, alt, ...rest }) {
  const [url, again] = useFile(orig)
  const [t0] = useFile(thumbUrl(orig))
  const t = thumbUrl(orig) === orig ? url : t0
  const [ready, setReady] = useState(thumbUrl(orig) === orig)
  const [thumbOk, setThumbOk] = useState(true)
  useEffect(() => {
    if (thumbUrl(orig) === orig) { setReady(true); return }
    if (!url) return
    setReady(false); setThumbOk(true)
    let live = true
    const im = new Image()
    im.onload = () => live && setReady(true)
    im.onerror = () => live && setReady(true)
    im.src = url
    return () => { live = false; im.onload = im.onerror = null }
  }, [url, orig])
  const showThumb = !ready && thumbOk
  return (
    <>
      <img src={(showThumb ? t : url) || undefined} alt={(showThumb ? t : url) ? alt : ''} onError={() => (showThumb ? setThumbOk(false) : again())} {...rest} />
      {!ready && <span className="hires-wait">원본 불러오는 중…</span>}
    </>
  )
}

// 확대해서 보기: 두 손가락으로 벌리기(PC 는 마우스 휠), 두 번 누르면 확대·원래대로, 확대한 채로 끌어서 옮기기.
// 확대하지 않았을 때 좌우로 밀면 onStep(-1 | 1) 로 앞뒤 사진
const MAX_ZOOM = 8
export function ZoomPhoto({ url, alt, onStep }) {
  const box = useRef(null)
  const [t, setT] = useState({ z: 1, x: 0, y: 0 })
  const now = useRef(t)
  const g = useRef({ pts: new Map(), start: null, moved: false, pinched: false, tapAt: 0, tapX: 0, tapY: 0 }).current
  const put = ({ z, x, y }) => {
    const b = box.current, im = b?.querySelector('img')
    if (!im) return
    z = Math.min(MAX_ZOOM, Math.max(1, z))
    // 사진 가장자리가 화면 안쪽으로 들어오지 않게
    const mx = Math.max(0, (im.offsetWidth * z - b.clientWidth) / 2), my = Math.max(0, (im.offsetHeight * z - b.clientHeight) / 2)
    now.current = { z, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) }
    setT(now.current)
  }
  // 화면의 한 점(px, py: 가운데 기준)을 그대로 둔 채 배율만 바꾼다
  const zoomAt = (z, px, py, from = now.current) => {
    z = Math.min(MAX_ZOOM, Math.max(1, z))
    put({ z, x: px - (px - from.x) * (z / from.z), y: py - (py - from.y) * (z / from.z) })
  }
  const mid = (cx, cy) => { const r = box.current.getBoundingClientRect(); return [cx - r.left - r.width / 2, cy - r.top - r.height / 2] }
  const begin = () => {
    const p = [...g.pts.values()]
    if (p.length === 2) {
      g.pinched = true
      g.start = { t: now.current, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1, m: mid((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2) }
    } else g.start = p[0] ? { t: now.current, x: p[0].x, y: p[0].y } : null
  }
  useEffect(() => {
    const b = box.current
    const wheel = (e) => { e.preventDefault(); zoomAt(now.current.z * (e.deltaY < 0 ? 1.15 : 0.87), ...mid(e.clientX, e.clientY)) }
    b.addEventListener('wheel', wheel, { passive: false }) // React 의 onWheel 은 passive 라서 화면이 같이 움직인다
    return () => b.removeEventListener('wheel', wheel)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const down = (e) => {
    if (e.button || g.pts.size >= 2) return
    if (!g.pts.size) { g.moved = false; g.pinched = false }
    g.pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    begin()
  }
  const move = (e) => {
    if (!g.pts.has(e.pointerId)) return
    g.pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const p = [...g.pts.values()], s = g.start
    if (p.length === 2) {
      const m = mid((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2)
      const z = Math.min(MAX_ZOOM, Math.max(1, s.t.z * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / s.d))
      g.moved = true
      return put({ z, x: m[0] - (s.m[0] - s.t.x) * (z / s.t.z), y: m[1] - (s.m[1] - s.t.y) * (z / s.t.z) })
    }
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (!g.moved && Math.hypot(dx, dy) > 8) { g.moved = true; box.current.setPointerCapture?.(e.pointerId) }
    if (g.moved && s.t.z > 1) put({ z: s.t.z, x: s.t.x + dx, y: s.t.y + dy })
  }
  const up = (e) => {
    if (!g.pts.has(e.pointerId)) return
    const s = g.start
    g.pts.delete(e.pointerId)
    if (g.pts.size) return begin() // 두 손가락 중 하나만 뗐다: 남은 손가락으로 이어서 옮긴다
    if (g.pinched) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (g.moved) { if (s.t.z === 1 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) onStep?.(dx < 0 ? 1 : -1); return }
    if (e.type === 'pointercancel') return
    if (e.timeStamp - g.tapAt < 300 && Math.hypot(e.clientX - g.tapX, e.clientY - g.tapY) < 40) {
      g.tapAt = 0
      zoomAt(now.current.z > 1 ? 1 : 2.5, ...mid(e.clientX, e.clientY))
    } else Object.assign(g, { tapAt: e.timeStamp, tapX: e.clientX, tapY: e.clientY })
  }
  return (
    <div ref={box} className={`zoomph ${t.z > 1 ? 'z' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      // 사진을 누르거나 끈 것은 닫기가 아니다. 사진 바깥을 그냥 누르면 위로 넘겨서 닫힌다
      onClick={(e) => { if (g.moved || e.target !== e.currentTarget) e.stopPropagation() }}>
      <FullPhoto url={url} alt={alt} draggable={false} style={{ transform: `translate(${t.x}px,${t.y}px) scale(${t.z})` }} />
    </div>
  )
}

// 원본 받기: 폰 앱은 갤러리(사진 앱)에 바로 저장하고, 브라우저는 파일로 받는다
export function SaveOriginal({ m, className }) {
  const [st, setSt] = useState('') // '' | busy | done | 오류 글
  const name = m.file_name || 'photo.jpg'
  useFile(m.file_url) // 누르기 전에 주소를 받아 둔다 (늦으면 브라우저가 새 창을 막는다)
  const dl = async () => openUrl(withDownload(await openable(m.file_url), name))
  const save = async () => {
    if (!isNative) return dl()
    if (st === 'busy') return
    setSt('busy')
    try {
      const res = await fetch(await openable(m.file_url))
      if (!res.ok) throw new Error('사진을 받지 못했어요')
      const r = await saveToGallery(await res.blob(), undefined, name)
      if (!r?.ok) throw new Error(r?.error || '저장하지 못했어요')
      setSt('done')
    } catch (e) {
      setSt(e.message || '저장하지 못했어요')
      dl() // 갤러리에 못 넣으면(예전 안드로이드 등) 브라우저로 받게
    }
  }
  const bad = st && st !== 'busy' && st !== 'done'
  return (
    <>
      <button type="button" className={className} onClick={save} disabled={st === 'busy'}>
        {st === 'busy' ? '받는 중…' : st === 'done' ? '저장했어요' : <>원본 받기{m.file_size ? <small className="osz">{sizeText(m.file_size)}</small> : null}</>}
      </button>
      {bad && <span className="hires-wait" role="alert">{st}</span>}
    </>
  )
}
