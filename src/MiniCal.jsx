import { vendorOf } from './biz.js'
// 채팅 화면이 넓을 때 오른쪽에 붙는 작은 캘린더 (창이 좁으면 CSS 로 숨긴다)
import { useEffect, useMemo, useRef, useState } from 'react'
import { WD, addDays, ds, fmt, pd, today } from './util.js'
import { holidayOf, dayKind } from './holidays.js'

export default function MiniCal({ me, events, cats, sel, setSel, onAdd, onEdit, onOpen, onOpenBig }) {
  const T = today()
  const S = sel || T
  const [anchor, setAnchor] = useState(() => { const d = pd(S); return new Date(d.getFullYear(), d.getMonth(), 1) })
  // 패널 폭: 채팅과의 경계선을 잡고 끌어서 바꾼다 (기억해 둔다). 채팅 칸은 최소 520px 남긴다
  // 저장한 폭이 없으면 채팅 글이 실제로 쓰는 폭(약 900px)만 남기고 나머지를 캘린더가 쓴다 (최소 640px)
  const [w, setW] = useState(() => +localStorage.getItem('qm-minical-w') || 0)
  const [vw, setVw] = useState(() => window.innerWidth)
  useEffect(() => { const h = () => setVw(window.innerWidth); window.addEventListener('resize', h); return () => window.removeEventListener('resize', h) }, [])
  const eff = Math.round(Math.max(300, Math.min(w || Math.max(640, vw - 272 - 900), vw - 272 - 520)))
  useEffect(() => {
    document.documentElement.style.setProperty('--mcw', eff + 'px')
    return () => document.documentElement.style.removeProperty('--mcw')
  }, [eff])
  const drag = useRef(null)
  const onDown = (e) => {
    e.preventDefault()
    drag.current = { x: e.clientX, w: eff }
    e.currentTarget.setPointerCapture(e.pointerId)
    document.body.classList.add('mc-resizing')
  }
  const onMove = (e) => {
    if (!drag.current) return
    const max = window.innerWidth - 272 - 520
    setW(Math.max(300, Math.min(max, drag.current.w + drag.current.x - e.clientX)))
  }
  const onUp = () => {
    if (!drag.current) return
    drag.current = null
    document.body.classList.remove('mc-resizing')
    setW((v) => { const r = Math.round(Math.max(300, Math.min(v, window.innerWidth - 272 - 520))); localStorage.setItem('qm-minical-w', r); return r })
  }
  const big = eff >= 480
  const colorOf = (e) => cats?.find((c) => c.id === e.category_id)?.color || e.color || '#ffc000'
  const byDay = useMemo(() => {
    const g = {}
    for (const e of events) {
      const end = e.end_date && e.end_date > e.date ? e.end_date : e.date
      for (let d = pd(e.date), i = 0; ds(d) <= end && i < 62; d = addDays(d, 1), i++) (g[ds(d)] ||= []).push(e)
    }
    for (const k in g) g[k].sort((a, b) => (a.time || '').localeCompare(b.time || ''))
    return g
  }, [events])
  const start = addDays(anchor, -anchor.getDay())
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i))
  const month = anchor.getMonth()
  const move = (n) => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + n, 1))
  const list = byDay[S] || []
  // 다가오는 일정 (선택한 날 다음부터 7일)
  const soon = []
  for (let i = 1; i <= 7 && soon.length < 6; i++) {
    const k = ds(addDays(pd(S), i))
    for (const e of byDay[k] || []) if (!soon.some((x) => x.e.id === e.id)) soon.push({ k, e })
  }
  // 오늘 일정 중 내가 등록했거나 참석자인 것은 빨갛게 서서히 깜빡인다 (시작 1시간 지나면 멈춤)
  const nowHM = new Date(Date.now() - 3600e3).toTimeString().slice(0, 5)
  const hot = (e) => S === T && me && (e.created_by === me.id || (e.attendees || []).includes(me.id)) &&
    (!e.time || e.date !== T || e.time.slice(0, 5) >= nowHM)
  const Row = ({ e, today: td }) => (
    <button type="button" className={`mcev ${td && hot(e) ? 'hot' : ''}`} title={td && hot(e) ? '내가 관련된 오늘 일정' : undefined} onClick={() => onOpen(e.date)}>
      <i style={{ background: colorOf(e) }} />
      <span>{e.title}<small>{e.time ? e.time.slice(0, 5) : '종일'}{vendorOf(e.vendor_id) ? ` · ${vendorOf(e.vendor_id)}` : ''}{e.location ? ` · ${e.location}` : ''}</small></span>
    </button>
  )
  return (
    <aside className={`minical ${big ? 'big' : ''}`} aria-label="캘린더">
      <div className="mcresize" title="끌어서 캘린더 폭 조절 (두 번 누르면 기본 크기)" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onDoubleClick={() => { setW(0); localStorage.removeItem('qm-minical-w') }} />
      <div className="mcin">
      <div className="mch">
        <b>{anchor.getFullYear()}년 {month + 1}월</b>
        <span className="sp" />
        <button type="button" className="ib xs" aria-label="이전 달" onClick={() => move(-1)}>‹</button>
        <button type="button" className="mctoday" onClick={() => { setSel(T); setAnchor(new Date(new Date().getFullYear(), new Date().getMonth(), 1)) }}>오늘</button>
        <button type="button" className="ib xs" aria-label="다음 달" onClick={() => move(1)}>›</button>
      </div>
      <div className="mcgrid">
        {WD.map((w, i) => <span key={w} className={`mcw ${i === 0 ? 'red' : i === 6 ? 'blue' : ''}`}>{w}</span>)}
        {days.map((d) => {
          const k = ds(d)
          const kind = dayKind(k)
          const evs = byDay[k] || []
          return (
            <button type="button" key={k} title={holidayOf(k) || (evs.length ? `일정 ${evs.length}건` : '')}
              className={`mcd ${d.getMonth() !== month ? 'out' : ''} ${k === T ? 'today' : ''} ${k === S ? 'sel' : ''} ${kind}`}
              onClick={() => setSel(k)} onDoubleClick={() => onAdd(k)}>
              {big ? <span className="dn">{d.getDate()}</span> : d.getDate()}
              {big && evs.length > 0 && <span className="chips">{evs.slice(0, 3).map((e, i) => <i key={i} style={{ '--c': colorOf(e) }} title={e.created_by === me?.id ? '두 번 누르면 수정' : e.title}
                onDoubleClick={(x) => { x.stopPropagation(); setSel(k); if (e.created_by === me?.id && onEdit) onEdit(e); else onOpen(k) }}>{e.title}</i>)}{evs.length > 3 && <em>+{evs.length - 3}</em>}</span>}
              {!big && evs.length > 0 && <span className="dots">{evs.slice(0, 3).map((e, i) => <i key={i} style={{ background: colorOf(e) }} />)}</span>}
            </button>
          )
        })}
      </div>
      <div className="mcsec">
        <div className="mct"><b>{S === T ? '오늘' : fmt(S)}</b>{holidayOf(S) && <span className="hol">{holidayOf(S)}</span>}<span className="sp" /><button type="button" className="link xs" onClick={() => onAdd(S)}>+ 일정</button></div>
        {list.length ? list.map((e) => <Row key={e.id} e={e} today />) : <p className="empty">일정이 없어요. 날짜를 두 번 누르면 바로 등록해요.</p>}
      </div>
      {soon.length > 0 && (
        <div className="mcsec">
          <div className="mct"><b>다가오는 일정</b></div>
          {soon.map(({ k, e }) => <div key={e.id + k} className="mcsoon"><time>{fmt(k).replace(/^\d+월 /, '')}</time><Row e={e} /></div>)}
        </div>
      )}
      <button type="button" className="btn ghost mcbig" onClick={onOpenBig}>캘린더 크게 보기</button>
      </div>
    </aside>
  )
}
