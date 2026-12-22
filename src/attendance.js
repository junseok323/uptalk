// 출근 안 한 직원 계산. 서버 표를 따로 두지 않고 캘린더 일정(events)만으로 정한다.
// 1) 근무 등록: 제목이 "이름 월차"처럼 KINDS 이름으로 끝나는 종일 일정. 대상은 참석자
// 2) 예전처럼 손으로 적은 일정: 분류·제목에 연차·휴가·반차 등이 들어간 것
// 3) 야간 일정: 메모 마지막 줄 "🌙 야간 후 오후 출근"이 야간을 마친 날의 출근을 정한다
import { useEffect, useState } from 'react'
import { ds, pd, addDays } from './util.js'
import { deptOf, isPerson } from './config.js'

export const PM_START = 13 // 이 시각부터 오후 근무로 본다 (오전반차인 사람이 목록에서 빠지는 시각)

// am / pm = 그 시간대에 출근하지 않음
export const KINDS = [
  { name: '월차', am: true, pm: true },
  { name: '오전반차', am: true, pm: false },
  { name: '오후반차', am: false, pm: true },
  { name: '야간 후 오전출근', am: false, pm: false },
  { name: '야간 후 오후출근', am: true, pm: false },
  { name: '야간 후 휴무', am: true, pm: true }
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

// 손으로 적은 휴가 일정이 오전·오후 중 언제 쉬는 것인지
function freeLeave(e, text) {
  const label = /오전\s*반/.test(text) ? '오전반차' : /오후\s*반/.test(text) ? '오후반차' : text.match(/반차|병가|경조|월차|연차/)?.[0] || '휴가'
  if (label === '오전반차') return { label, am: true, pm: false }
  if (label === '오후반차') return { label, am: false, pm: true }
  if (e.time && lastDay(e) === e.date) {
    if (e.time >= '12:00') return { label, am: false, pm: true }
    if (e.end_time && e.end_time <= '14:00') return { label, am: true, pm: false }
  }
  return { label, am: true, pm: true }
}

// 일정 하나가 휴가·근무 등록이면 { label, am, pm }, 아니면 null
export function leaveOf(e, cats) {
  const k = kindOf(e.title)
  if (k) return { label: short(k.name), am: k.am, pm: k.pm }
  const text = `${cats?.find((c) => c.id === e.category_id)?.name || ''} ${e.title || ''}`
  return LEAVE.test(text) ? freeLeave(e, text) : null
}

// 그날의 근무 등록: Map(직원 id -> { am, pm, labels })
export function attendanceOn(events, cats, profiles, date) {
  const out = new Map(), night = new Map()
  const put = (map, u, x) => {
    const v = map.get(u) || { am: false, pm: false, labels: [] }
    map.set(u, { am: v.am || x.am, pm: v.pm || x.pm, labels: v.labels.includes(x.label) ? v.labels : [...v.labels, x.label] })
  }
  for (const e of events || []) {
    if (e.gcal) continue
    const next = nightNext(e.memo)
    if (next) {
      const [a, b] = nightDays(e)
      if (a <= date && date <= b) {
        const x = { label: short(`야간 후 ${next.replace(' ', '')}`), am: next !== '오전 출근', pm: next === '휴무' }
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

// 지금 출근 안 한 사람(now)과 오늘 오후부터 빠지는 사람(later)
export function absentAt(events, cats, profiles, when = new Date()) {
  const pm = when.getHours() >= PM_START
  const now = [], later = []
  for (const [id, v] of attendanceOn(events, cats, profiles, ds(when))) {
    const p = profiles?.[id]
    if (!isPerson(p) || !deptOf(p)) continue
    const x = { id, p, label: v.labels.join(', ') }
    if (pm ? v.pm : v.am) now.push(x)
    else if (!pm && v.pm) later.push(x)
  }
  const by = (a, b) => a.p.name.localeCompare(b.p.name, 'ko')
  return { now: now.sort(by), later: later.sort(by) }
}

// 시간이 지나면(오후 1시, 자정) 목록이 저절로 바뀌도록 30초마다 다시 계산한다
export function useAbsent(events, cats, profiles) {
  const [when, setWhen] = useState(() => new Date())
  useEffect(() => { const i = setInterval(() => setWhen(new Date()), 30000); return () => clearInterval(i) }, [])
  return absentAt(events, cats, profiles, when)
}
