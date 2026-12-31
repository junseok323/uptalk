import { autoType, openModal } from './keypad.js'
import { TaskFiles } from './Attach.jsx'
import { keepChannel, oldChannels } from './staffch.js'
// 마감 알림(긴급 업무)과 부르기(○○님이 사장실로 부릅니다)
import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { desktop, SOLO } from './util.js'
import { notify } from './platform.js'
import { deptOf } from './config.js'
import { parseTask, alertStep, leftText, dueLabel } from './taskmeta.js'
import { Modal } from './Dialogs.jsx'

// 짧은 "띵동" 소리 (파일 없이 Web Audio 로)
export function chime(times = 2) {
  if (SOLO) return
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)()
    for (let i = 0; i < times; i++) {
      const t = ac.currentTime + i * 0.32
      const o = ac.createOscillator(), g = ac.createGain()
      o.type = 'sine'; o.frequency.setValueAtTime(i % 2 ? 660 : 880, t)
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28)
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.3)
    }
    setTimeout(() => ac.close(), times * 400 + 200)
  } catch {}
}

const SENT_KEY = 'qm-task-alerts'
const loadSent = () => { try { return new Set(JSON.parse(localStorage.getItem(SENT_KEY) || '[]')) } catch { return new Set() } }

// 30초마다 내 업무 마감을 확인해서, 단계가 바뀔 때 한 번씩 알린다
export function useTaskAlarms(me, tasks, profiles) {
  const [alarms, setAlarms] = useState([]) // [{id, task, text, level}]
  const live = useRef({ tasks, profiles })
  live.current = { tasks, profiles }
  useEffect(() => {
    if (SOLO) return
    const tick = () => {
      const { tasks, profiles } = live.current
      const sent = loadSent()
      const ids = new Set(tasks.map((t) => t.id))
      const fresh = []
      const teamSeen = new Set()
      for (const t of tasks) {
        if (t.done || parseTask(t).status === 'rejected') continue
        const mine = t.assignee === me.id
        const gave = t.created_by === me.id && !mine
        if (!mine && !gave) continue
        if (gave && (parseTask(t).failed || parseTask(t).failMarked)) continue // 실패로 넘어간 업무는 지시한 사람에게 더 알리지 않는다 ([실패] 칸에서 본다)
        const grp = gave && parseTask(t).status === 'wait' ? parseTask(t).group : ''
        if (grp) { if (teamSeen.has(grp)) continue; teamSeen.add(grp) } // 아무도 안 맡은 팀 업무는 묶음에서 한 번만 알린다
        if (gave && parseTask(t).status === 'wait' && Date.now() - new Date(t.created_at) > 30 * 60000 && !sent.has(`${t.id}:na`)) {
          sent.add(`${t.id}:na`)
          notify({ title: grp ? `${parseTask(t).team} 팀에서 아직 아무도 업무를 맡지 않았어요` : `${profiles[t.assignee]?.name ?? ''}님이 아직 ${parseTask(t).approval ? '결재하지' : '업무를 수락하지'} 않았어요`, body: parseTask(t).title, initial: '!', view: 'tasks', key: `ask:${t.id}` })
        }
        const step = alertStep(t)
        if (!step) continue
        if (gave && !(step.key === 'due' || step.key === 'o2' || step.key.startsWith('d'))) continue // 지시한 사람에게는 마감 때, 조금 뒤 한 번, 그 뒤 하루 한 번
        const key = `${t.id}:${step.key}`
        if (sent.has(key)) continue
        sent.add(key)
        fresh.push({ t, step, gave })
      }
      // 오래된 기록 정리
      const keep = [...sent].filter((k) => ids.has(k.split(':')[0]))
      try { localStorage.setItem(SENT_KEY, JSON.stringify(keep.slice(-400))) } catch {}
      if (!fresh.length) return
      const add = []
      for (const { t, step, gave } of fresh.slice(0, 3)) {
        const { title, urgent } = parseTask(t)
        const over = step.over
        const head = gave
          ? `${parseTask(t).group && parseTask(t).status === 'wait' ? parseTask(t).team + ' 팀' : (profiles[t.assignee]?.name ?? '') + '님'} ${parseTask(t).approval ? '결재' : '업무'} ${leftText(step).replace('마감이 ', '마감 ')}`
          : `${urgent ? '긴급 ' : ''}${parseTask(t).approval ? '결재 · ' : urgent ? '업무 · ' : ''}${leftText(step)}`
        const d = deptOf(profiles[t.created_by])
        notify({ title: head, body: title, initial: urgent || over ? '!' : '⏱', color: urgent || over ? '#d93025' : d?.color, ink: '#fff', view: 'tasks', key: `task:${t.id}` })
        if (step.key !== 'b1440') add.push({ id: `${t.id}:${step.key}`, task: t, head, title, level: urgent || over ? 'hot' : 'warm' })
      }
      if (add.length) {
        chime(add.some((a) => a.level === 'hot') ? 3 : 1)
        setAlarms((a) => [...add, ...a.filter((x) => !add.some((y) => y.task.id === x.task.id))].slice(0, 3))
      }
    }
    const first = setTimeout(tick, 4000)
    const i = setInterval(tick, 30000)
    return () => { clearTimeout(first); clearInterval(i) }
  }, [me.id])
  // 끝낸 업무의 알림은 치운다
  useEffect(() => { setAlarms((a) => a.filter((x) => tasks.some((t) => t.id === x.task.id && !t.done))) }, [tasks])
  return [alarms, (id) => setAlarms((a) => a.filter((x) => x.id !== id))]
}

