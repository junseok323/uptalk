// 메시지 전달하기: 글·사진·파일·일정을 큐엠톡의 다른 방이나 카톡으로 보낸다 (PC·휴대폰 공용)
import { isPhoto } from './filetype.js'
import { openModal } from './keypad.js'
import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { parsePoll } from './Chat.jsx'
import { REQUEST_ROOM } from './TopBar.jsx'
import { ChatIcon } from './Icons.jsx'
import { canKakao, toKakao } from './kakao.js'
import { desktop } from './util.js'

// 투표는 표가 방마다 따로라 전달하지 않는다
export const canForward = (m) => !m._pending && !m._failed && !parsePoll(m.body) && !!(m.body || m.file_url || m.event_id)
const COLS = ['body', 'file_url', 'file_name', 'file_size', 'file_type', 'event_id']
const what = (ms) => {
  const m = ms[0]
  if (ms.length > 1) return `사진 ${ms.length}장`
  if (m.body?.startsWith('📍 위치 공유')) return '위치 공유'
  return m.body || (isPhoto(m.file_type, m.file_name) ? '사진' : m.file_type?.startsWith('video/') ? '동영상' : m.file_type?.startsWith('audio/') ? '음성 메시지' : m.file_name ? `파일: ${m.file_name}` : '일정')
}
const KIND = { dm: '1:1', open: '전체', project: '채팅방' }

export default function ForwardDialog({ me, items, rooms, roomName, lastAt, onSent, onNote, onClose }) {
  const ref = useRef(null)
  const [q, setQ] = useState('')
  const [pick, setPick] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { openModal(ref.current) }, [])
  // 공지방은 뺀다 (잘못 눌러 모두에게 공지로 나가지 않게). 최근에 대화한 방부터. 열려 있는 동안 순서가 바뀌지 않게 한 번만 정한다
  const [list] = useState(() => rooms.filter((r) => r.type !== 'notice' && r.name !== REQUEST_ROOM).map((r) => [r, lastAt(r)]).sort((a, b) => b[1] - a[1]).map(([r]) => r))
  const k = q.trim().toLowerCase()
  const send = async () => {
    if (busy || !pick.length) return
    setBusy(true); setErr('')
    const bad = [], sent = []
    for (const rid of pick) {
      // 한 방에 보낼 것은 한 번에 넣어서 사진 일부만 가는 일이 없게 한다
      const rows = items.map((m) => ({ room_id: rid, user_id: me.id, ...Object.fromEntries(COLS.map((c) => [c, m[c] ?? null])) }))
      let res
      try { res = await supabase.from('messages').insert(rows).select() } catch (e) { res = { error: e } }
      if (res.error) bad.push(rid); else sent.push(...res.data)
    }
    const ok = pick.filter((x) => !bad.includes(x))
    const name = (id) => roomName(rooms.find((r) => r.id === id))
    if (sent.length) onSent(sent, ok.length > 1 ? `${ok.length}개 방에 전달했어요.` : `${name(ok[0])}에 전달했어요.`)
    if (!bad.length) return ref.current?.close()
    // 못 보낸 방만 골라진 채로 남긴다 (다시 눌러도 이미 보낸 방에 두 번 가지 않게)
    setPick(bad); setBusy(false)
    setErr(`${bad.map(name).join(', ')}에는 보내지 못했어요. 다시 눌러 주세요.`)
  }
  const [kk, setKk] = useState(null) // 카톡으로 보내기: 'busy' | { ok, note }
  const kakao = async () => {
    if (busy || kk === 'busy') return
    setKk('busy')
    const r = await toKakao(items)
    if (!ref.current?.open) return // 기다리는 사이에 창을 닫았다
    // PC 는 붙여넣는 법을 읽을 수 있게 창을 그대로 둔다. 휴대폰은 카톡이 열렸으니 창을 닫는다
    if (desktop || !r.ok) return setKk(r.note ? r : null)
    if (r.note) onNote?.(r.note)
    ref.current.close()
  }
  const shown = list.filter((r) => !k || roomName(r).toLowerCase().includes(k))
  return (
    <dialog ref={ref} className="fwd" aria-label="전달하기" onClose={onClose}>
      <div className="fw-h" tabIndex={-1} autoFocus>
        <h3>전달하기</h3>
        <p className="muted small" data-notr>{what(items)}</p>
        <input id="fwd-q" className="f" value={q} onChange={(e) => setQ(e.target.value)} placeholder="방 이름 찾기" />
      </div>
      {canKakao(items) && (
        <div className="fw-k">
          <button type="button" disabled={busy || kk === 'busy'} onClick={kakao}>
            <ChatIcon /><span>카톡으로 보내기<small>{kk === 'busy' ? '준비 중…' : desktop ? '복사하고 카톡을 열어요. 대화방에서 Ctrl+V를 누르면 돼요' : '카톡에서 보낼 사람이나 방을 골라요'}</small></span>
          </button>
          {kk?.note && <p role="status" className={kk.ok ? '' : 'bad'}>{kk.note}</p>}
        </div>
      )}
      <div className="fw-l">
        {shown.map((r) => (
          <label key={r.id} className="fw-r">
            <input type="checkbox" checked={pick.includes(r.id)} disabled={busy} onChange={() => setPick((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id]))} />
            <span>{roomName(r)}</span><small>{KIND[r.type] || ''}</small>
          </label>
        ))}
        {!shown.length && <p className="empty">그런 이름의 방이 없어요.</p>}
      </div>
      {err && <p className="note fw-e" role="alert">{err}</p>}
      <div className="acts fw-a">
        <button type="button" className="btn ghost" onClick={() => ref.current?.close()}>취소</button>
        <button type="button" className="btn" disabled={busy || !pick.length} onClick={send}>{busy ? '보내는 중…' : pick.length ? `전달 (${pick.length})` : '전달'}</button>
      </div>
    </dialog>
  )
}
