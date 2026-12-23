import { desktop } from './util.js'
// 화면 캡처(자르기), 음성 메시지 녹음, 사진 크게 보기
import { useEffect, useRef, useState } from 'react'
import { thumbUrl } from './files.js'
import { FullPhoto } from './Photo.jsx'

const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}` }

// 캡처한 화면에서 끌어서 영역을 고르고 보낸다. 고르지 않으면 화면 전체
export function CaptureDialog({ src, onClose, onSend }) {
  const img = useRef(null)
  const [sel, setSel] = useState(null) // {x0,y0,x1,y1} 화면 좌표(이미지 안)
  const [drag, setDrag] = useState(false)
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); if (e.key === 'Enter') send() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  const pos = (e) => { const r = img.current.getBoundingClientRect(); return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)), y: Math.max(0, Math.min(r.height, e.clientY - r.top)) } }
  const box = sel && { left: Math.min(sel.x0, sel.x1), top: Math.min(sel.y0, sel.y1), width: Math.abs(sel.x1 - sel.x0), height: Math.abs(sel.y1 - sel.y0) }
  const send = () => {
    const el = img.current
    if (!el) return
    const sx = el.naturalWidth / el.clientWidth, sy = el.naturalHeight / el.clientHeight
    const b = box && box.width > 6 && box.height > 6 ? box : { left: 0, top: 0, width: el.clientWidth, height: el.clientHeight }
    const c = document.createElement('canvas')
    c.width = Math.round(b.width * sx); c.height = Math.round(b.height * sy)
    c.getContext('2d').drawImage(el, b.left * sx, b.top * sy, c.width, c.height, 0, 0, c.width, c.height)
    c.toBlob((blob) => { if (blob) onSend(new File([blob], `캡처-${stamp()}.png`, { type: 'image/png' })); onClose() }, 'image/png')
  }
  return (
    <div className="capwrap" role="dialog" aria-label="화면 캡처">
      <div className="capbar">
        <b>화면 캡처</b><span className="muted">보낼 부분을 끌어서 고르세요. 고르지 않으면 화면 전체를 보내요.</span>
        <span style={{ flex: 1 }} />
        <button className="btn ghost" onClick={onClose}>취소</button>
        <button className="btn" onClick={send}>{box && box.width > 6 ? '선택 부분 보내기' : '전체 보내기'}</button>
      </div>
      <div className="capstage">
        <div className="capimg"
          onMouseDown={(e) => { const p = pos(e); setSel({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); setDrag(true) }}
          onMouseMove={(e) => { if (drag) { const p = pos(e); setSel((s) => ({ ...s, x1: p.x, y1: p.y })) } }}
          onMouseUp={() => setDrag(false)}>
          <img ref={img} src={src} alt="캡처한 화면" draggable={false} />
          {box && box.width > 2 && <div className="capsel" style={box} />}
        </div>
      </div>
    </div>
  )
}

// 음성 메시지: 누르면 녹음, 한 번 더 누르면 보내기
export function useVoice(onSend, onError) {
  const [rec, setRec] = useState(null) // { mr, start }
  const [sec, setSec] = useState(0)
  const chunks = useRef([])
  const cancelled = useRef(false)
  useEffect(() => {
    if (!rec) return
    const i = setInterval(() => setSec(Math.floor((Date.now() - rec.start) / 1000)), 250)
    return () => clearInterval(i)
  }, [rec])
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const type = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
      const mr = new MediaRecorder(stream, { mimeType: type })
      chunks.current = []; cancelled.current = false
      mr.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data) }
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        if (cancelled.current || !chunks.current.length) return
        const blob = new Blob(chunks.current, { type: 'audio/webm' })
        onSend(new File([blob], `음성메시지-${stamp()}.webm`, { type: 'audio/webm' }))
      }
      mr.start(250)
      setSec(0); setRec({ mr, start: Date.now() })
      setTimeout(() => { if (mr.state === 'recording') mr.stop(); setRec(null) }, 5 * 60 * 1000) // 최대 5분
    } catch (e) { onError?.('마이크를 쓸 수 없어요: ' + (e.message || e)) }
  }
  const stop = (send = true) => { if (!rec) return; cancelled.current = !send; rec.mr.stop(); setRec(null) }
  return { recording: !!rec, sec, start, stop }
}

// 사진 크게 보기 (← → 로 넘기기, Esc 닫기)
// 좌우로 밀어서 넘기기 (휴대폰). 브라우저가 중간에 동작을 가져가도(touchcancel) 마지막 위치로 판단한다
const sw = { s0: null, last: null } // 한 번에 하나의 사진 보기만 열리므로 공용 (다시 그려져도 유지)
export function swipeHandlers(onStep, off) {
  const end = () => {
    const a = sw.s0, b = sw.last; sw.s0 = sw.last = null
    if (!a || !b || off?.()) return
    const dx = b.x - a.x, dy = b.y - a.y
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) onStep(dx < 0 ? 1 : -1)
  }
  const pt = (t) => ({ x: t.clientX, y: t.clientY })
  return {
    onTouchStart: (e) => { if (e.touches.length === 1) { sw.s0 = sw.last = pt(e.touches[0]) } else sw.s0 = null },
    onTouchMove: (e) => { if (sw.s0 && e.touches.length === 1) sw.last = pt(e.touches[0]); else sw.s0 = null },
    onTouchEnd: (e) => { if (sw.s0 && e.changedTouches[0]) sw.last = pt(e.changedTouches[0]); end() },
    onTouchCancel: end,
  }
}

export function Lightbox({ items, index, onClose, profiles }) {
  const [i, setI] = useState(index)
  const it = items[i]
  // PC 프로그램은 사진을 따로 뜨는 창으로 연다 (그 창의 X 는 사진만 닫는다)
  const ext = !!desktop?.openPhotos
  useEffect(() => {
    if (!ext) return
    const at = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
    desktop.openPhotos({ index, items: items.map((m) => ({ url: m.file_url, thumb: thumbUrl(m.file_url), name: m.file_name || '사진', who: profiles?.[m.user_id]?.name || '', at: at(m.created_at) })) })
    onClose()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1))
      if (e.key === 'ArrowRight') setI((x) => Math.min(items.length - 1, x + 1))
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [items.length, onClose])
  if (!it || ext) return null
  return (
    <div className="lightbox" onClick={onClose} role="dialog" aria-label="사진 보기"
      {...swipeHandlers((d) => setI((x) => Math.min(items.length - 1, Math.max(0, x + d))))}>
      <FullPhoto key={it.file_url} url={it.file_url} alt={it.file_name} onClick={(e) => e.stopPropagation()} />
      <div className="lbbar" onClick={(e) => e.stopPropagation()}>
        <span>{it.file_name}</span>
        <span className="muted">{i + 1} / {items.length}</span>
        <span style={{ flex: 1 }} />
        {i > 0 && <button className="btn ghost" onClick={() => setI(i - 1)}>이전</button>}
        {i < items.length - 1 && <button className="btn ghost" onClick={() => setI(i + 1)}>다음</button>}
        <a className="btn" href={it.file_url + (it.file_url.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(it.file_name || 'photo')} download={it.file_name}>저장</a>
        <button className="btn ghost" onClick={onClose}>닫기</button>
      </div>
    </div>
  )
}
