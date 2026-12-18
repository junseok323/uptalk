// PC 2분할 화면: 왼쪽(전체 채팅방) | 끌어서 크기 조절하는 막대 | 오른쪽(고른 방). 나눈 비율은 기억한다
import { useEffect, useRef, useState } from 'react'

// 채팅 화면 나누기 켜기/끄기: 사람(이 PC)마다 따로 기억한다. 위쪽 막대 버튼과 채팅방 머리 버튼이 같은 값을 쓴다
const ON = 'qm-split'
export const splitOn = () => localStorage.getItem(ON) !== '0'
export const setSplitOn = (v) => { localStorage.setItem(ON, v ? '1' : '0'); window.dispatchEvent(new Event('qm-split')) }
export function useSplitOn() {
  const [on, setOn] = useState(splitOn)
  useEffect(() => { const h = () => setOn(splitOn()); window.addEventListener('qm-split', h); return () => window.removeEventListener('qm-split', h) }, [])
  return [on, () => setSplitOn(!splitOn())]
}
export function SplitButton() {
  const [on, toggle] = useSplitOn()
  return (
    <button className={`tb ${on ? 'on' : ''}`} onClick={toggle} title="채팅 화면을 둘로 나눠 왼쪽에 전체 채팅방을 함께 띄워요">
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="2.5" y="3.5" width="15" height="13" rx="1.5" /><path d="M9 3.5v13" /></svg>채팅 나누기 {on ? '켜짐' : '꺼짐'}
    </button>
  )
}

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
