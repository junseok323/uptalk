// 출근·외근 현황판: 그날 일정에서 휴가·근무 등록(attendance.js)과 '외근·현장'을 사람별로 모아 보여준다.
// 일정의 분류 이름이나 제목에 외근·출장·현장·야간 등이 있거나 장소가 있으면 외근으로 본다.
import { pd, ds, addDays, fmt } from './util.js'
import { deptOf } from './config.js'
import { attendanceOn, leaveOf } from './attendance.js'

const FIELD = /외근|출장|현장|야간|방문|점검|계측|시험|교육/

export function dayStatus(events, cats, profiles, date) {
  const leave = new Map([...attendanceOn(events, cats, profiles, date)].map(([u, v]) => [u, v.labels]))
  const field = new Map() // uid -> [라벨]
  for (const e of events || []) {
    if (e.gcal || leaveOf(e, cats)) continue
    const end = e.end_date && e.end_date > e.date ? e.end_date : e.date
    if (!(e.date <= date && date <= end)) continue
    const cat = cats?.find((c) => c.id === e.category_id)?.name || ''
    const who = (e.attendees || []).length ? e.attendees : e.created_by ? [e.created_by] : []
    if (FIELD.test(`${cat} ${e.title || ''}`) || e.location) {
      const where = e.location || e.title || cat
      for (const u of who) (field.get(u) || field.set(u, []).get(u)).push(where + (e.time ? ` ${e.time}` : ''))
    }
  }
  return { leave, field }
}

export function TodayBoard({ events, cats, profiles, date, compact }) {
  const T = ds(new Date())
  const d = date || T
  const { leave, field } = dayStatus(events, cats, profiles, d)
  const name = (u) => profiles?.[u]?.name || '알 수 없음'
  const dot = (u) => deptOf(profiles?.[u])?.color
  const title = d === T ? '오늘 현황' : d === ds(addDays(new Date(), 1)) ? '내일 현황' : `${fmt(d)} 현황`
  const row = (map, cls) => [...map].sort((a, b) => name(a[0]).localeCompare(name(b[0]), 'ko')).map(([u, xs]) => (
    <li key={u} className={cls}><i style={{ background: dot(u) || '#888' }} /><b>{name(u)}</b><span>{[...new Set(xs)].join(', ')}</span></li>
  ))
  return (
    <div className={`todayb ${compact ? 'compact' : ''}`}>
      <div className="tbh">{title}<small>{pd(d).getMonth() + 1}/{pd(d).getDate()}</small></div>
      <div className="tbg"><em className="lv">휴가·출근</em>{leave.size ? <ul>{row(leave, 'lv')}</ul> : <span className="none">없음</span>}</div>
      <div className="tbg"><em className="fd">외근</em>{field.size ? <ul>{row(field, 'fd')}</ul> : <span className="none">없음</span>}</div>
      <p className="tbn">[+ 일정 만들기]에서 월차·반차·야간 후 출근을 등록하면 여기에 모여요. '외근·출장·현장'이 들어가거나 장소가 있는 일정은 외근이에요.</p>
    </div>
  )
}
