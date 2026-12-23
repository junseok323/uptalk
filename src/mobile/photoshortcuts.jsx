// 사진 버튼 아래 [바탕화면에 바로가기 만들기]: 종류를 고르면 휴대폰 홈 화면에 아이콘이 생기고, 누르면 바로 카메라가 열린다
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { PHOTO_KINDS } from '../photos.js'
import { photoShortcut } from '../platform.js'
import { CameraIcon } from '../Icons.jsx'

export default function PhotoShortcuts() {
  const [st, setSt] = useState(null)
  const [open, setOpen] = useState(false)
  const [err, setErr] = useState('')
  const load = () => photoShortcut.status().then(setSt)
  useEffect(() => {
    load()
    // 폰이 띄운 '추가' 창에서 돌아오면 다시 확인한다
    const h = () => { if (!document.hidden) load() }
    window.addEventListener('focus', h); window.addEventListener('qm-active', h)
    return () => { window.removeEventListener('focus', h); window.removeEventListener('qm-active', h) }
  }, [])
  if (!st) return null
  const kinds = Object.entries(PHOTO_KINDS)
  if (!open && kinds.every(([k]) => st.pinned.includes(k))) return null
  const add = async (k) => {
    setErr('')
    if (!st.canPin || !(await photoShortcut.pin(k))) return setErr('이 폰에서는 여기서 바로 추가할 수 없어요. 바탕화면의 큐엠톡 아이콘을 길게 누르고, 나온 메뉴의 사진 항목을 끌어다 놓아 주세요.')
    setTimeout(load, 1500)
  }
  return (
    <>
      <button className="sp-home" onClick={() => { setErr(''); setOpen(true) }}>바탕화면에 바로가기 만들기</button>
      {open && createPortal(
        <div className="sheet-bg" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false) }}>
          <div className="sheet sp-pin" role="dialog" aria-label="바탕화면에 바로가기 만들기">
            <b>바탕화면에 바로가기 만들기</b>
            <p>바탕화면에서 누르면 바로 카메라가 열려요. 하나씩 눌러 추가하세요.</p>
            {kinds.map(([k, v]) => (
              <button key={k} className={`sp-btn ${k}`} disabled={st.pinned.includes(k)} onClick={() => add(k)}><CameraIcon />{v.label} {st.pinned.includes(k) ? '추가됨 ✓' : '추가'}</button>
            ))}
            {err && <p className="bad" role="alert">{err}</p>}
            <button className="sp-close" onClick={() => setOpen(false)}>닫기</button>
          </div>
        </div>, document.querySelector('.mob') || document.body)}
    </>
  )
}
