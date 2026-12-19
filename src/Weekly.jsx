// 주간 리포트: 지난주(월~일) 업무 완료율, 기한 지난 업무, 출장 횟수.
// 월요일 아침 8시 이후 처음 켜면 한 번 뜬다. 관리자는 전체 직원, 나머지는 내 것만 본다.
import { useEffect, useMemo, useState } from 'react'
import { LocalNotifications } from '@capacitor/local-notifications'
import { Modal } from './Dialogs.jsx'
import { supabase } from './supabase.js'
import { parseTask } from './taskmeta.js'
import { isAndroid, CHAT_CHANNEL, NOTIFY_SOUND } from './platform.js'
import { SOLO, ds, addDays, fmt } from './util.js'
import { deptOf, isPerson } from './config.js'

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
    if (p.cancelled) continue
    const doneAt = p.completedAt || (t.done ? new Date(t.updated_at || t.created_at) : null)
    if (p.dueAt && p.dueAt >= start && p.dueAt < end) { r.due++; if (t.done) r.dueDone++ }
    if (t.done && doneAt && doneAt >= start && doneAt < end) r.done++
    if (!t.done && p.dueAt && p.dueAt.getTime() < now) r.late.push({ t, p })
  }
  return [...rows.values()]
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '-')

export function WeeklyDialog({ me, isManager, tasks, profiles, onClose }) {
  const wk = useMemo(() => lastWeek(), [])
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
  const lates = rows.flatMap((r) => r.late.map((x) => ({ ...x, uid: r.uid }))).sort((a, b) => a.p.dueAt - b.p.dueAt).slice(0, 30)
  return (
    <Modal title={`주간 리포트 · ${fmt(ds(wk.start))} ~ ${fmt(ds(addDays(wk.end, -1)))}`} ok="확인" onClose={onClose} onSubmit={onClose} hideCancel wide>
      <div className="weekly">
        <p className="wsub">{isManager ? '전체 직원' : '내 업무'} 기준이에요.</p>
        <div className="wtiles">
          <div><b>{pct(sum.dueDone, sum.due)}</b><span>지난주 기한 업무 완료율<br />({sum.dueDone}/{sum.due}건)</span></div>
          <div><b>{sum.done}건</b><span>지난주에 완료한 업무</span></div>
          <div className={sum.late ? 'bad' : ''}><b>{sum.late}건</b><span>지금 기한이 지난 업무</span></div>
          <div><b>{trips === null ? '…' : trips === false ? '-' : sum.trip + '회'}</b><span>현장 출장 (출장 일지)</span></div>
        </div>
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
      </div>
    </Modal>
  )
}

// 월요일 8시 이후 처음 켜면 한 번 띄운다. 안드로이드는 다음 월요일 9시에 알림도 예약한다
export function useWeeklyPrompt(uid) {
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
    if (isAndroid) {
      const d = new Date(); d.setHours(9, 0, 0, 0)
      let next = addDays(d, (8 - d.getDay()) % 7 || 7)
      if (d.getDay() === 1 && Date.now() < d.getTime()) next = d
      LocalNotifications.schedule({ notifications: [{ id: 830001, title: '주간 리포트', body: '지난주 업무 완료율과 기한 지난 업무를 확인해 보세요.', channelId: CHAT_CHANNEL, sound: NOTIFY_SOUND, schedule: { at: next, allowWhileIdle: true }, extra: { view: 'tasks' }, group: 'uptalk-weekly' }] }).catch(() => {})
    }
    return () => { clearTimeout(t); clearInterval(i) }
  }, [uid])
  return [open, setOpen]
}
