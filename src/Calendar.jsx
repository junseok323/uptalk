import { TodayBoard } from './Today.jsx'
import { vendorOf } from './biz.js'
import { useEffect, useMemo, useState } from 'react'
import { WD, addDays, ds, fmt, pd, today } from './util.js'
import Avatar from './Avatar.jsx'
import { holidayOf, dayKind } from './holidays.js'

// 구글 캘린더처럼: 왼쪽 분류 목록(켜고 끄기·추가), 가운데 월/주 보기, 오른쪽 선택한 날 일정
export default function Calendar({ me, events, cats, feeds, onGcal, profiles, isManager, sel, setSel, onAdd, onEdit, onDel, onNewCat, onEditCat, onDelCat }) {
  const T = today()
  const S = sel || T
  const [mode, setMode] = useState('month')
  const [anchor, setAnchor] = useState(() => pd(S))
  const [hidden, setHidden] = useState(() => new Set())
  const [mineOnly, setMineOnly] = useState(false)

  // 날짜를 끌어서(예: 27일 → 31일) 기간 일정 만들기
  const [drag, setDrag] = useState(null) // { a, b }
  const lo = drag && (drag.a < drag.b ? drag.a : drag.b), hi = drag && (drag.a < drag.b ? drag.b : drag.a)
  const inDrag = (k) => !!drag && drag.a !== drag.b && k >= lo && k <= hi
  useEffect(() => {
    if (!drag) return
    const up = () => { if (drag.a !== drag.b) onAdd(lo, hi); setDrag(null) }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [drag]) // eslint-disable-line
  const catOf = (e) => cats?.find((c) => c.id === e.category_id)
  const colorOf = (e) => catOf(e)?.color || e.color
  const visible = events.filter((e) => !hidden.has(e.category_id || 'none') &&
    (!mineOnly || e.created_by === me.id || (e.attendees || []).includes(me.id)))

  // 여러 날 일정은 날짜마다 펼친다
  const byDay = useMemo(() => {
    const g = {}
    for (const e of visible) {
      const end = e.end_date && e.end_date > e.date ? e.end_date : e.date
      for (let d = pd(e.date), i = 0; ds(d) <= end && i < 62; d = addDays(d, 1), i++) (g[ds(d)] ||= []).push(e)
    }
    for (const k in g) g[k].sort((a, b) => (a.time ? 1 : 0) - (b.time ? 1 : 0) || (a.time || '').localeCompare(b.time || ''))
    return g
  }, [visible])

  const month = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
  const days = []
  if (mode === 'month') {
    const start = addDays(month, -month.getDay())
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i)
      if (i === 35 && d.getMonth() !== month.getMonth()) break
      days.push(d)
    }
  } else {
    const start = addDays(anchor, -anchor.getDay())
    for (let i = 0; i < 7; i++) days.push(addDays(start, i))
  }
  const shift = (n) => setAnchor(mode === 'month' ? new Date(anchor.getFullYear(), anchor.getMonth() + n, 1) : addDays(anchor, 7 * n))
  const pick = (k) => { setSel(k); if (mode === 'month' && pd(k).getMonth() !== month.getMonth()) setAnchor(pd(k)) }
  const label = mode === 'month'
    ? `${month.getFullYear()}년 ${month.getMonth() + 1}월`
    : `${days[0].getMonth() + 1}월 ${days[0].getDate()}일 – ${days[6].getMonth() + 1}월 ${days[6].getDate()}일`
  const list = byDay[S] || []
  const toggle = (id) => setHidden((h) => { const n = new Set(h); n.has(id) ? n.delete(id) : n.add(id); return n })

  return (
    <section className="cal3">
      <div className="cats">
        <TodayBoard events={events} cats={cats} profiles={profiles} date={S} />
        <button className="btn wide" onClick={() => onAdd(S)}>+ 일정 만들기</button>
        <label className="inline"><input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> 내 일정만</label>
        <h4>업무 분류 {cats && <button className="link small" onClick={onNewCat}>관리</button>}</h4>
        {cats ? <>
          {cats.map((c) => (
            <div key={c.id} className="cat" title={(c.created_by === me.id || isManager) ? '더블클릭하거나 연필을 눌러 이름·색 바꾸기' : ''}
              onDoubleClick={() => { if (c.created_by === me.id || isManager) onEditCat(c) }}>
              <label className="inline"><input type="checkbox" checked={!hidden.has(c.id)} onChange={() => toggle(c.id)} style={{ accentColor: c.color }} /> <i style={{ background: c.color }} />{c.name}</label>
              {(c.created_by === me.id || isManager) && <span className="catacts">
                <button className="ib xs" title="이름·색 바꾸기" aria-label={`${c.name} 수정`} onClick={() => onEditCat(c)}>
                  <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 16h3l8-8-3-3-8 8zM11 6l3 3" /></svg>
                </button>
                <button className="ib xs" title="분류 지우기" aria-label={`${c.name} 지우기`} onClick={() => onDelCat(c)}>
                  <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 6h10M8 6V4h4v2M6 6l1 10h6l1-10" /></svg>
                </button>
              </span>}
            </div>
          ))}
          <button className="link" onClick={onNewCat}>+ 분류 추가 · 색 바꾸기</button>
        </> : <p className="muted small">분류 기능은 서버 준비 후 켜져요.</p>}
        {feeds && <>
          <h4>구글 캘린더</h4>
          {feeds.map((f) => (
            <div key={f.id} className="cat" title={f.created_by === me.id ? '더블클릭해서 연결 관리' : '회사 공용 구글 캘린더'}
              onDoubleClick={() => { if (f.created_by === me.id) onGcal() }}>
              <label className="inline"><input type="checkbox" checked={!hidden.has('gcal:' + f.id)} onChange={() => toggle('gcal:' + f.id)} style={{ accentColor: f.color }} /> <i style={{ background: f.color }} />{f.name}</label>
            </div>
          ))}
          <button className="link" onClick={onGcal}>{feeds.length ? '+ 연결 관리' : '+ 구글 캘린더 연결'}</button>
        </>}
      </div>

      <div className="calmain">
        <div className="calbar">
          <button className="btn ghost" onClick={() => { setAnchor(new Date()); setSel(T) }}>오늘</button>
          <button className="ib" onClick={() => shift(-1)} aria-label="이전">‹</button>
          <button className="ib" onClick={() => shift(1)} aria-label="다음">›</button>
          <strong>{label}</strong>
          <div className="seg" role="tablist">
            <button role="tab" aria-selected={mode === 'month'} className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>월</button>
            <button role="tab" aria-selected={mode === 'week'} className={mode === 'week' ? 'on' : ''} onClick={() => { setMode('week'); setAnchor(pd(S)) }}>주</button>
          </div>
        </div>
        <div className={`grid ${mode}`}>
          {WD.map((w, i) => <div key={w} className={`w ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}`}>{w}</div>)}
          {days.map((d) => {
            const k = ds(d), es = byDay[k] || []
            const max = mode === 'month' ? 3 : 12
            return (
              <div key={k} role="button" tabIndex={0}
                className={`c ${mode === 'month' && d.getMonth() !== month.getMonth() ? 'out' : ''} ${k === T ? 'today' : ''} ${k === S ? 'sel' : ''} ${inDrag(k) ? 'drag' : ''}`}
                onMouseDown={(e) => { if (e.button === 0 && !e.target.closest('.e')) setDrag({ a: k, b: k }) }}
                onMouseEnter={() => setDrag((x) => (x ? { ...x, b: k } : x))}
                onClick={() => pick(k)} onDoubleClick={() => onAdd(k)} onKeyDown={(e) => { if (e.key === 'Enter') pick(k) }}
                aria-label={`${fmt(k)} 일정 ${es.length}건`}>
                <span className={`num ${dayKind(k)}`}>{d.getDate()}</span>{holidayOf(k) && <span className="hol">{holidayOf(k)}</span>}
                {es.slice(0, max).map((e) => {
                  const multi = e.end_date && e.end_date > e.date
                  return (
                    <button key={e.id + k} className={`e ${e.time && !multi ? 'timed' : 'bar'}`} style={{ '--c': colorOf(e) }}
                      onClick={(x) => { x.stopPropagation(); setSel(k); onEdit(e) }} onDoubleClick={(x) => x.stopPropagation()} title={`${vendorOf(e.vendor_id) ? '[' + vendorOf(e.vendor_id) + '] ' : ''}${e.title}${e.location ? ' · ' + e.location : ''}`}>
                      {e.time && !multi && <i />}{e.time && !multi ? `${e.time} ` : ''}{vendorOf(e.vendor_id) && <span className="evd">{vendorOf(e.vendor_id)}</span>}{e.title}
                    </button>
                  )
                })}
                {es.length > max && <span className="more">+{es.length - max}개</span>}
              </div>
            )
          })}
        </div>
      </div>

      <div className="side">
        <h3>{fmt(S)}{S === T ? ' · 오늘' : ''}</h3>
        {list.length ? list.map((e) => {
          const c = catOf(e)
          const mine = e.created_by === me.id
          return (
            <div className="li" key={e.id}>
              <i style={{ background: colorOf(e) }} />
              <div className="lib">
                <b>{e.title}</b>
                <small>
                  {e.end_date && e.end_date > e.date ? `${fmt(e.date)} ~ ${fmt(e.end_date)} · ` : ''}
                  {e.time ? `${e.time}${e.end_time ? ' ~ ' + e.end_time : ''}` : '종일'}
                  {c ? ` · ${c.name}` : ''}
                </small>
                {vendorOf(e.vendor_id) && <small className="evv">🏢 업체 {vendorOf(e.vendor_id)}</small>}
                {e.location && <small>장소 {e.location}</small>}
                {e.memo && <small>{e.memo}</small>}
                {(e.attendees || []).length > 0 && (
                  <div className="att">{e.attendees.map((u) => profiles[u] && <Avatar key={u} p={profiles[u]} small />)}</div>
                )}
                <small>{e.gcal ? `구글 캘린더 · ${e.gcal}` : `등록 ${profiles[e.created_by]?.name ?? ''}`}</small>
              </div>
              {mine && <div className="liacts">
                <button className="link xs" onClick={() => onEdit(e)}>수정</button>
                <button className="link xs" onClick={() => onDel(e.id)}>삭제</button>
              </div>}
            </div>
          )
        }) : <p className="empty">등록된 일정이 없어요.</p>}
        <button className="btn ghost wide" onClick={() => onAdd(S)}>이 날짜에 일정 추가</button>
      </div>
    </section>
  )
}