export function AlarmBar({ me, alarms, onDismiss, onDone }) {
  if (!alarms.length) return null
  return (
    <div className="alarms" role="alert">
      {alarms.map((a) => (
        <div key={a.id} className={`alarm ${a.level}`}>
          <span className="dot" aria-hidden />
          <b>{a.head}</b><span className="at">{a.title}</span>
          {a.task.assignee === me.id && <button className="ab" onClick={() => { onDone(a.task); onDismiss(a.id) }}>{parseTask(a.task).approval ? '승인' : '완료로 표시'}</button>}
          <button className="ab ghost" onClick={() => onDismiss(a.id)}>닫기</button>
        </div>
      ))}
    </div>
  )
}

// ── 부르기 ──────────────────────────────────────────
// Supabase Realtime broadcast 로 주고받는다 (DB 저장 없음). 큐엠톡이 켜져 있으면(트레이 포함) 받는다.
// 받침에 따라 '로' / '으로' (ㄹ 받침은 '로')
export const ro = (w) => { const c = (w || '').trim().slice(-1).charCodeAt(0) - 0xac00; if (c < 0 || c > 11171) return '(으)로'; const j = c % 28; return j === 0 || j === 8 ? '로' : '으로' }
const PLACES = ['사장실', '회의실', '내 자리', '현장 사무실']
const ANSWERS = ['지금 갈게요', '확인했어요', '잠시 후 갈게요']

