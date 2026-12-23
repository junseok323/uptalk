// 활용 포인트와 월간 포상 (서버 023: points_rank, kudos, duty_done, app_settings 의 points_season)
// 실시간 전체 순위를 직원 모두가 본다. 점수 규칙을 바꾸면 023 _points_calc 와 아래 RULES 를 같이 바꿀 것.
// 실패 포인트와는 따로다.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Modal } from './Dialogs.jsx'
import Avatar from './Avatar.jsx'
import { supabase } from './supabase.js'
import { notify } from './platform.js'
import { dutyOn } from './duty.js'
import { deptOf, isPerson } from './config.js'
import { SOLO, ds, pd, addDays, today } from './util.js'

const RULES = [
  ['task', '업무', '건당 3점', '지시받은 업무를 기한 안에 끝내고 [완료]를 누르세요.', '한 달 최대 30점이에요. 업무가 10건을 넘으면 기한을 지킨 비율로 계산해요. 내가 만든 내 할 일은 점수가 없어요.'],
  ['photo', '사진', '하루 2점씩', '휴대폰 업무 화면의 [재하시험 사진]이나 [계측기기 사진]으로 찍어 올리세요.', '두 종류를 다 올리면 하루 4점이에요. 같은 종류는 여러 장 올려도 하루 한 번만 세요.'],
  ['notice', '공지', '1점', '공지가 올라온 날 바로 [읽음]을 누르세요.', '다음 날 누르면 점수가 없어요.'],
  ['duty', '당번', '1점', '당번인 날 치운 다음 [당번 완료]를 누르세요.', '이 화면이나 당번 화면에 버튼이 보여요. 그날 안에 눌러야 해요.'],
  ['kudos', '고마워요', '2점', '동료에게 [고마워요]를 받으면 점수가 올라요.', '보내는 사람은 점수가 없고, 일주일에 3번까지 보낼 수 있어요.']
]
const KUDOS_WEEK = 3
const won = (n) => (n % 10000 ? `${n.toLocaleString()}원` : `${n / 10000}만원`)
const mon = (d) => `${d.getMonth() + 1}월`
const noServer = (e) => ['PGRST202', 'PGRST205', '42883', '42P01'].includes(e?.code)
const errText = (e) => (noServer(e) ? '서버 설정(SQL 023)이 아직이에요.' : e.message)

// 고마워요를 받으면 알림
export function useKudosNotify(me, profiles) {
  const live = useRef(profiles)
  live.current = profiles
  useEffect(() => {
    if (!me?.id || SOLO) return
    const c = supabase.channel('qm-kudos')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'kudos', filter: `to_user=eq.${me.id}` }, ({ new: k }) =>
        notify({ title: `${live.current[k.from_user]?.name || '동료'}님이 고마워요를 보냈어요 (+2점)`, body: k.reason, initial: '♥', view: 'tasks' }))
      .subscribe()
    return () => { supabase.removeChannel(c) }
  }, [me?.id])
}

// 오늘 내가 당번이면 [당번 완료]. 아니면 아무것도 안 보인다
export function DutyDone({ t, me, onDone }) {
  const T = today()
  const mine = dutyOn(t, T) === me.id
  const [done, setDone] = useState(null) // null: 확인 중이거나 서버 설정 전
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!mine) return
    supabase.from('duty_done').select('user_id').eq('duty_id', t.id).eq('day', T).then(({ data, error }) => setDone(error ? null : data.length > 0))
  }, [mine, t.id, T])
  if (!mine || done === null) return null
  const run = async () => {
    const { error } = await supabase.from('duty_done').insert({ duty_id: t.id, day: T, user_id: me.id })
    if (error && error.code !== '23505') return setErr(error.message)
    setDone(true); onDone?.()
  }
  return (
    <p className="ptduty">
      <span>{t.emoji} 오늘 {t.name} 당번</span>
      {done ? <b>완료했어요</b> : <button type="button" className="btn small" onClick={run}>당번 완료 (+1점)</button>}
      {err && <small className="bad">{err}</small>}
    </p>
  )
}

