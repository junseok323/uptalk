// 시간 고르기: 오전/오후 · 시 · 분 세 가지를 다 고르면 저절로 닫힌다 (분은 5분 단위). [확인]으로 바로 닫을 수도 있다
import { useEffect, useRef, useState } from 'react'

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const MINS = Array.from({ length: 12 }, (_, i) => i * 5)
const split = (v) => {
  if (!v) return null
  const [h, m] = v.split(':').map(Number)
  return { ap: h < 12 ? '오전' : '오후', h: h % 12 || 12, m: Math.round(m / 5) * 5 % 60 }
}
const join = ({ ap, h, m }) => `${String((h % 12) + (ap === '오후' ? 12 : 0)).padStart(2, '0')}:${String(m).padStart(2, '0')}`
export const timeText = (v) => { const t = split(v); return t ? `${t.ap} ${t.h}:${String(t.m).padStart(2, '0')}` : '' }

export default function TimePicker({ id, value, onChange, placeholder = '시간 선택', clearable = true }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState({})
  const box = useRef(null)
  const cur = split(value) || { ap: '오전', h: 9, m: 0 }
  useEffect(() => {
    if (!open) return
    const off = (e) => { if (!box.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', off); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('keydown', esc) }
  }, [open])
  // 열면 지금 고른 값이 보이게 스크롤
  useEffect(() => {
    if (!open) return
    box.current?.querySelectorAll('.tpcol .on').forEach((el) => { el.parentElement.scrollTop = el.offsetTop - 80 })
  }, [open])
  const pick = (k, v) => {
    const next = { ...cur, [k]: v }
    onChange({ target: { value: join(next) } })
    const p = { ...picked, [k]: true }
    setPicked(p)
    if (p.ap && p.h && p.m) setOpen(false)
  }
  return (
    <span className="tp" ref={box}>
      <button type="button" id={id} className="f tpbtn" onClick={() => { setPicked({}); setOpen((x) => !x) }}>
        {value ? timeText(value) : <span className="muted">{placeholder}</span>}
      </button>
      {open && (
        <div className="tppop" role="dialog" aria-label="시간 선택">
          <div className="tpcol">{['오전', '오후'].map((a) => <button type="button" key={a} className={cur.ap === a && value ? 'on' : ''} onClick={() => pick('ap', a)}>{a}</button>)}</div>
          <div className="tpcol">{HOURS.map((h) => <button type="button" key={h} className={cur.h === h && value ? 'on' : ''} onClick={() => pick('h', h)}>{h}시</button>)}</div>
          <div className="tpcol">{MINS.map((m) => <button type="button" key={m} className={cur.m === m && value ? 'on' : ''} onClick={() => pick('m', m)}>{String(m).padStart(2, '0')}분</button>)}</div>
          <div className="tpfoot">
            {clearable && value && <button type="button" className="tpclear" onClick={() => { onChange({ target: { value: '' } }); setOpen(false) }}>시간 지우기</button>}
            <button type="button" className="tpok" onClick={() => { if (!value) onChange({ target: { value: join(cur) } }); setOpen(false) }}>확인</button>
          </div>
        </div>
      )}
    </span>
  )
}
