// 휴대폰 채팅 추가 기능: 투표, 읽은 사람, 예약 메시지, 방 고정·알림 끄기
// 형식은 PC 와 같다: 투표 body '📊 투표: 질문\n- 항목…', 표는 반응 1️⃣~8️⃣ (한 사람 한 표)
//   예약 localStorage 'qm-sched', 방 고정 'qm-room-pin', 알림 끄기 'qm-room-mute'
import { autoType } from '../keypad.js'
import { useEffect, useState } from 'react'
import { supabase } from '../supabase.js'
import Avatar from '../Avatar.jsx'
import { hm, fmt, ds } from '../util.js'

export const NUMS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣']
export const POLL_HEAD = '📊 투표: '
export function parsePoll(body) {
  if (!body?.startsWith(POLL_HEAD)) return null
  const [first, ...rest] = body.split('\n')
  const opts = rest.map((x) => x.replace(/^\s*-\s*/, '').trim()).filter(Boolean).slice(0, 8)
  return opts.length >= 2 ? { q: first.slice(POLL_HEAD.length).trim(), opts } : null
}
export const pollBody = (q, opts) => `${POLL_HEAD}${q.trim()}\n${opts.map((o) => `- ${o.trim()}`).join('\n')}`

export function PollCard({ m, poll, me, reactions, profiles, onReact }) {
  const rx = reactions[m.id] || []
  const votes = poll.opts.map((_, i) => rx.filter((r) => r.emoji === NUMS[i]).map((r) => r.user_id))
  const total = new Set(votes.flat()).size
  const mine = votes.findIndex((v) => v.includes(me.id))
  const vote = async (i) => {
    if (mine === i) return onReact(m.id, NUMS[i]) // 다시 누르면 취소
    if (mine >= 0) await onReact(m.id, NUMS[mine]) // 한 사람 한 표: 이전 표 지우기
    onReact(m.id, NUMS[i])
  }
  return (
    <div className="mpoll">
      <b>📊 {poll.q}</b>
      {poll.opts.map((o, i) => {
        const n = votes[i].length
        return (
          <button key={i} type="button" className={mine === i ? 'on' : ''} onClick={() => vote(i)}>
            <span className="bar" style={{ width: total ? `${(n / total) * 100}%` : 0 }} />
            <span className="ot">{o}</span><span className="on">{n > 0 ? n : ''}</span>
            {n > 0 && <small>{votes[i].map((u) => profiles[u]?.name).filter(Boolean).join(', ')}</small>}
          </button>
        )
      })}
      <small className="tot">{total}명 참여 · 눌러서 투표, 다시 누르면 취소</small>
    </div>
  )
}

export function PollSheet({ onClose, onSend }) {
  const [q, setQ] = useState('')
  const [opts, setOpts] = useState(['', ''])
  const ok = q.trim() && opts.filter((o) => o.trim()).length >= 2
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet req" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (ok) { onSend(pollBody(q, opts.filter((o) => o.trim()))); onClose() } }}>
        <b>투표 만들기</b>
        <input autoFocus={autoType} placeholder="질문 (예: 회식 날짜)" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} />
        {opts.map((o, i) => (
          <input key={i} placeholder={`항목 ${i + 1}`} value={o} maxLength={60} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
        {opts.length < 8 && <button type="button" className="lnk" onClick={() => setOpts([...opts, ''])}>+ 항목 추가</button>}
        <div className="acts"><button type="button" className="btn ghost" onClick={onClose}>취소</button><button className="btn" disabled={!ok}>올리기</button></div>
      </form>
    </div>
  )
}

export function ReadersSheet({ m, roomMembers, profiles, onClose }) {
  const others = roomMembers.filter((x) => x.user_id !== m.user_id)
  const read = others.filter((x) => new Date(x.last_read_at) >= new Date(m.created_at))
  const unread = others.filter((x) => !read.includes(x))
  const row = (x) => <div key={x.user_id} className="rd"><Avatar p={profiles[x.user_id]} small /><span>{profiles[x.user_id]?.name ?? '알 수 없음'}</span></div>
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet readers" onClick={(e) => e.stopPropagation()}>
        <h3>읽음 {read.length} · 안 읽음 {unread.length}</h3>
        {read.length > 0 && <><h4>읽은 사람</h4>{read.map(row)}</>}
        {unread.length > 0 && <><h4>안 읽은 사람</h4>{unread.map(row)}</>}
        <button onClick={onClose}>닫기</button>
      </div>
    </div>
  )
}