export function useCalls(me, profiles) {
  const [incoming, setIncoming] = useState([]) // 나를 부른 것들
  const [outgoing, setOutgoing] = useState(null) // 내가 부른 것 {id, to, place, status}
  const [nudges, setNudges] = useState([]) // "메시지 확인해 주세요" 다시 알림
  const ch = useRef(null)
  const live = useRef({ profiles })
  live.current = { profiles }
  useEffect(() => {
    let staff = null, old = null, dead = false
    // 예전 앱이 보낸 것도 받는다. 새 앱은 같은 것을 staff-calls 로도 보내므로(old 표시) 그쪽에 들어가 있으면 건너뛴다
    const on = (event, fn) => [event, ({ payload: p }) => { if (!(p.old && staff?.now())) fn(p) }]
    const hs = [on('call', (p) => {
      if (!(Array.isArray(p.to) ? p.to.includes(me.id) : p.to === me.id) || SOLO) return
      setIncoming((x) => [p, ...x.filter((y) => y.from !== p.from)])
      chime(4)
    }), on('answer', (p) => {
      if (p.to !== me.id) return
      setOutgoing((o) => (o && o.id === p.id ? (Array.isArray(o.to) ? { ...o, answers: { ...o.answers, [p.from]: p.status } } : { ...o, status: p.status }) : o))
      const who = live.current.profiles[p.from]?.name ?? ''
      notify({ title: `${who}님: ${p.status}`, body: '부르기에 답했어요', initial: (who || 'Q')[0] })
      chime(1)
    }), on('nudge', (p) => {
      if (!p.to?.includes(me.id) || SOLO) return
      const who = live.current.profiles[p.from]?.name ?? '동료'
      notify({ title: `${who}님이 메시지를 확인해 달래요`, body: `${p.room_name}: ${p.preview}`, roomId: p.room_id, initial: '!', color: '#d93025', ink: '#fff' })
      setNudges((x) => [{ ...p, who }, ...x.filter((y) => y.room_id !== p.room_id)].slice(0, 3))
      chime(2)
    })]
    const conf = { broadcast: { self: false, ack: true } }
    const setup = (c) => { for (const [event, f] of hs) c.on('broadcast', { event }, f) }
    staff = keepChannel('staff-calls', true, conf, setup)
    oldChannels().then((yes) => { if (yes && !dead) old = keepChannel('qm-calls', false, conf, setup) })
    // 예전 앱에는 내용(한마디, 방 이름, 메시지 미리보기) 없이 신호만 보낸다
    ch.current = async (event, payload) => {
      const plain = { ...payload, old: 1, ...(event === 'call' ? { memo: '', group: '' } : event === 'nudge' ? { room_name: '큐엠톡', preview: '큐엠톡을 열어 확인해 주세요' } : {}) }
      const [a, b] = await Promise.all([staff, old].map((x, i) => x?.now()?.send({ type: 'broadcast', event, payload: i ? plain : payload }).catch(() => 'error')))
      return a === 'ok' || b === 'ok' ? 'ok' : 'error'
    }
    return () => { dead = true; ch.current = null; staff.stop(); old?.stop() }
  }, [me.id])

  // 답하기 전까지 창이 안 보이면 20초마다 다시 알림 (최대 6번)
  useEffect(() => {
    if (!incoming.length) return
    let n = 0
    const ping = () => {
      const p = incoming[0], who = live.current.profiles[p.from]?.name ?? ''
      notify({ title: `${who}님이 ${p.place}${ro(p.place)} 부릅니다`, body: p.memo || '큐엠톡을 열어 답해 주세요', initial: '!', color: '#d93025', ink: '#fff' })
    }
    ping()
    const i = setInterval(() => { if (++n >= 6) return clearInterval(i); if (document.hidden || !document.hasFocus()) { ping(); chime(2) } }, 20000)
    return () => clearInterval(i)
  }, [incoming])

  // to: 한 사람 id 또는 여러 사람 id 배열 (팀방 전원 부르기), group: 방 이름
  const call = async (to, place, memo, group) => {
    const p = { id: crypto.randomUUID(), from: me.id, to, place, memo, group, at: new Date().toISOString() }
    setOutgoing({ ...p, status: '', answers: {} })
    const r = await ch.current?.('call', p)
    if (r !== 'ok') setOutgoing({ ...p, status: '보내지 못했어요. 잠시 후 다시 해 주세요.' })
    setTimeout(() => setOutgoing((o) => (o && o.id === p.id && !o.status ? { ...o, status: '아직 답이 없어요' } : o)), 60000)
  }
  const answer = (p, status) => {
    ch.current?.('answer', { id: p.id, from: me.id, to: p.from, status })
    setIncoming((x) => x.filter((y) => y.id !== p.id))
  }
  const nudge = (to, room_id, room_name, preview) =>
    ch.current?.('nudge', { id: crypto.randomUUID(), from: me.id, to, room_id, room_name, preview: (preview || '').slice(0, 80) })
  const dropNudge = (rid) => setNudges((x) => x.filter((y) => y.room_id !== rid))
  return { incoming, outgoing, call, answer, clearOutgoing: () => setOutgoing(null), nudge, nudges, dropNudge }
}

export function CallDialog({ to, group, profiles, onClose, onCall }) {
  const [place, setPlace] = useState(PLACES[0])
  const [custom, setCustom] = useState('')
  const [memo, setMemo] = useState('')
  const where = custom.trim() || place
  const many = Array.isArray(to)
  const who = many ? `${group ?? ''} ${to.length}명` : `${profiles[to]?.name ?? ''}님`
  return (
    <Modal title={many ? `${group ?? ''} 전원 부르기` : `${who} 부르기`} ok="부르기" onClose={onClose} onSubmit={() => onCall(to, where, memo.trim(), group)}>
      {many && <p className="muted small" style={{ margin: 0 }}>{to.map((id) => profiles[id]?.name).filter(Boolean).join(', ')}</p>}
      <div>
        <span className="lbl">어디로</span>
        <div className="chips">
          {PLACES.map((p) => <button type="button" key={p} className={`chip ${!custom.trim() && place === p ? 'on' : ''}`} onClick={() => { setPlace(p); setCustom('') }}>{p}</button>)}
        </div>
      </div>
      <label>직접 쓰기 (선택)<input id="call-place" className="f" maxLength={30} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="예: 2층 회의실" /></label>
      <label>한마디 (선택)<input id="call-memo" className="f" maxLength={60} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 보고서 들고 와 주세요" /></label>
      <p className="muted small" style={{ margin: 0 }}>{many ? `${to.length}명 모두의` : `${profiles[to]?.name}님`} 화면에 "{where}{ro(where)} 부릅니다" 알림이 깜빡이며 떠요.</p>
    </Modal>
  )
}

