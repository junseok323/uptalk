import { useState } from 'react'
import { WD, addDays, ds, fmt, pd, today } from './util.js'

export default function Calendar({ events, profiles, me, sel, setSel, onAdd, onDel }) {
  const T = today()
  const S = sel || T
  const [month, setMonth] = useState(() => { const d = pd(S); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const shift = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  const byDay = {}
  for (const e of events) (byDay[e.date] ||= []).push(e)
  for (const k in byDay) byDay[k].sort((a, b) => (a.time || '').localeCompare(b.time || ''))

  const start = addDays(month, -month.getDay())
  const cells = []
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i)
    if (i === 35 && d.getMonth() !== month.getMonth()) break
    cells.push(d)
  }
  const pick = (k) => {
    setSel(k)
    const d = pd(k)
    if (d.getMonth() !== month.getMonth()) setMonth(new Date(d.getFullYear(), d.getMonth(), 1))
  }
  const list = byDay[S] || []

  return (
    <section className="cal">
      <div>
        <div className="calbar">
          <button className="btn ghost" onClick={() => shift(-1)} aria-label="이전 달">‹</button>
          <button className="btn ghost" onClick={() => { const n = new Date(); setMonth(new Date(n.getFullYear(), n.getMonth(), 1)); setSel(T) }}>오늘</button>
          <button className="btn ghost" onClick={() => shift(1)} aria-label="다음 달">›</button>
          <strong>{month.getFullYear()}년 {month.getMonth() + 1}월</strong>
        </div>
        <div className="grid">
          {WD.map((w, i) => <div key={w} className="w" style={i === 0 ? { color: 'var(--acc)' } : null}>{w}</div>)}
          {cells.map((d) => {
            const k = ds(d), es = byDay[k] || []
            return (
              <button key={k} className={`c ${d.getMonth() !== month.getMonth() ? 'out' : ''} ${k === T ? 'today' : ''} ${k === S ? 'sel' : ''}`}
                onClick={() => pick(k)} onDoubleClick={() => onAdd(k)} aria-label={`${fmt(k)} 일정 ${es.length}건`}>
                <span className="num">{d.getDate()}</span>
                {es.slice(0, 2).map((e) => <span key={e.id} className="e" style={{ background: e.color }}>{e.time ? e.time + ' ' : ''}{e.title}</span>)}
                {es.length > 2 && <span className="more">+{es.length - 2}</span>}
              </button>
            )
          })}
        </div>
      </div>
      <div className="side">
        <h3>{fmt(S)}{S === T ? ' · 오늘' : ''}</h3>
        {list.length ? list.map((e) => (
          <div className="li" key={e.id}>
            <i style={{ background: e.color }} />
            <div>
              <b>{e.title}</b>
              <small>{e.time || '종일'}{e.memo ? ` · ${e.memo}` : ''} · {profiles[e.created_by]?.name ?? ''}</small>
            </div>
            {e.created_by === me.id && <button className="x" aria-label="일정 삭제" onClick={() => onDel(e.id)}>×</button>}
          </div>
        )) : <p className="empty">등록된 일정이 없어요.</p>}
        <button className="btn wide" onClick={() => onAdd(S)}>이 날짜에 일정 추가</button>
      </div>
    </section>
  )
}
