import { useState } from 'react'
import { supabase } from './supabase.js'
import { deptOf } from './config.js'
import { SparkIcon } from './Icons.jsx'

// AI 일정 등록: 한 줄로 말하면 (Supabase 함수 ai-schedule → Claude) 일정 칸을 채워서 확인 창을 연다.
// PC·폰 공통. 폰에서는 키보드의 마이크 버튼으로 말해도 된다.
// onDraft(draft): EventDialog 에 draft 로 넘길 값 { title, date, end_date, time, end_time, category_id, location, memo, attendees, room_id, aiNote }
export async function aiDraft(text, { cats, profiles, rooms, roomName }) {
  const people = Object.values(profiles || {}).filter((p) => deptOf(p)).map((p) => `${p.name}/${deptOf(p).name}`)
  const shareable = (rooms || []).filter((r) => r.type !== 'dm')
  const { data, error } = await supabase.functions.invoke('ai-schedule', {
    body: { text, categories: (cats || []).map((c) => c.name), people, rooms: shareable.map(roomName) }
  })
  if (error) {
    let msg = ''
    try { msg = (await error.context?.json())?.error } catch { /* 본문 없음 */ }
    throw new Error(msg || (error.name === 'FunctionsFetchError' ? '인터넷 연결을 확인해 주세요' : 'AI 일정 기능이 아직 준비 중이에요'))
  }
  const e = data?.event
  if (!e?.ok || !e.title || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) throw new Error(e?.question || '일정으로 이해하지 못했어요. 날짜와 할 일을 같이 적어 주세요.')
  const byName = (n) => Object.values(profiles || {}).find((p) => p.name === n)?.id
  const tm = (t) => (/^\d{2}:\d{2}$/.test(t || '') ? t : null)
  return {
    title: e.title,
    date: e.date,
    end_date: /^\d{4}-\d{2}-\d{2}$/.test(e.end_date || '') && e.end_date > e.date ? e.end_date : null,
    time: e.all_day ? null : tm(e.time),
    end_time: e.all_day ? null : tm(e.end_time),
    category_id: cats?.find((c) => c.name === e.category)?.id || null,
    location: e.location || '',
    memo: e.memo || '',
    attendees: [...new Set((e.attendees || []).map(byName).filter(Boolean))],
    room_id: shareable.find((r) => roomName(r) === e.share_room)?.id || '',
    aiNote: e.question || ''
  }
}

export default function AiScheduleBar({ cats, profiles, rooms, roomName, onDraft, compact }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = async (x) => {
    x?.preventDefault()
    const t = text.trim()
    if (!t || busy) return
    setBusy(true); setErr('')
    try {
      onDraft(await aiDraft(t, { cats, profiles, rooms, roomName }))
      setText('')
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <form className={`aibar ${compact ? 'compact' : ''}`} onSubmit={go}>
      <SparkIcon />
      <input value={text} onChange={(e) => { setText(e.target.value); setErr('') }} disabled={busy} enterKeyHint="send"
        placeholder={busy ? 'AI가 일정을 만드는 중...' : '말로 일정 등록: 내일 오후 3시 계측1팀 현장 회의'} aria-label="AI로 일정 등록" />
      <button className="btn" disabled={busy || !text.trim()}>{busy ? '...' : 'AI 등록'}</button>
      {err && <p className="aierr" role="alert">{err}</p>}
    </form>
  )
}