export function CallOverlay({ calls, profiles, onAnswer }) {
  if (!calls.length) return null
  const p = calls[0], who = profiles[p.from]
  return (
    <div className="callwrap" role="alertdialog" aria-label="부르기">
      <div className="callcard">
        <div className="callhead">부르기</div>
        <p className="callmsg"><b>{who?.name ?? '동료'}</b>님이 <b className="place">{p.place}</b>{ro(p.place)} 부릅니다</p>
        {p.group && <p className="muted small" style={{ margin: 0 }}>{p.group} 전원을 함께 불렀어요</p>}
        {p.memo && <p className="callmemo">“{p.memo}”</p>}
        <p className="muted small" style={{ margin: 0 }}>{deptOf(who) ? `${deptOf(who).name} · ` : ''}{new Date(p.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</p>
        <div className="callbtns">
          {ANSWERS.map((a, i) => <button key={a} className={i ? 'btn ghost' : 'btn'} autoFocus={!i} onClick={() => onAnswer(p, a)}>{a}</button>)}
        </div>
      </div>
    </div>
  )
}

export function CallStatus({ out, profiles, onClose }) {
  if (!out) return null
  return (
    <div className={`callstatus ${out.status ? 'done' : ''}`} role="status">
      {Array.isArray(out.to)
        ? <span>{out.group ?? ''} {out.to.length}명을 {out.place}{ro(out.place)} 불렀어요{Object.keys(out.answers || {}).length > 0 && <b> · {Object.entries(out.answers).map(([id, a]) => `${profiles[id]?.name ?? ''} ${a}`).join(', ')}</b>}{out.status && out.status !== '아직 답이 없어요' && <b> {out.status}</b>}</span>
        : <><span>{profiles[out.to]?.name}님을 {out.place}{ro(out.place)} {out.status ? '불렀어요' : '부르는 중…'}</span>
          {out.status && <b>{out.status}</b>}</>}
      <button onClick={onClose} aria-label="닫기">×</button>
    </div>
  )
}

export function NudgeBar({ nudges, onOpen, onClose }) {
  if (!nudges.length) return null
  return (
    <div className="alarms" role="alert">
      {nudges.map((n) => (
        <div key={n.id} className="alarm hot">
          <span className="dot" aria-hidden />
          <b>{n.who}님이 메시지를 확인해 달래요</b><span className="at">{n.room_name} · {n.preview}</span>
          <button className="ab" onClick={() => onOpen(n.room_id)}>보기</button>
          <button className="ab ghost" onClick={() => onClose(n.room_id)}>닫기</button>
        </div>
      ))}
    </div>
  )
}

// 지시받고 아직 수락하지 않은 업무: 수락할 때까지 맨 위에 남는다
export function AcceptBar({ tasks, profiles, onAccept }) {
  if (!tasks.length) return null
  return (
    <div className="alarms" role="alert">
      {tasks.slice(0, 3).map((t) => {
        const pt = parseTask(t)
        return (
          <div key={t.id} className={`alarm ${pt.urgent ? 'hot' : ''}`}>
            <span className="dot" aria-hidden />
            <b>{profiles[t.created_by]?.name ?? '동료'}님이 {pt.urgent ? '긴급 ' : ''}{pt.approval ? '결재를 요청' : '업무를 지시'}했어요</b>
            <span className="at">{pt.title} · {dueLabel(t)}</span>
            {pt.approval ? <button className="ab" onClick={() => window.dispatchEvent(new CustomEvent('qm-ask', { detail: t.id }))}>결재하기</button>
              : <button className="ab" onClick={() => onAccept(t)}>수락</button>}
          </div>
        )
      })}
    </div>
  )
}

// 지시받고 아직 수락하지 않은 업무: 앱을 열거나 창으로 돌아올 때마다 가운데에 뜬다.
// 닫기 버튼이 없고 [수락] 또는 [거절]을 눌러야 사라진다 (채팅 등 다른 기능은 막지 않도록 창으로 돌아올 때만 다시 띄운다)
// 결재 요청은 서류를 볼 시간이 필요하니 [나중에]로 닫을 수 있다. 위쪽 줄의 [결재하기](qm-ask)로 다시 연다
export function TaskAsk({ tasks: all, profiles, onAccept, onReject }) {
  const [later, setLater] = useState([])
  const [first, setFirst] = useState(null)
  const tasks = all.filter((t) => !later.includes(t.id)).sort((a, b) => (b.id === first) - (a.id === first))
  useEffect(() => {
    const f = (e) => { setLater((x) => x.filter((id) => id !== e.detail)); setFirst(e.detail); setOpen(true) }
    window.addEventListener('qm-ask', f)
    return () => window.removeEventListener('qm-ask', f)
  }, [])
  const [open, setOpen] = useState(true)
  const [rej, setRej] = useState(null) // 거절 사유 입력 중
  const ref = useRef(null)
  const seen = useRef(new Set(tasks.map((t) => t.id)))
  // 창으로 돌아오면 다시 띄운다
  useEffect(() => {
    const show = () => { if (document.visibilityState === 'visible') setOpen(true) }
    window.addEventListener('focus', show)
    document.addEventListener('visibilitychange', show)
    return () => { window.removeEventListener('focus', show); document.removeEventListener('visibilitychange', show) }
  }, [])
  // 새 업무가 오면 바로 띄운다
  useEffect(() => {
    if (tasks.some((t) => !seen.current.has(t.id))) setOpen(true)
    seen.current = new Set(tasks.map((t) => t.id))
  }, [tasks])
  const t = tasks[0]
  const show = open && !!t
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (show && !d.open) { openModal(d); d.querySelector('.tk-acts .btn:not(.ghost)')?.focus() }
    if (!show && d.open) d.close()
  }, [show])
  useEffect(() => { setRej(null) }, [t?.id])
  if (!t) return null
  const pt = parseTask(t)
  const who = profiles[t.created_by]?.name ?? '동료'
  const done = () => { if (tasks.length <= 1) setOpen(false) }
  return (
    <dialog ref={ref} className="taskask" onCancel={(e) => e.preventDefault()}>
      <div className={`tk-head ${pt.urgent ? 'hot' : ''}`}>
        <span className="tk-ico" aria-hidden>{pt.urgent ? '!' : pt.approval ? '✍️' : '📋'}</span>
        <div><b>{pt.approval ? `${pt.urgent ? '긴급 ' : ''}결재 요청이 도착했어요` : pt.team ? `${pt.urgent ? '긴급 ' : ''}${pt.team} 팀 업무가 도착했어요` : pt.urgent ? '긴급 업무가 도착했어요' : '업무가 도착했어요'}</b><small>{who}님이 {pt.approval ? '결재요청' : '지시'} · {new Date(t.created_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}{tasks.length > 1 ? ` · 1 / ${tasks.length}건` : ''}</small></div>
      </div>
      <div className="tk-body">
        <p className="tk-title">{pt.title}</p>
        {pt.memo && <p className="tk-memo">{pt.memo}</p>}
        {pt.approval && t.files?.length > 0 && <p className="tk-memo">파일을 누르면 바로 열어 볼 수 있어요.</p>}
        <TaskFiles files={t.files} />
        <p className="tk-due">마감 {dueLabel(t)}</p>
        {pt.team && <p className="tk-memo">팀원 모두에게 간 업무예요. 먼저 수락한 한 명이 맡아서 끝내요. 아무도 맡지 않고 기한이 하루 지나면 팀원 모두 실패예요.</p>}
      </div>
      {rej === null ? (
        <div className="tk-acts">
          {pt.approval && <button type="button" className="btn ghost" style={{ marginRight: 'auto' }} onClick={() => { setLater((x) => [...x, t.id]); setFirst(null) }}>나중에</button>}
          <button type="button" className="btn ghost" onClick={() => setRej('')}>{pt.approval ? '반려' : '거절'}</button>
          <button type="button" className="btn" autoFocus onClick={() => { onAccept(t); done() }}>{pt.approval ? '승인' : pt.team ? '내가 맡기' : '수락'}</button>
        </div>
      ) : (
        <form className="tk-rej" onSubmit={(e) => { e.preventDefault(); if (pt.approval && !rej.trim()) return; onReject(t, rej.trim()); setRej(null); done() }}>
          <label>{pt.approval ? '반려하는 이유 (요청한 사람에게 보여요)' : '거절하는 이유 (지시한 사람에게 보여요)'}
            <textarea className="f" rows={2} autoFocus={autoType} required={pt.approval} maxLength={200} value={rej} onChange={(e) => setRej(e.target.value)} placeholder={pt.approval ? '예: 견적 금액을 다시 확인해 주세요' : '예: 오늘은 현장 일정이 있어서 어려워요'} />
          </label>
          <div className="tk-acts">
            <button type="button" className="btn ghost" onClick={() => setRej(null)}>돌아가기</button>
            <button className="btn danger">{pt.approval ? '반려 보내기' : '거절 보내기'}</button>
          </div>
        </form>
      )}
    </dialog>
  )
}

// 실패 인정: 내 업무가 실패 처리되면 담당자가 직접 [실패 인정]을 누를 때까지 닫히지 않는 경고창
export function FailAck({ tasks, profiles, points, onAck }) {
  const ref = useRef(null)
  const t = tasks[0]
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (t && !d.open) openModal(d)
    if (!t && d.open) d.close()
  }, [t])
  if (!t) return null
  const pt = parseTask(t)
  const who = profiles[t.created_by]?.name ?? '지시자'
  return (
    <dialog ref={ref} className="taskask failack" onCancel={(e) => e.preventDefault()}>
      <div className="tk-head hot">
        <span className="tk-ico" aria-hidden>✕</span>
        <div><b>업무 실패</b><small>{who}님이 지시한 업무{tasks.length > 1 ? ` · 1 / ${tasks.length}건` : ''}</small></div>
      </div>
      <div className="tk-body">
        <p className="fa-warn">당신은 업무를 실패했으며,<br />이는 실패 포인트에 추가됩니다.</p>
        <p className="tk-title">{pt.title}</p>
        <p className="tk-due">마감 {pt.dueAt ? pt.dueAt.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'}{pt.failedAt ? ` · 실패 ${pt.failedAt.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}</p>
        <p className="fa-rule">아무리 당신이 업무를 했더라도<br />보고하지 않은 업무는 실패입니다.</p>
        <p className="fa-pts">현재 실패 포인트 <b>{points}점</b></p>
      </div>
      <div className="tk-acts">
        <button type="button" className="btn danger" onClick={() => onAck(t)}>실패 인정</button>
      </div>
    </dialog>
  )
}

