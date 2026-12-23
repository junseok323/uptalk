// 출근 안 한 직원 계산. 서버 표를 따로 두지 않고 캘린더 일정(events)만으로 정한다.
// 1) 근무 등록: 제목이 "이름 월차"처럼 KINDS 이름으로 끝나는 종일 일정. 대상은 참석자
// 2) 예전처럼 손으로 적은 일정: 분류·제목에 연차·휴가·반차 등이 들어간 것
// 3) 야간 일정: 메모 마지막 줄 "🌙 야간 후 오후 출근"이 야간을 마친 날의 출근을 정한다
import { useEffect, useState } from 'react'
import { ds, pd, addDays } from './util.js'
import { deptOf, isPerson } from './config.js'

// off = 그날 출근하지 않는 시간 [부터, 까지] (시). time = 캘린더에 자동으로 넣는 시간
export const KINDS = [
  { name: '월차', off: [0, 24] },
  { name: '오전반차', off: [0, 14], time: ['09:00', '14:00'] },
  { name: '오후반차', off: [13, 24], time: ['13:00', '18:00'] },
  { name: '야간 후 오전출근', off: null },
  { name: '야간 후 오후출근', off: [0, 13] },
  { name: '야간 후 휴무', off: [0, 24] }
]
// 목록에 보이는 짧은 이름: 오전출근 / 오후출근 / 야간휴무
const short = (name) => name.replace('야간 후 휴무', '야간휴무').replace('야간 후 ', '')
export const LEAVE_COLOR = '#c0392b'
const LEAVE = /연차|휴가|반차|월차|병가|휴무|경조|오전반|오후반/

export const kindOf = (title) => KINDS.find((k) => new RegExp(`(^|\\s)${k.name}$`).test((title || '').trim()))
export const kindTitle = (kind, ids, profiles) => {
  const names = ids.map((u) => profiles?.[u]?.name).filter(Boolean)
  const who = names.length > 3 ? `${names[0]} 외 ${names.length - 1}명` : names.join(', ')
  return `${who} ${kind}`.trim().slice(-100)
}

// ── 야간 일정의 다음 출근 ──
export const NIGHT_NEXT = ['오전 출근', '오후 출근', '휴무']
const NIGHT_LINE = /\n?^🌙 야간 후 (오전 출근|오후 출근|휴무)$/m
export const nightNext = (memo) => (memo || '').match(NIGHT_LINE)?.[1] || ''
export const plainMemo = (memo) => (memo || '').replace(NIGHT_LINE, '').trim()
export const withNight = (memo, next) => [plainMemo(memo), next && `🌙 야간 후 ${next}`].filter(Boolean).join('\n')

const lastDay = (e) => (e.end_date && e.end_date > e.date ? e.end_date : e.date)
// 야간을 마치는 날의 첫날과 끝날. 새벽에 시작하면 그날, 저녁에 시작하면 다음 날 끝난다
export function nightDays(e) {
  const end = lastDay(e)
  if (e.time && e.time < '12:00') return [e.date, end]
  const next = (d) => ds(addDays(pd(d), 1))
  // 저녁에 시작해 종료일 새벽에 끝나는 일정은 종료일이 이미 마친 날이다
  return [next(e.date), end > e.date && e.time && e.end_time && e.end_time < '12:00' ? end : next(end)]
}

// 대상: 참석자 > 제목에 적힌 직원 이름 > 등록한 사람
export function whoOf(e, profiles) {
  if (e.attendees?.length) return e.attendees
  const named = Object.values(profiles || {}).filter((p) => p.name?.length > 1 && (e.title || '').includes(p.name)).map((p) => p.id)
  return named.length ? named : e.created_by ? [e.created_by] : []
}

// 일정에 적힌 시간 -> 쉬는 시간. 9시 이전·18시 이후는 근무 시간이 아니라서 하루의 처음·끝까지로 본다
const hour = (t) => +t.slice(0, 2) + +t.slice(3, 5) / 60
function timedOff(e) {
  if (!e.time) return null
  const a = hour(e.time), b = e.end_time ? hour(e.end_time) : 24
  return b > a ? [a <= 9 ? 0 : a, b >= 18 ? 24 : b] : null
}
const whole = (off) => off[0] === 0 && off[1] === 24