// ── 예약 메시지 (이 기기에 저장, 그 시각에 앱이 켜져 있으면 보낸다) ──
const SKEY = 'qm-sched'
export const loadSched = () => { try { return JSON.parse(localStorage.getItem(SKEY) || '[]') } catch { return [] } }
const saveSched = (l) => { localStorage.setItem(SKEY, JSON.stringify(l)); window.dispatchEvent(new Event('qm-sched')) }
export const addSched = (x) => saveSched([...loadSched(), { id: Date.now() + Math.random().toString(36).slice(2, 6), ...x }])
export const delSched = (id) => saveSched(loadSched().filter((x) => x.id !== id))
export function useSchedList(roomId) {
  const [l, setL] = useState(loadSched)
  useEffect(() => { const f = () => setL(loadSched()); window.addEventListener('qm-sched', f); window.addEventListener('storage', f); return () => { window.removeEventListener('qm-sched', f); window.removeEventListener('storage', f) } }, [])
  return l.filter((x) => x.room_id === roomId)
}
// 앱 전체에서 한 번: 시각이 된 예약 메시지를 보낸다
export function useScheduler(me) {
  useEffect(() => {
    let busy = false
    const tick = async () => {
      if (busy) return
      busy = true
      for (const x of loadSched().filter((x) => x.user_id === me.id && new Date(x.at) <= new Date())) {
        delSched(x.id) // 먼저 지워서 두 번 보내지 않게
        await supabase.from('messages').insert({ room_id: x.room_id, user_id: me.id, body: x.body })
      }
      busy = false
    }
    tick()
    const i = setInterval(tick, 15000)
    const v = () => document.visibilityState === 'visible' && tick()
    document.addEventListener('visibilitychange', v)
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', v) }
  }, [me.id])
}
export function SchedSheet({ text, onClose, onSave }) {
  const soon = new Date(Date.now() + 60 * 60e3)
  const [body, setBody] = useState(text || '')
  const [d, setD] = useState(ds(soon))
  const [t, setT] = useState(`${String(soon.getHours()).padStart(2, '0')}:00`)
  const at = new Date(`${d}T${t}`)
  const ok = body.trim() && at > new Date()
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet req" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (ok) { onSave(body.trim(), at.toISOString()); onClose() } }}>
        <b>예약 메시지</b>
        <textarea autoFocus={autoType} rows={3} placeholder="보낼 메시지" value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="row2"><input type="date" value={d} onChange={(e) => setD(e.target.value)} /><input type="time" value={t} onChange={(e) => setT(e.target.value)} /></div>
        <small className="muted">{at > new Date() ? `${fmt(d)} ${t} 에 보내요.` : '지금보다 뒤 시각을 골라 주세요.'} 그 시각에 이 폰에서 큐엠톡이 켜져 있어야 해요(꺼져 있으면 켜는 즉시 보내요).</small>
        <div className="acts"><button type="button" className="btn ghost" onClick={onClose}>취소</button><button className="btn" disabled={!ok}>예약</button></div>
      </form>
    </div>
  )
}
export const schedLabel = (x) => `${fmt(ds(new Date(x.at)))} ${hm(x.at)}`

// ── 방 고정·알림 끄기 (이 기기 설정) ──
const getSet = (k) => { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')) } catch { return new Set() } }
export function useRoomPrefs() {
  // 방 정보 패널(PC 공용)에서도 바꿀 수 있어서, 그릴 때마다 저장값을 다시 읽는다
  const [, tick] = useState(0)
  const pin = getSet('qm-room-pin'), mute = getSet('qm-room-mute')
  const flip = (k, set) => (id) => { const n = new Set(set); n.has(id) ? n.delete(id) : n.add(id); localStorage.setItem(k, JSON.stringify([...n])); tick((x) => x + 1); window.dispatchEvent(new Event('qm-room-prefs')) }
  return { pin, mute, togglePin: flip('qm-room-pin', pin), toggleMute: flip('qm-room-mute', mute) }
}
