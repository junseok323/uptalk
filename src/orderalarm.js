// 발주 납품일 알림: 담당자(없으면 올린 사람)에게 납품 하루 전 오전 9시, 당일 오전 8시에 알린다.
// 휴대폰(안드로이드)은 앞으로 2주 알림을 미리 예약하고, PC·아이폰은 앱이 켜져 있는 동안 1분마다 확인한다.
import { useEffect, useRef, useState } from 'react'
import { LocalNotifications } from '@capacitor/local-notifications'
import { isAndroid, notify, canNotify, CHAT_CHANNEL, NOTIFY_SOUND } from './platform.js'
import { useNotifyOff } from './useNotifyOff.js'
import { SOLO, ds, pd, addDays } from './util.js'
import { vendorOf } from './biz.js'

const nid = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return 820000 + (Math.abs(h) % 89000) }

// 내 몫의 알림 목록 [{ key, when, title, body }]
export function orderAlarms(orders, uid) {
  const out = []
  for (const o of orders || []) {
    if (!o.due || o.done_at) continue
    if ((o.assignee || o.created_by) !== uid) continue
    const d = pd(o.due)
    const v = vendorOf(o.vendor_id)
    const what = `${o.site}${v ? ' · ' + v : ''} · ${o.content}`.slice(0, 120)
    const eve = addDays(d, -1); eve.setHours(9, 0, 0, 0)
    const day = new Date(d); day.setHours(8, 0, 0, 0)
    out.push({ key: `${o.id}:${o.due}:eve`, when: eve.getTime(), title: '내일 납품 예정이에요', body: what })
    out.push({ key: `${o.id}:${o.due}:day`, when: day.getTime(), title: '오늘 납품일이에요', body: what })
  }
  return out
}

export function useOrderAlarms(orders, uid) {
  const live = useRef(orders)
  live.current = orders
  const off = useNotifyOff()
  const sig = uid ? JSON.stringify((orders || []).filter((o) => o.due && !o.done_at).map((o) => [o.id, o.due, o.assignee, o.created_by, o.site, o.content])) : ''
  const [day, setDay] = useState(ds(new Date()))
  useEffect(() => { const i = setInterval(() => setDay(ds(new Date())), 10 * 60e3); return () => clearInterval(i) }, [])

  // 안드로이드: 예약 알림 (앱이 꺼져 있어도 울린다)
  useEffect(() => {
    if (!isAndroid || !uid || SOLO) return
    const tm = setTimeout(async () => {
      const now = Date.now()
      const want = orderAlarms(live.current, uid)
        .filter((a) => a.when > now && a.when < now + 14 * 86400e3)
        .map((a) => ({ id: nid(a.key), title: a.title, body: a.body, channelId: CHAT_CHANNEL, sound: NOTIFY_SOUND, schedule: { at: new Date(a.when), allowWhileIdle: true }, extra: { view: 'more' }, group: 'uptalk-order' }))
      if (want.length && !(await canNotify())) return
      const old = JSON.parse(localStorage.getItem('qm-order-ids') || '[]')
      if (old.length) await LocalNotifications.cancel({ notifications: old.map((id) => ({ id })) }).catch(() => {})
      if (want.length) await LocalNotifications.schedule({ notifications: want }).catch(() => {})
      localStorage.setItem('qm-order-ids', JSON.stringify(want.map((x) => x.id)))
    }, 2500)
    return () => clearTimeout(tm)
  }, [sig, uid, day, off]) // eslint-disable-line react-hooks/exhaustive-deps

  // PC·아이폰: 켜져 있는 동안 1분마다 (알림 시각이 지난 뒤 처음 켰을 때도 그날 안이면 알린다)
  useEffect(() => {
    if (isAndroid || !uid || SOLO) return
    const tick = () => {
      const sent = new Set(JSON.parse(localStorage.getItem('qm-order-sent') || '[]'))
      const now = Date.now()
      let changed = false
      for (const a of orderAlarms(live.current, uid)) {
        if (sent.has(a.key) || a.when > now || now - a.when > 12 * 3600e3) continue
        sent.add(a.key); changed = true
        notify({ title: a.title, body: a.body, initial: '발' })
      }
      if (changed) localStorage.setItem('qm-order-sent', JSON.stringify([...sent].slice(-300)))
    }
    const t0 = setTimeout(tick, 4000)
    const i = setInterval(tick, 60e3)
    return () => { clearTimeout(t0); clearInterval(i) }
  }, [uid])
}
