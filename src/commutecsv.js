// 출퇴근 기록을 CSV 표로. 한 사람 하루 한 줄. 서버를 쓰지 않는 계산만 둔다 (commute.js 가 불러 쓴다)
import { WD, addDays, ds, hm, pd } from './util.js'
import { deptOf, isPerson } from './config.js'
import { isWorkday } from './holidays.js'
import { attendanceOn } from './attendance.js'

export const CSV_HEAD = ['날짜', '요일', '이름', '부서', '출근 시각', '출근 장소', '퇴근 시각', '퇴근 장소', '출근~퇴근 시간', '비고']

// 출근부터 퇴근까지 (쉬는 시간을 빼지 않은 시간) '9:05'
export function spanOf(r) {
  if (!r?.in_at || !r.out_at) return ''
  const m = Math.floor(new Date(r.out_at) / 60000) - Math.floor(new Date(r.in_at) / 60000)
  return m < 0 ? '' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}
// 20시간 안에 출근했으면 아직 근무 중 (서버가 퇴근을 붙여 주는 시간과 같다)
export function noteOf(r, now = new Date()) {
  if (!r) return ''
  if (!r.in_at) return '출근 누락'
  if (!r.out_at) return now - new Date(r.in_at) < 20 * 3600e3 ? '근무 중' : '퇴근 누락'
  return ds(new Date(r.out_at)) > r.work_date ? '다음 날 퇴근' : ''
}

// rows: commutes, from~to: 'YYYY-MM-DD', since: 회사에서 처음 기록한 날 (그 전은 '기록 없음'을 붙이지 않는다)
export function csvRows({ rows, profiles, events, cats, from, to, since, now = new Date() }) {
  const T = ds(now), out = []
  const by = Object.fromEntries(rows.map((r) => [`${r.work_date} ${r.user_id}`, r]))
  const people = Object.values(profiles).filter((p) => deptOf(p) && isPerson(p) || rows.some((r) => r.user_id === p.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  for (let d = from; d <= to && d <= T; d = ds(addDays(pd(d), 1))) {
    const leave = attendanceOn(events, cats, profiles, d), work = isWorkday(d)
    for (const p of people) {
      const r = by[`${d} ${p.id}`]
      const joined = !p.created_at || ds(new Date(p.created_at)) <= d
      if (!r && (!work || !joined || !since || d < since || d === T)) continue
      const off = leave.get(p.id)?.labels || []
      const note = [...off, r ? noteOf(r, now) : off.length ? '' : '기록 없음', r && !work ? '휴일' : ''].filter(Boolean).join(', ')
      out.push([d, WD[pd(d).getDay()], p.name, deptOf(p)?.name || '', r?.in_at ? hm(r.in_at) : '', r?.in_place || '',
        r?.out_at ? hm(r.out_at) : '', r?.out_place || '', spanOf(r), note])
    }
  }
  return out
}

// 엑셀에서 한글이 깨지지 않게 BOM 을 붙이고, 이름·장소가 엑셀 수식으로 실행되지 않게 한다
const cell = (v) => {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const toCsv = (rows) => '\ufeff' + [CSV_HEAD, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
