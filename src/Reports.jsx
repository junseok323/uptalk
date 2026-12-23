// 저장된 주간·월간 리포트 (서버 022 reports 표, make_report). 관리자·경영지원부만 본다.
// 주간은 매주 월요일 오전, 월간은 매달 1일 오전에 서버가 저장하고, 관리자가 리포트를 열 때 없으면 바로 만든다.
import { Fragment, useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { ds, fmt } from './util.js'

const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '-')
const day = (s) => fmt(String(s).slice(0, 10))
export const periodLabel = (r) => r.kind === 'month'
  ? `${String(r.start ?? r.period_start).slice(0, 4)}년 ${Number(String(r.start ?? r.period_start).slice(5, 7))}월`
  : `${day(r.start ?? r.period_start)} ~ ${day(ds(new Date(new Date(String(r.end ?? r.period_end).slice(0, 10) + 'T12:00:00').getTime() - 86400e3)))}`

// 지난주·지난달 리포트를 저장소에서 읽고, 없으면 만들어 저장한다
export async function ensureReport(kind, start) {
  const key = ds(start)
  const { data, error } = await supabase.from('reports').select('data').eq('kind', kind).eq('period_start', key).maybeSingle()
  if (error) return { error }
  if (data) return { data: data.data }
  const r = await supabase.rpc('make_report', { p_kind: kind, p_start: key, p_save: true })
  return r.error ? { error: r.error } : { data: r.data }
}

// 공지 확인 안 한 직원 (리포트 data.people 의 notice_missed)
export function NoticeMisses({ data }) {
  const [open, setOpen] = useState(null)
  const ppl = (data?.people || []).filter((p) => p.notice_missed > 0)
  if (!data) return null
  if (!ppl.length) return <p className="wsub">기간 안의 공지를 모두 확인했어요.</p>
  return (
    <table className="wtable wundone">
      <thead><tr><th>이름</th><th>확인 안 한 공지</th></tr></thead>
      <tbody>{ppl.map((p) => <Fragment key={p.id}>
        <tr className="click" onClick={() => setOpen(open === p.id ? null : p.id)}><td>{open === p.id ? '▾ ' : '▸ '}{p.name}</td><td className="bad">{p.notice_missed}건</td></tr>
        {open === p.id && <tr className="wsubrow"><td colSpan={2}><ul className="wlate">{p.notices.map((n, i) => <li key={i}><b>{n.title}</b><span>{day(n.day)}</span></li>)}</ul></td></tr>}
      </Fragment>)}</tbody>
    </table>
  )
}

// 월간 리포트의 활용 포인트 순위 (서버 023). 포상 기간이 아닌 달이나 서버 설정 전이면 안 보인다
function MonthPoints({ data }) {
  const [rows, setRows] = useState(null)
  const start = String(data.start).slice(0, 10)
  useEffect(() => {
    let live = true
    setRows(null)
    supabase.from('app_settings').select('value').eq('key', 'points_season').maybeSingle().then(async (s) => {
      if (!s.data || start < JSON.parse(s.data.value).start) return
      const r = await supabase.rpc('points_rank', { p_month: start })
      if (live && !r.error) setRows(r.data.filter((x) => x.total > 0))
    })
    return () => { live = false }
  }, [start])
  if (!rows?.length) return null
  const name = (id) => data.people?.find((p) => p.id === id)?.name || '알 수 없음'
  return <>
    <h4>활용 포인트 순위</h4>
    <table className="wtable">
      <thead><tr><th>이름</th><th>순위</th><th>합계</th><th>업무</th><th>사진</th><th>공지</th><th>당번</th><th>고마워요</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.user_id}><td>{name(r.user_id)}</td><td>{r.rank}등</td><td>{r.total}점</td><td>{r.task}</td><td>{r.photo}</td><td>{r.notice}</td><td>{r.duty}</td><td>{r.kudos}</td></tr>)}</tbody>
    </table>
  </>
}

