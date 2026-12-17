// 채팅 화면이 넓을 때 오른쪽에 붙는 작은 캘린더 (창이 좁으면 CSS 로 숨긴다)
import { useMemo, useState } from 'react'
import { WD, addDays, ds, fmt, pd, today } from './util.js'
import { holidayOf, dayKind } from './holidays.js'

export default function MiniCal({ events, cats, sel, setSel, onAdd, onOpen, onOpenBig }) {
  const T = today()
  const S = sel || T
  const [anchor, setAnchor] = useState(() => { const d = pd(S); return new Date(d.getFullYear(), d.getMonth(), 1) })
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
  const Row = ({ e }) => (
    <button type="button" className="mcev" onClick={() => onOpen(e.date)}>
      <i style={{ background: colorOf(e) }} />
      <span>{e.title}<small>{e.time ? e.time.slice(0, 5) : '종일'}{e.location ? ` · ${e.location}` : ''}</small></span>
    </button>
  )
  return (
    <aside className="minical" aria-label="캘린더">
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
              {d.getDate()}
              {evs.length > 0 && <span className="dots">{evs.slice(0, 3).map((e, i) => <i key={i} style={{ background: colorOf(e) }} />)}</span>}
            </button>
          )
        })}
      </div>
      <div className="mcsec">
        <div className="mct"><b>{S === T ? '오늘' : fmt(S)}</b>{holidayOf(S) && <span className="hol">{holidayOf(S)}</span>}<span className="sp" /><button type="button" className="link xs" onClick={() => onAdd(S)}>+ 일정</button></div>
        {list.length ? list.map((e) => <Row key={e.id} e={e} />) : <p className="empty">일정이 없어요. 날짜를 두 번 누르면 바로 등록해요.</p>}
      </div>
      {soon.length > 0 && (
        <div className="mcsec">
          <div className="mct"><b>다가오는 일정</b></div>
          {soon.map(({ k, e }) => <div key={e.id + k} className="mcsoon"><time>{fmt(k).replace(/^\d+월 /, '')}</time><Row e={e} /></div>)}
        </div>
      )}
      <button type="button" className="btn ghost mcbig" onClick={onOpenBig}>캘린더 크게 보기</button>
    </aside>
  )
}
