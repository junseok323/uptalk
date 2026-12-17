// 예약 메시지. 서버 없이 보내는 사람 기기(localStorage 'qm-sched')에 두고, 그 시각에 앱이 켜져 있으면 보낸다. 폰과 같은 형식
// 항목: { id, room_id, user_id, body, at: ISO 시각 } (폰 mobile/extras.jsx 와 같은 형식)
import { useEffect, useState } from 'react'

const KEY = 'qm-sched'
export const readSched = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const write = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)) } catch {} window.dispatchEvent(new Event('qm-sched')) }
export const addSched = (user_id, room_id, body, at) => write([...readSched(), { id: Date.now() + Math.random().toString(36).slice(2, 6), room_id, user_id, body, at: new Date(at).toISOString() }])
export const cancelSched = (id) => write(readSched().filter((x) => x.id !== id))
export function useSched(roomId) {
  const [l, setL] = useState(readSched)
  useEffect(() => {
    const on = () => setL(readSched())
    window.addEventListener('qm-sched', on); window.addEventListener('storage', on)
    return () => { window.removeEventListener('qm-sched', on); window.removeEventListener('storage', on) }
  }, [])
  return roomId ? l.filter((x) => x.room_id === roomId) : l
}
// 시간이 된 예약을 보낸다. send(item) 이 성공하면 목록에서 뺀다. 메인 창에서만 돌린다
let busy = false
export async function flushSched(meId, send) {
  if (busy) return
  busy = true
  try {
    for (const it of readSched().filter((x) => (!x.user_id || x.user_id === meId) && new Date(x.at) <= new Date())) {
      if (!readSched().some((x) => x.id === it.id)) continue
      cancelSched(it.id) // 먼저 빼서 두 번 보내지 않게
      const ok = await send(it)
      if (!ok) write([...readSched(), it]) // 실패하면 다시 넣어 다음에 보낸다
    }
  } finally { busy = false }
}