// 가입 승인을 기다리는 사람 (관리자만): 아래 비밀번호 찾기 요청과 같은 방식
export function SignupBar({ list, onOpen }) {
  const [hid, setHid] = useState([])
  const show = list.filter((r) => !hid.includes(r.id))
  if (!show.length) return null
  return (
    <div className="alarms" role="alert">
      <div className="alarm warm">
        <span className="dot" aria-hidden />
        <b>{show[0].name}님{show.length > 1 ? ` 외 ${show.length - 1}명` : ''} 가입 승인 요청</b><span className="at" />
        <button className="ab" onClick={onOpen}>확인하기</button>
        <button className="ab ghost" onClick={() => setHid((h) => [...h, ...show.map((r) => r.id)])}>나중에</button>
      </div>
    </div>
  )
}

// 비밀번호 찾기 요청 (관리자만): 처리할 때까지 맨 위에 남는다. [나중에]를 누르면 새 요청이 올 때까지 숨긴다
export function PwReqBar({ requests, profiles, onOpen }) {
  const [hid, setHid] = useState([])
  const list = requests.filter((r) => !hid.includes(r.id))
  if (!list.length) return null
  const who = profiles[list[0].user_id]?.name ?? '직원'
  return (
    <div className="alarms" role="alert">
      <div className="alarm warm">
        <span className="dot" aria-hidden />
        <b>{who}님{list.length > 1 ? ` 외 ${list.length - 1}명` : ''} 비밀번호 찾기 요청</b><span className="at" />
        <button className="ab" onClick={onOpen}>확인하기</button>
        <button className="ab ghost" onClick={() => setHid((h) => [...h, ...list.map((r) => r.id)])}>나중에</button>
      </div>
    </div>
  )
}
