// 주간 리포트: 지난주(월~일) 업무 완료율, 기한 지난 업무, 출장 횟수, 지시받고 안 한 업무(실패 포함).
// 월요일 아침 8시 이후 처음 켜면 한 번 뜬다. 관리자는 전체 직원, 나머지는 내 것만 본다.
// 관리자는 [직원에게 개별 알림 보내기]로 안 한 업무 목록을 직원마다 1:1 메시지로 보낼 수 있다 (서버 017, 월요일 9시 자동으로도 간다).
import { Fragment, useEffect, useMemo, useState } from 'react'
import { LocalNotifications } from '@capacitor/local-notifications'
import { useNotifyOff } from './useNotifyOff.js'
import { Modal } from './Dialogs.jsx'
import { supabase } from './supabase.js'
import { parseTask } from './taskmeta.js'
import { workMs } from './holidays.js'
import { isAndroid, CHAT_CHANNEL, NOTIFY_SOUND } from './platform.js'
import { SOLO, ds, addDays, fmt } from './util.js'
import { deptOf, isPerson } from './config.js'
import { ensureReport, NoticeMisses, ReportArchive } from './Reports.jsx'

export function lastWeek(now = new Date()) {
  const d = new Date(now); d.setHours(0, 0, 0, 0)
  const mon = addDays(d, -((d.getDay() + 6) % 7)) // 이번 주 월요일
  return { start: addDays(mon, -7), end: mon, key: ds(mon) } // [start, end)
}

export function weeklyStats(tasks, uids, { start, end }, now = Date.now()) {
  const rows = new Map(uids.map((u) => [u, { uid: u, due: 0, dueDone: 0, done: 0, late: [] }]))
  for (const t of tasks || []) {
    const r = rows.get(t.assignee)
    if (!r) continue
    const p = parseTask(t)
    if (p.cancelled || (p.approval && p.status === 'rejected')) continue // 반려도 결재를 한 것
    const doneAt = p.completedAt || (t.done ? new Date(t.updated_at || t.created_at) : null)
    if (p.dueAt && p.dueAt >= start && p.dueAt < end) { r.due++; if (t.done) r.dueDone++ }
    if (t.done && doneAt && doneAt >= start && doneAt < end) r.done++
    if (!t.done && p.dueAt && p.dueAt.getTime() < now) r.late.push({ t, p })
  }
  return [...rows.values()]
}

// 지시받고 안 한 업무: 다른 사람이 지시했고, 완료·취소·거절 안 됐고, 기한이 지났거나 (기한 없이) 7일 넘게 수락도 안 한 것.
// 서버 undone_tasks() (017, 024) 와 같은 기준. 기한이 지난 날수는 쉬는 날을 빼고 센다
export function undoneTasks(tasks, now = Date.now()) {
  const out = []
  for (const t of tasks || []) {
    if (t.done || !t.created_by || t.created_by === t.assignee) continue
    const p = parseTask(t)
    if (p.cancelled || p.status === 'rejected') continue
    const over = !!p.dueAt && p.dueAt.getTime() < now
    const age = Math.floor((now - new Date(t.created_at).getTime()) / 86400e3)
    if (!over && !(!p.dueAt && !p.acceptedAt && age >= 7)) continue
    out.push({ t, p, over, days: over ? Math.floor(workMs(p.dueAt, now) / 86400e3) : age })
  }
  return out.sort((a, b) => b.p.failed - a.p.failed || b.over - a.over || b.days - a.days)
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '-')

