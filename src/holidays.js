// 대한민국 공휴일 (PC·휴대폰 공용). 출처: 인사혁신처 공고 기준 정리(kholidayz.com, 2026-12 확인).
// 해가 바뀌면 다음 해를 추가한다. 서버의 holidays 표(024)에도 같이 넣을 것.
import { ds, pd, addDays } from './util.js'

export const HOLIDAYS = {
  '2026-01-01': '신정', '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
  '2026-03-01': '삼일절', '2026-03-02': '대체공휴일', '2026-05-01': '노동절', '2026-05-05': '어린이날',
  '2026-05-24': '부처님오신날', '2026-05-25': '대체공휴일', '2026-06-03': '지방선거일', '2026-06-06': '현충일',
  '2026-07-17': '제헌절', '2026-08-15': '광복절', '2026-08-17': '대체공휴일', '2026-09-24': '추석 연휴',
  '2026-09-25': '추석', '2026-09-26': '추석 연휴', '2026-10-03': '개천절', '2026-10-05': '대체공휴일',
  '2026-10-09': '한글날', '2026-12-25': '성탄절',
  '2027-01-01': '신정', '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴',
  '2027-02-09': '대체공휴일', '2027-03-01': '삼일절', '2027-05-01': '노동절', '2027-05-03': '대체공휴일',
  '2027-05-05': '어린이날', '2027-05-13': '부처님오신날', '2027-06-06': '현충일', '2027-07-17': '제헌절',
  '2027-07-19': '대체공휴일', '2027-08-15': '광복절', '2027-08-16': '대체공휴일', '2027-09-14': '추석 연휴',
  '2027-09-15': '추석', '2027-09-16': '추석 연휴', '2027-10-03': '개천절', '2027-10-04': '대체공휴일',
  '2027-10-09': '한글날', '2027-10-11': '대체공휴일', '2027-12-25': '성탄절', '2027-12-27': '대체공휴일'
}
export const holidayOf = (dateStr) => HOLIDAYS[dateStr] || null
// 날짜 색: 일요일·공휴일 빨강, 토요일 파랑
export const SUN_RED = '#e5534b'
export const SAT_BLUE = '#4a8fe7'
export function dayKind(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const wd = new Date(y, m - 1, d).getDay()
  if (HOLIDAYS[dateStr] || wd === 0) return 'red'
  if (wd === 6) return 'blue'
  return ''
}

// 근무일 계산: 우리 회사는 토·일·공휴일에 모두 쉰다. 업무 기간은 쉬는 날을 빼고 센다 (서버 024 와 같은 규칙)
export const isWorkday = (dateStr) => { const w = pd(dateStr).getDay(); return w !== 0 && w !== 6 && !HOLIDAYS[dateStr] }
// from(Date)에서 근무일로 n일 뒤 날짜 'YYYY-MM-DD'. 금요일 + 1 = 월요일
export function plusWorkdays(n, from = new Date()) {
  let d = from
  while (n > 0) { d = addDays(d, 1); if (isWorkday(ds(d))) n-- }
  return ds(d)
}
// a 부터 b 까지(ms) 쉬는 날을 뺀 시간. limit 를 넘으면 거기서 그만 센다
export function workMs(a, b, limit = Infinity) {
  let sum = 0, t = +a
  while (t < b && sum <= limit) {
    const day = new Date(t), next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime()
    if (isWorkday(ds(day))) sum += Math.min(next, +b) - t
    t = next
  }
  return sum
}
