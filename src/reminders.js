// 일정 알림: 모든 일정은 하루 전과 3시간 전에 관련자(참석자 + 만든 사람)에게 알린다.
// 종일 일정은 전날 오전 9시와 당일 오전 7시.
// - 휴대폰: 안드로이드 예약 알림(AlarmManager)으로 미리 걸어 둔다 → 앱이 꺼져 있어도 울린다
// - PC: 앱이 켜져 있는 동안 시간이 되면 알림 (꺼져 있던 사이 지난 건 10분 안이면 켤 때 알림)
import { useEffect, useRef } from 'react'
import { LocalNotifications } from '@capacitor/local-notifications'
import { isAndroid, notify, canNotify, CHAT_CHANNEL, NOTIFY_SOUND } from './platform.js'
import { useNotifyOff } from './useNotifyOff.js'
import { SOLO } from './util.js'
import { kindOf } from './attendance.js'

const at = (d, t) => { const [y, m, dd] = d.split('-').map(Number); const [h, mi] = (t || '00:00').split(':').map(Number); return new Date(y, m - 1, dd, h, mi) }

export function reminders(e) {
  if (!e?.date || kindOf(e.title)) return [] // 월차·반차 등록은 알리지 않는다
  if (e.time) {
    const s = at(e.date, e.time)
    return [
      { kind: 'd1', when: new Date(s - 24 * 3600e3), head: `내일 ${e.time}` },
      { kind: 'h3', when: new Date(s - 3 * 3600e3), head: `3시간 뒤 ${e.time}` }
    ]
  }
  const s = at(e.date)
  return [
    { kind: 'd1', when: new Date(s - 15 * 3600e3), head: '내일 (종일)' }, // 전날 오전 9시
    { kind: 'h3', when: new Date(+s + 7 * 3600e3), head: '오늘 (종일)' } // 당일 오전 7시
  ]
}

const involved = (e, uid) => e.created_by === uid || (e.attendees || []).includes(uid)
const text = (e, r) => ({ title: `📅 ${r.head} 일정`, body: [e.title, e.location].filter(Boolean).join(' · ') })
const nid = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return 600000 + (Math.abs(h) % 300000) }

export function useEventReminders(events, uid) {
  const live = useRef(events)
  live.current = events
  const off = useNotifyOff()
  // 휴대폰: 앞으로 2주 알림을 예약 (일정이 바뀔 때마다 다시)
  const sig = isAndroid && uid ? JSON.stringify(events.filter((e) => involved(e, uid)).map((e) => [e.id, e.date, e.time, e.title, e.location])) : ''
  useEffect(() => {
    if (!isAndroid || !uid || SOLO) return
    const t = setTimeout(async () => {
      if (!(await canNotify())) return
      const now = Date.now(), until = now + 14 * 86400e3
      const want = []
      for (const e of live.current) {
        if (!involved(e, uid)) continue
        for (const r of reminders(e)) {
          if (r.when <= now || r.when > until) continue
          const { title, body } = text(e, r)
          want.push({ id: nid(`${e.id}:${r.kind}`), title, body, channelId: CHAT_CHANNEL, sound: NOTIFY_SOUND, schedule: { at: r.when, allowWhileIdle: true }, extra: { view: 'cal' }, group: 'uptalk-cal' })
        }
      }
      const old = JSON.parse(localStorage.getItem('qm-rem-ids') || '[]')
      if (old.length) await LocalNotifications.cancel({ notifications: old.map((id) => ({ id })) }).catch(() => {})
      if (want.length) await LocalNotifications.schedule({ notifications: want }).catch(() => {})
      localStorage.setItem('qm-rem-ids', JSON.stringify(want.map((x) => x.id)))
    }, 1500)
    return () => clearTimeout(t)
  }, [sig, uid, off])

  // PC: 1분마다 확인
  useEffect(() => {
    if (isAndroid || !uid || SOLO) return
    const tick = () => {
      const sent = new Set(JSON.parse(localStorage.getItem('qm-rem-sent') || '[]'))
      const now = Date.now()
      let changed = false
      for (const e of live.current) {
        if (!involved(e, uid)) continue
        for (const r of reminders(e)) {
          const key = `${e.id}:${r.kind}:${+r.when}`
          if (sent.has(key) || r.when > now || now - r.when > 10 * 60e3) continue
          sent.add(key); changed = true
          const { title, body } = text(e, r)
          notify({ title, body, view: 'cal', initial: '일' })
        }
      }
      if (changed) localStorage.setItem('qm-rem-sent', JSON.stringify([...sent].slice(-300)))
    }
    tick()
    const i = setInterval(tick, 60e3)
    return () => clearInterval(i)
  }, [uid])
}