// 시간 없이(종일로) 등록된 반차에 자동 시간을 채운다
export function fillTime(e) {
  const k = kindOf(e.title)
  return k?.time && !e.time ? { ...e, time: k.time[0], end_time: k.time[1] } : e
}

// 일정 하나가 휴가·근무 등록이면 { label, off }, 아니면 null
export function leaveOf(e, cats) {
  const text = `${cats?.find((c) => c.id === e.category_id)?.name || ''} ${e.title || ''}`
  const k = kindOf(e.title) || (/오전\s*반/.test(text) ? KINDS[1] : /오후\s*반/.test(text) ? KINDS[2] : null)
  if (k) {
    // 반차는 적힌 시간대로. 예전에 기본 시간(9시~18시) 그대로 등록한 것은 반차 시간으로 본다
    const t = k.time && timedOff(e)
    return { label: short(k.name), off: t && !whole(t) ? t : k.off }
  }
  if (!LEAVE.test(text)) return null
  return { label: text.match(/반차|병가|경조|월차|연차/)?.[0] || '휴가', off: (lastDay(e) === e.date && timedOff(e)) || [0, 24] }
}

// 그날의 근무 등록: Map(직원 id -> { offs, labels })
export function attendanceOn(events, cats, profiles, date) {
  const out = new Map(), night = new Map()
  const put = (map, u, x) => {
    const v = map.get(u) || { offs: [], labels: [] }
    map.set(u, { offs: x.off ? [...v.offs, x.off] : v.offs, labels: v.labels.includes(x.label) ? v.labels : [...v.labels, x.label] })
  }
  for (const e of events || []) {
    if (e.gcal) continue
    const next = nightNext(e.memo)
    if (next) {
      const [a, b] = nightDays(e)
      if (a <= date && date <= b) {
        const k = KINDS.find((x) => x.name === `야간 후 ${next.replace(' ', '')}`)
        const x = { label: short(k.name), off: k.off }
        for (const u of whoOf(e, profiles)) put(night, u, x)
      }
    }
    if (!(e.date <= date && date <= lastDay(e))) continue
    const x = leaveOf(e, cats)
    if (x) for (const u of whoOf(e, profiles)) put(out, u, x)
  }
  // 본인이 따로 등록한 것이 있으면 야간 일정에 정해 둔 출근보다 먼저다
  for (const [u, v] of night) if (!out.has(u)) out.set(u, v)
  return out
}

// 지금 출근 안 한 사람(now)과 오늘 이따가 빠지는 사람(later, from = 몇 시부터)
export function absentAt(events, cats, profiles, when = new Date()) {
  const t = when.getHours() + when.getMinutes() / 60
  const now = [], later = []
  for (const [id, v] of attendanceOn(events, cats, profiles, ds(when))) {
    const p = profiles?.[id]
    if (!isPerson(p) || !deptOf(p)) continue
    const x = { id, p, label: v.labels.join(', ') }
    const next = v.offs.filter(([a]) => a > t).sort((a, b) => a[0] - b[0])[0]
    if (v.offs.some(([a, b]) => a <= t && t < b)) now.push(x)
    else if (next) later.push({ ...x, from: next[0] })
  }
  const by = (a, b) => a.p.name.localeCompare(b.p.name, 'ko')
  return { now: now.sort(by), later: later.sort(by) }
}

// 시간이 지나면(반차 시작·끝, 자정) 목록이 저절로 바뀌도록 30초마다 다시 계산한다
export function useAbsent(events, cats, profiles) {
  const [when, setWhen] = useState(() => new Date())
  useEffect(() => { const i = setInterval(() => setWhen(new Date()), 30000); return () => clearInterval(i) }, [])
  return absentAt(events, cats, profiles, when)
}
