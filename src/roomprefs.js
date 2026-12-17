// 방 고정·알림 끄기. 기기마다 따로 저장 (localStorage 'qm-room-pin' / 'qm-room-mute', 방 id 배열). 폰과 같은 형식
import { useEffect, useState } from 'react'

const KEYS = { pin: 'qm-room-pin', mute: 'qm-room-mute' }
const read = (k) => { try { const v = JSON.parse(localStorage.getItem(KEYS[k]) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
export const isMuted = (rid) => read('mute').includes(rid)
export const isPinned = (rid) => read('pin').includes(rid)
export function toggleRoomPref(k, rid) {
  const l = read(k)
  const next = l.includes(rid) ? l.filter((x) => x !== rid) : [...l, rid]
  try { localStorage.setItem(KEYS[k], JSON.stringify(next)) } catch {}
  window.dispatchEvent(new Event('qm-room-prefs'))
}
// 화면에서 쓰는 훅: { pins: Set, mutes: Set }. 다른 창(따로 띄운 방)에서 바꿔도 따라온다
export function useRoomPrefs() {
  const get = () => ({ pins: new Set(read('pin')), mutes: new Set(read('mute')) })
  const [p, setP] = useState(get)
  useEffect(() => {
    const on = () => setP(get())
    window.addEventListener('qm-room-prefs', on); window.addEventListener('storage', on)
    return () => { window.removeEventListener('qm-room-prefs', on); window.removeEventListener('storage', on) }
  }, [])
  return p
}