export function WeeklyDialog({ me, isManager, isAdmin, tasks, profiles, onFail, onClose }) {
  const wk = useMemo(() => lastWeek(), [])
  const [sentLog, setSentLog] = useState(null) // uid -> 보낸 시각 (이번 주), null = 볼 수 없음
  const [sending, setSending] = useState(false)
  const [sendMsg, setSendMsg] = useState('')
  const [openUid, setOpenUid] = useState(null)
  const [armed, setArmed] = useState(null) // [실패] 한 번 누르면 확인 버튼으로 바뀐다
  const [archive, setArchive] = useState(false) // 지난 주간·월간 리포트 보관함
  const [rep, setRep] = useState(null) // 지난주 저장 리포트 (공지 미확인 등). false = 서버 설정 전
  useEffect(() => {
    if (!isManager) return
    ensureReport('week', wk.start).then((r) => setRep(r.error ? false : r.data))
    const now = new Date(), m0 = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    ensureReport('month', m0) // 지난달 리포트도 없으면 만들어 둔다
  }, [isManager, wk])
  const loadLog = () => {
    if (!isManager) return
    supabase.from('weekly_undone_log').select('user_id,sent_at').eq('week', ds(wk.end)).then(({ data, error }) => {
      if (error) return setSentLog(null)
      setSentLog(Object.fromEntries((data || []).map((x) => [x.user_id, new Date(x.sent_at)])))
    })
  }
  useEffect(loadLog, [isManager, wk]) // eslint-disable-line react-hooks/exhaustive-deps
  // 실패 포인트 (서버 018 fail_points: 전체 기간. 없으면 앱에 불러온 업무로 센다)
  const [srvPts, setSrvPts] = useState(null)
  useEffect(() => {
    if (!isManager) return
    supabase.rpc('fail_points').then(({ data, error }) => { if (!error) setSrvPts(Object.fromEntries((data || []).map((x) => [x.user_id, { pts: x.points, open: x.unacked }]))) })
  }, [isManager])
  const sendAll = async () => {
    setSending(true); setSendMsg('')
    const { data, error } = await supabase.rpc('weekly_undone_send')
    setSending(false)
    if (error) return setSendMsg(error.code === 'PGRST202' || error.code === '42883' ? '서버 설정(SQL 017)을 먼저 실행해야 보낼 수 있어요.' : error.message)
    setSendMsg(data ? `${data}명에게 1:1 메시지로 보냈어요.` : '새로 보낼 사람이 없어요. (이번 주에 이미 보냈거나 안 한 업무가 없어요)')
    loadLog()
  }
  const [trips, setTrips] = useState(null) // uid -> 횟수, null = 불러오는 중, false = 볼 수 없음
  const uids = useMemo(() => isManager
    ? Object.values(profiles).filter((p) => isPerson(p) && deptOf(p)).map((p) => p.id)
    : [me.id], [isManager, profiles, me.id])
  useEffect(() => {
    let q = supabase.from('trips').select('user_id,kind,created_at').gte('created_at', wk.start.toISOString()).lt('created_at', wk.end.toISOString()).limit(2000)
    if (!isManager) q = q.eq('user_id', me.id)
    q.then(({ data, error }) => {
      if (error) return setTrips(false)
      const m = {}
      for (const x of data || []) if (x.kind === 'site') m[x.user_id] = (m[x.user_id] || 0) + 1
      setTrips(m)
    })
  }, [wk, isManager, me.id])
  const rows = weeklyStats(tasks, uids, wk).filter((r) => isManager ? r.due || r.done || r.late.length || trips?.[r.uid] : true)
  const name = (u) => profiles[u]?.name || '알 수 없음'
  rows.sort((a, b) => b.late.length - a.late.length || name(a.uid).localeCompare(name(b.uid), 'ko'))
  const sum = rows.reduce((s, r) => ({ due: s.due + r.due, dueDone: s.dueDone + r.dueDone, done: s.done + r.done, late: s.late + r.late.length, trip: s.trip + (trips?.[r.uid] || 0) }), { due: 0, dueDone: 0, done: 0, late: 0, trip: 0 })
  const undone = undoneTasks(tasks).filter((x) => uids.includes(x.t.assignee))
  const byUser = new Map()
  for (const x of undone) { if (!byUser.has(x.t.assignee)) byUser.set(x.t.assignee, []); byUser.get(x.t.assignee).push(x) }
  const undoneRows = [...byUser.entries()].sort((a, b) => b[1].length - a[1].length || name(a[0]).localeCompare(name(b[0]), 'ko'))
  const nFail = undone.filter((x) => x.p.failed).length
  const toSend = undoneRows.filter(([u]) => u !== me.id && !sentLog?.[u]).length
  const undoneLine = ({ t, p, over, days }, who) => (
    <li key={t.id}>
      <b>{p.failed && <em className="urg fail">실패</em>}{p.title}</b>
      <span>{who ? name(t.assignee) + ' · ' : ''}{name(t.created_by)}{p.approval ? '님이 결재요청' : ' 지시'} · {over ? `기한 ${fmt(ds(p.dueAt))} · ${days}일 지남` : `${days}일째 수락 안 함`}
        {isManager && onFail && !p.approval && (!p.failMarked || isAdmin) && (armed === t.id
          ? <button type="button" className="link bad" onClick={() => { setArmed(null); onFail(t, !p.failMarked) }}>{p.failMarked ? '실패 취소 확인' : '정말 실패 처리'}</button>
          : <button type="button" className={`link ${p.failMarked ? '' : 'bad'}`} title={p.failMarked ? '' : '지금 실패로 처리하고 담당자에게 1:1로 알려요'} onClick={() => setArmed(t.id)}>{p.failMarked ? '실패 취소' : '실패'}</button>)}
      </span>
    </li>
  )
  const ptsOf = (u) => srvPts ? srvPts[u] || { pts: 0, open: 0 } : (() => {
    const mine = (tasks || []).filter((t) => t.assignee === u).map(parseTask).filter((p) => p.failMarked)
    return { pts: mine.length, open: mine.filter((p) => !p.failAcked).length }
  })()
  const ptsRows = uids.map((u) => ({ u, ...ptsOf(u) })).filter((r) => r.pts).sort((a, b) => b.pts - a.pts || name(a.u).localeCompare(name(b.u), 'ko'))
  const lates = rows.flatMap((r) => r.late.map((x) => ({ ...x, uid: r.uid }))).sort((a, b) => a.p.dueAt - b.p.dueAt).slice(0, 30)
  return (
    <Modal title={`주간 리포트 · ${fmt(ds(wk.start))} ~ ${fmt(ds(addDays(wk.end, -1)))}`} ok="확인" onClose={onClose} onSubmit={onClose} hideCancel wide>
      {archive ? <ReportArchive onBack={() => setArchive(false)} /> : <div className="weekly">
        {isManager && <button type="button" className="link rarch" onClick={() => setArchive(true)}>지난 주간·월간 리포트 보기 ›</button>}
        <p className="wsub">{isManager ? '전체 직원' : '내 업무'} 기준이에요.</p>
        <div className="wtiles">
          <div><b>{pct(sum.dueDone, sum.due)}</b><span>지난주 기한 업무 완료율<br />({sum.dueDone}/{sum.due}건)</span></div>
          <div><b>{sum.done}건</b><span>지난주에 완료한 업무</span></div>
          <div className={sum.late ? 'bad' : ''}><b>{sum.late}건</b><span>지금 기한이 지난 업무</span></div>
          <div className={undone.length ? 'bad' : ''}><b>{undone.length}건</b><span>지시받고 안 한 업무<br />(실패 {nFail}건)</span></div>
          <div><b>{trips === null ? '…' : trips === false ? '-' : sum.trip + '회'}</b><span>현장 출장 (출장 일지)</span></div>
        </div>
        {isManager && <>
          <h4>지시받고 안 한 업무 · 직원별</h4>
          {undoneRows.length ? <>
            <table className="wtable wundone">
              <thead><tr><th>이름</th><th>안 한 업무</th><th>실패</th><th>이번 주 알림</th></tr></thead>
              <tbody>{undoneRows.map(([u, list]) => <Fragment key={u}>
                <tr className="click" onClick={() => setOpenUid(openUid === u ? null : u)}>
                  <td>{openUid === u ? '▾ ' : '▸ '}{name(u)}</td><td className="bad">{list.length}</td><td className={list.some((x) => x.p.failed) ? 'bad' : ''}>{list.filter((x) => x.p.failed).length}</td>
                  <td>{u === me.id ? '-' : sentLog?.[u] ? `보냄 ${sentLog[u].getMonth() + 1}/${sentLog[u].getDate()}` : sentLog ? '안 보냄' : '-'}</td>
                </tr>
                {openUid === u && <tr className="wsubrow"><td colSpan={4}><ul className="wlate">{list.map((x) => undoneLine(x, false))}</ul></td></tr>}
              </Fragment>)}</tbody>
            </table>
            <div className="wsend">
              <button type="button" className="btn" disabled={sending || !toSend} onClick={sendAll}>{sending ? '보내는 중…' : `직원에게 개별 알림 보내기${toSend ? ` (${toSend}명)` : ''}`}</button>
              <small>{sendMsg || '안 한 업무 목록을 직원마다 나와의 1:1 대화로 보내요. 매주 월요일 오전 9시에는 자동으로 가요.'}</small>
            </div>
          </> : <p className="wsub">지시받고 안 한 업무가 없어요.</p>}
        </>}
        {isManager && <>
          <h4>지난주 공지 확인 안 한 직원</h4>
          {rep === null ? <p className="wsub">불러오는 중…</p> : rep === false ? <p className="wsub">서버 설정(SQL 022) 후에 보여요.</p> : <NoticeMisses data={rep} />}
        </>}
        {isManager && <>
          <h4>실패 포인트 · 직원별 (누적)</h4>
          {ptsRows.length ? (
            <table className="wtable">
              <thead><tr><th>이름</th><th>실패 포인트</th><th>실패 인정 안 함</th></tr></thead>
              <tbody>{ptsRows.map((r) => <tr key={r.u}><td>{name(r.u)}</td><td className="bad">{r.pts}점</td><td className={r.open ? 'bad' : ''}>{r.open ? `${r.open}건` : '-'}</td></tr>)}</tbody>
            </table>
          ) : <p className="wsub">실패 포인트가 있는 직원이 없어요.</p>}
        </>}
        {!isManager && ptsOf(me.id).pts > 0 && <p className="wsub">내 실패 포인트 <b className="bad">{ptsOf(me.id).pts}점</b></p>}
        {!isManager && undone.length > 0 && <>
          <h4>지시받고 아직 안 한 업무</h4>
          <ul className="wlate">{undone.map((x) => undoneLine(x, false))}</ul>
        </>}
        {isManager && rows.length > 0 && (
          <table className="wtable">
            <thead><tr><th>이름</th><th>기한 완료</th><th>완료</th><th>지연</th><th>출장</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.uid}><td>{name(r.uid)}</td><td>{r.due ? `${r.dueDone}/${r.due}` : '-'}</td><td>{r.done}</td><td className={r.late.length ? 'bad' : ''}>{r.late.length}</td><td>{trips ? trips[r.uid] || 0 : '-'}</td></tr>
            ))}</tbody>
          </table>
        )}
        {lates.length > 0 && <>
          <h4>기한이 지난 업무</h4>
          <ul className="wlate">{lates.map(({ t, p, uid }) => (
            <li key={t.id}><b>{p.title}</b><span>{isManager ? name(uid) + ' · ' : ''}기한 {fmt(ds(p.dueAt))}</span></li>
          ))}</ul>
        </>}
      </div>}
    </Modal>
  )
}