export function PointsDialog({ me, profiles, duties, onClose }) {
  const [season, setSeason] = useState(null)
  const [month, setMonth] = useState(null) // 보고 있는 달 'YYYY-MM-01'
  const [rows, setRows] = useState(null)
  const [thanks, setThanks] = useState([]) // 이달의 고마워요
  const [left, setLeft] = useState(null) // 이번 주에 더 보낼 수 있는 고마워요
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(null) // 점수 내역을 펼친 사람
  const [to, setTo] = useState('')
  const [why, setWhy] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [how, setHow] = useState(false) // 포인트 받는 방법 펼치기

  const now = new Date()
  const cur = ds(new Date(now.getFullYear(), now.getMonth(), 1))
  useEffect(() => {
    supabase.from('app_settings').select('value').eq('key', 'points_season').maybeSingle().then(({ data, error }) => {
      if (error || !data) return setErr(error ? errText(error) : '서버 설정(SQL 023)이 아직이에요.')
      const s = JSON.parse(data.value)
      const d0 = pd(s.start)
      s.list = Array.from({ length: s.months }, (_, i) => ds(new Date(d0.getFullYear(), d0.getMonth() + i, 1)))
      setSeason(s)
      setMonth(s.list.includes(cur) ? cur : cur < s.start ? cur : s.list.at(-1)) // 시작 전에는 이번 달을 연습으로 보여 준다
    })
  }, [cur])

  const seq = useRef(0)
  const load = useCallback(async () => {
    if (!month) return
    const n = ++seq.current
    const d = pd(month), next = new Date(d.getFullYear(), d.getMonth() + 1, 1)
    const t = new Date(); t.setHours(0, 0, 0, 0)
    const monday = addDays(t, -((t.getDay() + 6) % 7))
    const [r, k, w] = await Promise.all([
      supabase.rpc('points_rank', { p_month: month }),
      supabase.from('kudos').select('*').gte('created_at', d.toISOString()).lt('created_at', next.toISOString()).order('created_at', { ascending: false }).limit(100),
      supabase.from('kudos').select('id', { count: 'exact', head: true }).eq('from_user', me.id).gte('created_at', monday.toISOString())
    ])
    if (n !== seq.current) return // 그 사이 다른 달을 골랐거나 더 새로 불러왔다
    if (r.error) return setErr(errText(r.error))
    setErr(''); setRows(r.data || []); setThanks(k.data || [])
    setLeft(w.error ? null : Math.max(0, KUDOS_WEEK - (w.count || 0)))
  }, [month, me.id])

  // 실시간: 점수가 되는 표가 바뀌면 다시 센다 (한꺼번에 여러 건이 와도 1.5초에 한 번). 놓친 것은 1분마다
  useEffect(() => {
    setRows(null)
    load()
    let tm = null
    const soon = () => { tm ??= setTimeout(() => { tm = null; load() }, 1500) }
    const c = supabase.channel('qm-points')
    for (const table of ['tasks', 'message_reactions', 'site_photos', 'kudos', 'duty_done']) c.on('postgres_changes', { event: '*', schema: 'public', table }, soon)
    c.subscribe()
    const i = setInterval(load, 60e3)
    return () => { clearTimeout(tm); clearInterval(i); supabase.removeChannel(c) }
  }, [load])

  const send = async () => {
    if (!to || !why.trim() || busy) return
    setBusy(true); setMsg('')
    const { error } = await supabase.from('kudos').insert({ from_user: me.id, to_user: to, reason: why.trim() })
    setBusy(false)
    if (error) return setMsg(errText(error))
    setMsg(`${profiles[to]?.name}님에게 고마워요를 보냈어요.`); setTo(''); setWhy(''); load()
  }

  const name = (u) => profiles[u]?.name || '알 수 없음'
  const practice = season && month < season.start
  const closed = !!rows?.[0]?.closed
  const mine = rows?.find((r) => r.user_id === me.id)
  const mates = Object.values(profiles).filter((p) => isPerson(p) && deptOf(p) && p.id !== me.id).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const prize = (r) => (!practice && r.total > 0 && season?.prizes[r.rank - 1]) || 0
  const parts = (r) => RULES.map(([k, n]) => `${n} ${r[k]}`).join(' · ')

  return (
    <Modal title="활용 포인트" ok="확인" onClose={onClose} onSubmit={onClose} hideCancel wide>
      <div className="weekly points">
        {err && <p className="wsub bad">{err}</p>}
        {season && <>
          <p className="ptprize">
            <b>매달 {season.prizes.map((p, i) => `${i + 1}등 ${won(p)}`).join(', ')}</b>
            <span>{mon(pd(season.start))}부터 {season.months}개월 동안 달마다 새로 시작해요.</span>
          </p>
          <button type="button" className="pthow" aria-expanded={how} onClick={() => setHow(!how)}><b>포인트 받는 방법</b><span>{how ? '접기' : '열어 보기'}</span></button>
          {how && <ul className="ptrules">{RULES.map(([k, n, pts, text, more]) => (
            <li key={k}><b>{n}</b><div><p>{text}</p><small>{more}</small></div><em>{pts}</em></li>
          ))}</ul>}
          <div className="chips ptmon">
            {cur < season.start && <button type="button" className={`chip ${month === cur ? 'on' : ''}`} onClick={() => setMonth(cur)}>{mon(pd(cur))} (연습)</button>}
            {season.list.map((m) => <button type="button" key={m} disabled={m > cur} className={`chip ${month === m ? 'on' : ''}`} onClick={() => setMonth(m)}>{mon(pd(m))}</button>)}
          </div>
          {practice && <p className="wsub">{mon(pd(month))}은 연습이라 상금이 없어요. {mon(pd(season.start))} 1일에 모두 0점부터 시작해요.</p>}
          {mine && <p className="ptme"><b>{mine.rank}등 · {mine.total}점</b><span>{parts(mine)}{mine.due_n ? ` · 기한 지킨 업무 ${mine.ontime_n}/${mine.due_n}건` : ''}</span></p>}

          <h4>{closed ? '최종 순위' : '실시간 순위'}</h4>
          {rows === null ? (!err && <p className="wsub">불러오는 중…</p>) : (
            <ol className="ptrank">{rows.map((r) => (
              <li key={r.user_id} className={r.user_id === me.id ? 'ptmine' : ''}>
                <button type="button" onClick={() => setOpen(open === r.user_id ? null : r.user_id)} aria-expanded={open === r.user_id}>
                  <em>{r.rank}</em><Avatar p={profiles[r.user_id]} small /><span className="nm">{name(r.user_id)}</span>
                  {prize(r) > 0 && <small>{won(prize(r))}</small>}<b>{r.total}점</b>
                </button>
                {open === r.user_id && <p>{parts(r)}</p>}
              </li>
            ))}</ol>
          )}

          {(duties || []).map((t) => <DutyDone key={t.id} t={t} me={me} onDone={load} />)}

          <h4>고마워요 보내기 {left !== null && <small>이번 주 {left}번 남음</small>}</h4>
          <div className="ptsend">
            <select className="f" value={to} onChange={(e) => setTo(e.target.value)} aria-label="받는 사람">
              <option value="">누구에게</option>
              {mates.map((p) => <option key={p.id} value={p.id}>{p.name} · {deptOf(p).name}</option>)}
            </select>
            <input className="f" value={why} maxLength={100} placeholder="무엇이 고마웠나요?" aria-label="고마운 이유" onChange={(e) => setWhy(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!e.nativeEvent.isComposing) send() } }} />
            <button type="button" className="btn" disabled={!to || !why.trim() || busy || left === 0} onClick={send}>보내기</button>
          </div>
          {msg && <p className="wsub" role="status">{msg}</p>}
          {thanks.length > 0 && <ul className="ptthanks">{thanks.map((k) => <li key={k.id}><b>{name(k.from_user)} → {name(k.to_user)}</b> {k.reason}</li>)}</ul>}
        </>}
      </div>
    </Modal>
  )
}
