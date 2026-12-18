// PC 2분할 화면: 왼쪽(전체 채팅방) | 끌어서 크기 조절하는 막대 | 오른쪽(고른 방). 나눈 비율은 기억한다
import { useRef, useState } from 'react'

const KEY = 'qm-split-w'
const MIN = 22, MAX = 70 // 왼쪽 칸 너비 % 범위

export default function SplitView({ splitId, left, children }) {
  const [pct, setPct] = useState(() => { const v = Number(localStorage.getItem(KEY)); return v >= MIN && v <= MAX ? v : 40 })
  const box = useRef(null)
  if (!splitId || !left) return children
  const down = (e) => {
    e.preventDefault()
    const r = box.current.getBoundingClientRect()
    let last = pct
    document.body.classList.add('splitting')
    const move = (ev) => { last = Math.min(MAX, Math.max(MIN, ((ev.clientX - r.left) / r.width) * 100)); setPct(last) }
    const up = () => {
      document.body.classList.remove('splitting')
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      localStorage.setItem(KEY, String(Math.round(last * 10) / 10))
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const reset = () => { setPct(40); localStorage.setItem(KEY, '40') }
  return (
    <div className="split" ref={box}>
      <div className="pane" style={{ width: `${pct}%` }}>{left}</div>
      <div className="splitbar" role="separator" aria-orientation="vertical" title="끌어서 크기 조절 · 두 번 누르면 원래대로" onPointerDown={down} onDoubleClick={reset} />
      <div className="pane grow">{children}</div>
    </div>
  )
}