export function ReportView({ data }) {
  const ppl = data.people || []
  const s = ppl.reduce((a, p) => ({ due: a.due + p.due, dd: a.dd + p.due_done, done: a.done + p.done, undone: a.undone + p.undone, failed: a.failed + p.failed, nm: a.nm + p.notice_missed }), { due: 0, dd: 0, done: 0, undone: 0, failed: 0, nm: 0 })
  const unit = data.kind === 'month' ? '이번 달' : '이번 주'
  return (
    <div className="report">
      <p className="wsub">{data.kind === 'month' ? '월간' : '주간'} 리포트 · {periodLabel(data)} · {new Date(data.made_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 저장</p>
      <div className="wtiles">
        <div><b>{pct(s.dd, s.due)}</b><span>기한 업무 완료율<br />({s.dd}/{s.due}건)</span></div>
        <div><b>{s.done}건</b><span>완료한 업무</span></div>
        <div className={s.undone ? 'bad' : ''}><b>{s.undone}건</b><span>지시받고 안 한 업무<br />(기간 끝 기준)</span></div>
        <div className={s.failed ? 'bad' : ''}><b>{s.failed}건</b><span>{unit} 실패</span></div>
        <div className={s.nm ? 'bad' : ''}><b>{s.nm}건</b><span>공지 확인 안 함</span></div>
      </div>
      <h4>직원별</h4>
      <table className="wtable">
        <thead><tr><th>이름</th><th>기한 완료</th><th>완료</th><th>안 한 업무</th><th>실패</th><th>실패 포인트</th><th>공지 미확인</th></tr></thead>
        <tbody>{ppl.map((p) => (
          <tr key={p.id}><td>{p.name}</td><td>{p.due ? `${p.due_done}/${p.due}` : '-'}</td><td>{p.done}</td>
            <td className={p.undone ? 'bad' : ''}>{p.undone}</td><td className={p.failed ? 'bad' : ''}>{p.failed}</td>
            <td>{p.fail_points}점</td><td className={p.notice_missed ? 'bad' : ''}>{p.notice_missed}</td></tr>
        ))}</tbody>
      </table>
      {data.kind === 'month' && <MonthPoints data={data} />}
      <h4>공지 확인 안 한 직원</h4>
      <NoticeMisses data={data} />
      {(data.notices || []).some((n) => n.missing.length) && <>
        <h4>공지별</h4>
        <ul className="wlate">{data.notices.filter((n) => n.missing.length).map((n, i) => (
          <li key={i}><b>{n.title} <small>{day(n.day)}</small></b><span>{n.missing.join(', ')}</span></li>
        ))}</ul>
      </>}
    </div>
  )
}

// 보관함: 주간·월간 저장 리포트 목록 → 하나 골라 보기
export function ReportArchive({ onBack }) {
  const [kind, setKind] = useState('week')
  const [list, setList] = useState(null)
  const [pick, setPick] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    setList(null); setPick(null)
    supabase.from('reports').select('kind,period_start,period_end,created_at').eq('kind', kind).order('period_start', { ascending: false }).limit(120)
      .then(({ data, error }) => { if (error) { setErr(error.code === 'PGRST205' || error.code === '42P01' ? '서버 설정(SQL 022)이 아직이에요.' : error.message); setList([]) } else setList(data || []) })
  }, [kind])
  const open = async (r) => {
    const { data, error } = await supabase.from('reports').select('data').eq('kind', r.kind).eq('period_start', r.period_start).single()
    if (error) return setErr(error.message)
    setPick(data.data)
  }
  return (
    <div className="weekly">
      <div className="seg rseg" role="tablist">
        <button type="button" className={kind === 'week' ? 'on' : ''} onClick={() => setKind('week')}>주간</button>
        <button type="button" className={kind === 'month' ? 'on' : ''} onClick={() => setKind('month')}>월간</button>
        <button type="button" className="link" onClick={pick ? () => setPick(null) : onBack}>{pick ? '← 목록' : '← 지난주 리포트로'}</button>
      </div>
      {err && <p className="wsub bad">{err}</p>}
      {pick ? <ReportView data={pick} /> : list === null ? <p className="wsub">불러오는 중…</p> : list.length ? (
        <ul className="rlist">{list.map((r) => (
          <li key={r.period_start}><button type="button" className="link" onClick={() => open(r)}>{periodLabel(r)}</button><small>{new Date(r.created_at).toLocaleDateString('ko-KR')} 저장</small></li>
        ))}</ul>
      ) : <p className="wsub">저장된 {kind === 'month' ? '월간' : '주간'} 리포트가 아직 없어요.</p>}
    </div>
  )
}
