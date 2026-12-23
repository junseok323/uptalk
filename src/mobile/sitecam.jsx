// 현장 사진 연속 촬영: 화면을 벗어나지 않고 여러 장 찍고 [N장 저장] 한 번으로 모두 넘긴다
// 앱 안 카메라를 못 쓰면(권한 거절 등) [폰 카메라]로 한 장씩 찍어도 같은 묶음에 담긴다
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { isIOS } from '../platform.js'

// 카메라가 떠 있는 동안에는 업무 수락·공지·업데이트 안내 창을 미뤄 둔다 (App.jsx). 카메라 위를 덮어 셔터를 못 누르게 된다
let opened = 0
const subs = new Set()
const count = (d) => { opened += d; subs.forEach((f) => f()) }
export const useCamOpen = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => opened > 0)

let seq = 0
const MAX_W = 4032, MAX_H = 3024 // 약 1200만 화소
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))])
const toJpeg = (src, w, h, turn = 0) => new Promise((ok, no) => {
  const c = document.createElement('canvas')
  const side = turn % 180 !== 0
  c.width = side ? h : w; c.height = side ? w : h
  const g = c.getContext('2d')
  g.translate(c.width / 2, c.height / 2); g.rotate((turn * Math.PI) / 180); g.drawImage(src, -w / 2, -h / 2, w, h)
  c.toBlob((b) => (b ? ok(b) : no(new Error('사진을 만들지 못했어요'))), 'image/jpeg', 0.92)
})

