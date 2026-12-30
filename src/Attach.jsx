// 사진·캡처·파일 첨부 칸 (업무 지시 등). 붙여넣기(Ctrl+V)·끌어다 놓기·[첨부]·[화면 캡처](PC)
import { isPhoto } from './filetype.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { canOpen, openClick, openLocal } from './viewer.js'
import { desktop } from './util.js'
import { CaptureDialog } from './Media.jsx'
import { ClipIcon } from './Icons.jsx'
import { Thumb } from './Photo.jsx'
import { sizeText } from './files.js'

export const MAX_FILES = 5
export const capName = (x) => {
  if (!x) return null
  if (x.name && x.name !== 'image.png') return x
  const d = new Date(), p = (n) => String(n).padStart(2, '0')
  return new File([x], `캡처-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${(x.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: x.type || 'image/png' })
}
// 감싼 영역에 붙여넣기·끌어다 놓기를 단다
const overTimers = new WeakMap()
const stopOver = (setOver) => { clearTimeout(overTimers.get(setOver)); setOver(false) }
export function dropHandlers(add, setOver) {
  return {
    onPaste: (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); add(fs.map(capName)) } },
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault(); setOver(true)
      // 빠르게 지나가 dragleave 를 놓쳐도 테두리가 남지 않게: 끌기가 멈추면 곧 지운다
      clearTimeout(overTimers.get(setOver)); overTimers.set(setOver, setTimeout(() => setOver(false), 600))
    },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) stopOver(setOver) },
    onDrop: (e) => { if (e.dataTransfer.files?.length) { e.preventDefault(); stopOver(setOver); add([...e.dataTransfer.files]) } }
  }
}

function Local({ f, onDel }) {
  const src = useMemo(() => (isPhoto(f.type, f.name) ? URL.createObjectURL(f) : null), [f])
  useEffect(() => () => src && URL.revokeObjectURL(src), [src])
  const pic = src ? <img src={src} alt={f.name} /> : <span className="attf">📎 {f.name}<small>{sizeText(f.size)}</small></span>
  return (
    <span className="att">
      {canOpen(f.name) ? <button type="button" className="attv" title={`${f.name} 열어 보기`} onClick={() => openLocal(f)}>{pic}</button> : pic}
      <button type="button" aria-label="빼기" onClick={onDel}>×</button>
    </span>
  )
}

// files: 새로 고른 File[], kept: 이미 올라간 [{url,name,type,size}] (수정할 때)
export function AttachBox({ files, setFiles, kept = [], setKept, label = '사진·파일' }) {
  const input = useRef(null)
  const [cap, setCap] = useState(null)
  const [msg, setMsg] = useState('')
  const room = MAX_FILES - files.length - kept.length
  const add = (fs) => setFiles((x) => [...x, ...fs].slice(0, MAX_FILES - kept.length))
  const capture = async () => { const u = await desktop?.captureScreen?.(); if (u) setCap(u); else { setMsg('화면을 캡처하지 못했어요.'); setTimeout(() => setMsg(''), 2500) } }
  return (
    <div className="attbox">
      <div className="attrow">
        <button type="button" className="btn ghost small" disabled={room <= 0} onClick={() => input.current?.click()}><ClipIcon />{label}</button>
        {desktop?.captureScreen && <button type="button" className="btn ghost small" disabled={room <= 0} onClick={capture}>
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M3 7V4h3M14 4h3v3M17 13v3h-3M6 16H3v-3" /></svg>화면 캡처</button>}
        <small className="muted">{msg || 'Ctrl+V로 붙여넣거나 끌어다 놓아도 돼요'}</small>
      </div>
      {(kept.length > 0 || files.length > 0) && <div className="atts">
        {kept.map((k, i) => (
          <span key={k.url} className="att">
            <a href={k.url} target="_blank" rel="noreferrer" title={k.name} onClick={openClick(k.url, k.name)}>{isPhoto(k.type, k.name) ? <Thumb url={k.url} alt={k.name} /> : <span className="attf">📎 {k.name}</span>}</a>
            {setKept && <button type="button" aria-label="빼기" onClick={() => setKept(kept.filter((_, j) => j !== i))}>×</button>}
          </span>
        ))}
        {files.map((f, i) => <Local key={i + f.name + f.size} f={f} onDel={() => setFiles(files.filter((_, j) => j !== i))} />)}
      </div>}
      <input ref={input} type="file" multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = '' }} />
      {cap && <CaptureDialog src={cap} onClose={() => setCap(null)} onSend={(x) => { add([capName(x)]); setCap(null) }} />}
    </div>
  )
}

// 업무에 붙은 첨부 보여 주기 (사진은 작은 그림, 나머지는 파일 이름)
export function TaskFiles({ files }) {
  if (!Array.isArray(files) || !files.length) return null
  return (
    <span className="tfiles" onClick={(e) => e.stopPropagation()}>
      {files.map((f) => (
        <a key={f.url} href={f.url} target="_blank" rel="noreferrer" title={f.name} onClick={openClick(f.url, f.name)}>
          {isPhoto(f.type, f.name) ? <Thumb url={f.url} alt={f.name} /> : <span className="attf">📎 {f.name}</span>}
        </a>
      ))}
    </span>
  )
}