// 월요일 8시 이후 처음 켜면 한 번 띄운다. 안드로이드는 다음 월요일 9시에 알림도 예약한다
export function useWeeklyPrompt(uid) {
  const off = useNotifyOff()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!uid || SOLO) return
    const check = () => {
      const now = new Date()
      const { key } = lastWeek(now)
      if (now.getDay() === 0 || (now.getDay() === 1 && now.getHours() < 8)) return
      if (localStorage.getItem('qm-weekly-seen') === key) return
      // 처음 쓰는 사람은 이번 주부터 (설치하자마자 뜨지 않게)
      if (!localStorage.getItem('qm-weekly-seen')) { localStorage.setItem('qm-weekly-seen', key); if (now.getDay() !== 1) return }
      localStorage.setItem('qm-weekly-seen', key)
      setOpen(true)
    }
    const t = setTimeout(check, 5000)
    const i = setInterval(check, 10 * 60e3)
    if (isAndroid && !off) {
      const d = new Date(); d.setHours(9, 0, 0, 0)
      let next = addDays(d, (8 - d.getDay()) % 7 || 7)
      if (d.getDay() === 1 && Date.now() < d.getTime()) next = d
      LocalNotifications.schedule({ notifications: [{ id: 830001, title: '주간 리포트', body: '지난주 업무 완료율과 기한 지난 업무를 확인해 보세요.', channelId: CHAT_CHANNEL, sound: NOTIFY_SOUND, schedule: { at: next, allowWhileIdle: true }, extra: { view: 'tasks' }, group: 'uptalk-weekly' }] }).catch(() => {})
    }
    return () => { clearTimeout(t); clearInterval(i) }
  }, [uid, off])
  return [open, setOpen]
}