export default function SiteCam({ title, onSave, onClose }) {
  const [shots, setShots] = useState([]) // {id, file, at, src}
  const [err, setErr] = useState('')
  const [live, setLive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(false) // 저장 안 하고 닫으려 할 때
  const [caps, setCaps] = useState({}) // {zooms, torch}
  const [zoom, setZoom] = useState(1)
  const [torch, setTorch] = useState(false)
  const video = useRef(null)
  const stream = useRef(null)
  const native = useRef(null)
  const strip = useRef(null)
  const gone = useRef(false)
  const run = useRef(0) // 늦게 열린 카메라를 가려낸다
  const kept = useRef([]) // 저장도 버리기도 안 한 사진
  const held = useRef(0) // 폰을 돌려 든 각도 (화면 자동 회전을 꺼 둔 폰에서 가로 사진이 눕지 않게)
  const save = useRef(onSave)
  save.current = onSave

  const stop = () => {
    run.current++
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    setLive(false)
  }
  const start = async () => {
    stop()
    const my = run.current
    setErr('')
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('none')
      // takePhoto 가 되면 미리보기는 가볍게, 안 되면 미리보기 장면이 곧 사진이라 크게 받는다
      const [width, height] = window.ImageCapture ? [1600, 1200] : [MAX_W, MAX_H]
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: width }, height: { ideal: height } } })
      if (gone.current || my !== run.current) return s.getTracks().forEach((t) => t.stop())
      stream.current = s
      const track = s.getVideoTracks()[0]
      track.addEventListener('ended', () => { if (stream.current === s) { setLive(false); setErr('카메라가 꺼졌어요.') } })
      video.current.srcObject = s
      await video.current.play().catch(() => {})
      const c = track.getCapabilities?.() || {}
      const z = c.zoom
      setCaps({ zooms: z ? [...(z.min < 1 ? [z.min] : []), 1, 2, 3].filter((x) => x >= z.min && x <= z.max) : [], torch: !!c.torch })
      setZoom(1); setTorch(false)
      setLive(true)
    } catch (e) {
      if (gone.current || my !== run.current) return
      setErr(e?.name === 'NotAllowedError' ? '카메라 권한이 꺼져 있어요. 폰 설정에서 큐엠톡의 카메라를 허용해 주세요.' : '앱 안 카메라를 열지 못했어요.')
    }
  }
  useEffect(() => {
    gone.current = false
    count(1)
    start()
    // 다른 앱에 다녀오면 카메라가 끊기므로 다시 연다
    const vis = () => { if (document.hidden) { if (stream.current) stop() } else if (!stream.current) start() }
    const motion = (e) => {
      const g = e.accelerationIncludingGravity
      if (!g || g.x == null) return
      if (g.x > 7) held.current = 90
      else if (g.x < -7) held.current = 270
      else if (g.y > 7) held.current = 0
    }
    const cancel = () => { if (!stream.current) start() } // [폰 카메라]에서 안 찍고 돌아옴
    const input = native.current
    input.addEventListener('cancel', cancel)
    document.addEventListener('visibilitychange', vis)
    if (!isIOS) window.addEventListener('devicemotion', motion)
    return () => {
      gone.current = true
      count(-1)
      stop()
      input.removeEventListener('cancel', cancel)
      document.removeEventListener('visibilitychange', vis)
      window.removeEventListener('devicemotion', motion)
      // 알림을 눌러 다른 화면으로 넘어가는 등 그냥 사라질 때도 찍은 사진은 잃지 않는다
      if (kept.current.length) { save.current(kept.current); kept.current = [] }
    }
  }, []) // eslint-disable-line
  useEffect(() => { strip.current?.scrollTo({ left: 1e6, behavior: 'smooth' }) }, [shots.length])

  const add = (blob, at) => {
    const file = blob instanceof File ? blob : new File([blob], 'photo.jpg', { type: 'image/jpeg' })
    const it = { id: ++seq, file, at, src: URL.createObjectURL(file) }
    kept.current = [...kept.current, it]
    if (gone.current) { save.current(kept.current); kept.current = []; return } // 찍는 사이에 화면이 닫혔다
    setShots(kept.current)
  }
  const drop = (it) => {
    kept.current = kept.current.filter((x) => x.id !== it.id)
    setShots(kept.current)
    URL.revokeObjectURL(it.src)
  }
  const frame = (turn) => toJpeg(video.current, video.current.videoWidth, video.current.videoHeight, turn)
  const shutter = async () => {
    if (busy || !live) return
    setBusy(true)
    const at = new Date()
    const angle = window.screen?.orientation?.angle || 0
    const turn = isIOS || !window.DeviceMotionEvent ? 0 : -((held.current - angle + 360) % 360)
    navigator.vibrate?.(30)
    try {
      let blob = null
      if (window.ImageCapture) {
        try {
          const ic = new window.ImageCapture(stream.current.getVideoTracks()[0])
          const pc = await within(ic.getPhotoCapabilities(), 2000).catch(() => null)
          const size = pc?.imageWidth?.max && pc?.imageHeight?.max ? { imageWidth: Math.min(pc.imageWidth.max, MAX_W), imageHeight: Math.min(pc.imageHeight.max, MAX_H) } : undefined
          blob = await within(ic.takePhoto(size), 5000)
          if (turn || blob.type !== 'image/jpeg') {
            const bmp = await createImageBitmap(blob)
            blob = await toJpeg(bmp, bmp.width, bmp.height, turn)
            bmp.close()
          }
        } catch { blob = null }
      }
      add(blob || await frame(turn), at)
    } catch {
      if (!gone.current) setErr('사진을 못 찍었어요. 다시 눌러 주세요.')
    } finally { if (!gone.current) setBusy(false) }
  }
  const apply = (c) => stream.current?.getVideoTracks()[0].applyConstraints({ advanced: [c] })
  const pickZoom = (z) => apply({ zoom: z })?.then(() => setZoom(z)).catch(() => {})
  const flipTorch = () => apply({ torch: !torch })?.then(() => setTorch(!torch)).catch(() => {})
  const phoneCam = () => { stop(); native.current?.click() }
  const finish = () => { const all = kept.current; kept.current = []; onSave(all); onClose() }
  const discard = () => { kept.current.forEach((x) => URL.revokeObjectURL(x.src)); kept.current = []; onClose() }
  const close = () => {
    if (busy) return
    if (ask) setAsk(false)
    else if (kept.current.length) setAsk(true)
    else onClose()
  }
  const n = shots.length
  // 안드로이드 뒤로 가기는 맨 위 .mviewer 를 누른 것으로 온다 (Mobile.jsx back)
  return createPortal(
    <div className="mviewer mcam" onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="cm-top">
        <button aria-label="닫기" onClick={close}>×</button>
        <b>{title}</b>
        {caps.torch && live && <button className={torch ? 'on' : ''} aria-pressed={torch} onClick={flipTorch}>조명</button>}
      </div>
      <div className="cm-view">
        <video ref={video} playsInline muted autoPlay />
        {live && err && <p className="cm-toast" role="alert">{err}</p>}
        {!live && <div className="cm-msg">{err ? <><p role="alert">{err}</p><button onClick={start}>다시 열기</button><button onClick={phoneCam}>폰 카메라로 찍기</button></> : <p>카메라 여는 중…</p>}</div>}
        {live && caps.zooms?.length > 1 && (
          <div className="cm-zoom">{caps.zooms.map((z) => <button key={z} className={z === zoom ? 'on' : ''} onClick={() => pickZoom(z)}>{Math.round(z * 10) / 10}배</button>)}</div>
        )}
      </div>
      <div className="cm-strip" ref={strip}>
        {n ? shots.map((x, i) => (
          <div key={x.id}><img src={x.src} alt={`${i + 1}번째 사진`} /><button aria-label={`${i + 1}번째 사진 빼기`} onClick={() => drop(x)}>×</button></div>
        )) : <p>계속 찍고, 다 찍으면 [저장]을 한 번만 누르세요.</p>}
      </div>
      <div className="cm-bar">
        <button className="cm-sub" onClick={phoneCam} disabled={busy}>폰 카메라</button>
        <button className="cm-shut" aria-label="찍기" onClick={shutter} disabled={!live || busy} />
        <button className="cm-save" onClick={finish} disabled={!n || busy}>{n ? `${n}장 저장` : '저장'}</button>
      </div>
      <input ref={native} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) add(f, new Date()); e.target.value = ''; if (!stream.current) start() }} />
      {ask && (
        <div className="cm-ask" role="dialog" aria-label="저장하지 않은 사진">
          <p>아직 저장하지 않은 사진이 {n}장 있어요.</p>
          <button className="pri" onClick={finish}>{n}장 저장하고 닫기</button>
          <button className="bad" onClick={discard}>모두 버리기</button>
          <button onClick={() => setAsk(false)}>계속 찍기</button>
        </div>
      )}
    </div>, document.querySelector('.mob') || document.body)
}
