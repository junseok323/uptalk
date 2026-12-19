// 당번 (아침 커피, 재활용 등). 표: duty_types (supabase/migrations/009_duty.sql)
// - 순번 명단(members)을 평일마다(cycle 'day') 또는 주마다(cycle 'week') 한 사람씩 돌린다. 주말·공휴일은 당번 없음
// - start_date 의 당번이 members[start_index]. "오늘 당번 바꾸기"는 시작점을 오늘로 옮긴다
// - 당번인 사람에게 정해진 시각(기본 9시·13시·17시)에 "치워 주세요" 알림
//   휴대폰: 앞으로 2주를 안드로이드 예약 알림으로 걸어 둔다 (앱이 꺼져 있어도 울림)
//   PC: 앱이 켜져 있는 동안 시간이 되면 알림 (꺼져 있던 사이 지난 건 10분 안이면 켤 때)
import { useCallback, useEffect, useRef, useState } from 'react'
import { LocalNotifications } from '@capacitor/local-notifications'
import { supabase } from './supabase.js'
import { isAndroid, notify, askNotifyPermission, CHAT_CHANNEL, NOTIFY_SOUND } from './platform.js'
import { HOLIDAYS } from './holidays.js'
import { SOLO, ds, pd, addDays } from './util.js'

export const DEFAULT_TIMES = ['09:00', '13:00', '17:00']

export const isWorkday = (s) => { const w = pd(s).getDay(); return w !== 0 && w !== 6 && !HOLIDAYS[s] }

const monday = (d) => addDays(d, -((d.getDay() + 6) % 7))

// 그 날짜의 당번 user id (없으면 null)
export function dutyOn(t, dateStr) {
  const list = t?.members || []
  if (!list.length || !isWorkday(dateStr)) return null
  const start = t.start_date || dateStr
  let n = 0
  if (t.cycle === 'week') {
    n = Math.round((monday(pd(dateStr)) - monday(pd(start))) / (7 * 86400e3))
  } else if (dateStr > start) {
    for (let d = pd(start); ds(d) < dateStr; d = addDays(d, 1)) if (isWorkday(ds(d))) n++
  } else if (dateStr < start) {
    for (let d = pd(dateStr); ds(d) < start; d = addDays(d, 1)) if (isWorkday(ds(d))) n--
  }
  const len = list.length
  return list[(((t.start_index || 0) + n) % len + len) % len]
}

// 당번 종류 목록 (실시간). 표가 아직 없으면(009 적용 전) null
export function useDuties(uid) {
  const [duties, setDuties] = useState(null)
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('duty_types').select('*').order('sort').order('created_at')
    setDuties(error ? null : data)
  }, [])
  useEffect(() => {
    if (!uid || SOLO) return
    load()
    const ch = supabase.channel('duty').on('postgres_changes', { event: '*', schema: 'public', table: 'duty_types' }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [uid, load])
  return [duties, load]
}

const at = (dateStr, t) => { const d = pd(dateStr); const [h, m] = t.split(':').map(Number); d.setHours(h, m || 0, 0, 0); return d }
const hourText = (t) => { const [h, m] = t.split(':').map(Number); const h12 = h > 12 ? h - 12 : h; return `${h < 12 ? '오전' : '오후'} ${h12}시${m ? ` ${m}분` : ''}` }
const text = (t, time) => ({ title: `${t.emoji || '🧹'} 오늘 ${t.name} 당번이에요`, body: `${hourText(time)}예요. 깨끗하게 치워 주세요!` })
const nid = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return 910000 + (Math.abs(h) % 89000) }

// 내 당번 알림: [{ t, when, time, date }]
function myAlarms(duties, uid, from, until) {
  const out = []
  for (let d = new Date(from); d <= until; d = addDays(d, 1)) {
    const day = ds(d)
    for (const t of duties || []) {
      if (dutyOn(t, day) !== uid) continue
      for (const time of t.times?.length ? t.times : DEFAULT_TIMES) {
        if (!/^\d{1,2}:\d{2}$/.test(time)) continue
        out.push({ t, time, date: day, when: at(day, time) })
      }
    }
  }
  return out
}

export function useDutyAlarms(duties, uid) {
  const live = useRef(duties)
  live.current = duties
  const sig = isAndroid && uid ? JSON.stringify((duties || []).map((t) => [t.id, t.name, t.emoji, t.members, t.times, t.cycle, t.start_date, t.start_index])) : ''
  // 휴대폰: 앞으로 2주 알림을 예약 (명단이 바뀔 때마다, 그리고 하루에 한 번 다시)
  const [day, setDay] = useState(ds(new Date()))
  useEffect(() => { const i = setInterval(() => setDay(ds(new Date())), 10 * 60e3); return () => clearInterval(i) }, [])
  useEffect(() => {
    if (!isAndroid || !uid || SOLO || !duties) return
    const tm = setTimeout(async () => {
      const now = Date.now()
      const want = myAlarms(live.current, uid, new Date(), new Date(now + 14 * 86400e3))
        .filter((a) => a.when > now)
        .map((a) => ({ id: nid(`${a.t.id}:${a.date}:${a.time}`), ...text(a.t, a.time), channelId: CHAT_CHANNEL, sound: NOTIFY_SOUND, schedule: { at: a.when, allowWhileIdle: true }, extra: { view: 'more' }, group: 'uptalk-duty' }))
      if (want.length && !(await askNotifyPermission())) return
      const old = JSON.parse(localStorage.getItem('qm-duty-ids') || '[]')
      if (old.length) await LocalNotifications.cancel({ notifications: old.map((id) => ({ id })) }).catch(() => {})
      if (want.length) await LocalNotifications.schedule({ notifications: want }).catch(() => {})
      localStorage.setItem('qm-duty-ids', JSON.stringify(want.map((x) => x.id)))
    }, 2000)
    return () => clearTimeout(tm)
  }, [sig, uid, day, !!duties]) // eslint-disable-line react-hooks/exhaustive-deps

  // PC: 1분마다 확인
  useEffect(() => {
    if (isAndroid || !uid || SOLO) return
    const tick = () => {
      const sent = new Set(JSON.parse(localStorage.getItem('qm-duty-sent') || '[]'))
      const now = Date.now()
      let changed = false
      for (const a of myAlarms(live.current, uid, new Date(), new Date())) {
        const key = `${a.t.id}:${a.date}:${a.time}`
        if (sent.has(key) || a.when > now || now - a.when > 10 * 60e3) continue
        sent.add(key); changed = true
        notify({ ...text(a.t, a.time), initial: a.t.emoji || '당' })
      }
      if (changed) localStorage.setItem('qm-duty-sent', JSON.stringify([...sent].slice(-200)))
    }
    tick()
    const i = setInterval(tick, 60e3)
    return () => clearInterval(i)
  }, [uid])
}
