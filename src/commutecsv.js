// 출퇴근 기록을 CSV 표로. 한 사람 하루 한 줄. 서버를 쓰지 않는 계산만 둔다 (commute.js 가 불러 쓴다)
import { ds, hm } from './util.js'
import { deptOf } from './config.js'

export const CSV_HEAD = ['날짜', '이름', '부서', '출근 시각', '출근 장소', '퇴근 시각', '퇴근 장소']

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

// 출근이나 퇴근을 누른 기록만, 날짜·이름 순으로. 밤샘이면 퇴근 시각 앞에 '다음 날'을 붙인다
export function csvRows(rows, profiles) {
  const name = (r) => profiles[r.user_id]?.name || ''
  return [...rows].sort((a, b) => a.work_date.localeCompare(b.work_date) || name(a).localeCompare(name(b), 'ko') || a.id - b.id)
    .map((r) => [r.work_date, name(r), deptOf(profiles[r.user_id])?.name || '',
      r.in_at ? hm(r.in_at) : '', r.in_place || '',
      r.out_at ? (ds(new Date(r.out_at)) > r.work_date ? '다음 날 ' : '') + hm(r.out_at) : '', r.out_place || ''])
}

// 엑셀에서 한글이 깨지지 않게 BOM 을 붙이고, 이름·장소가 엑셀 수식으로 실행되지 않게 한다
const cell = (v) => {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const toCsv = (rows) => '\ufeff' + [CSV_HEAD, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

// 엑셀: 달마다 시트 하나 ('2026년 12월'), 칸은 CSV 와 같다. 기록이 있는 달만 만든다
export async function toXlsx(rows, profiles) {
  const m = await import('xlsx/dist/xlsx.mini.min.js')
  const X = m.utils ? m : m.default
  const wb = X.utils.book_new()
  for (const mon of [...new Set(rows.map((r) => r.work_date.slice(0, 7)))].sort()) {
    const ws = X.utils.aoa_to_sheet([CSV_HEAD, ...csvRows(rows.filter((r) => r.work_date.startsWith(mon)), profiles)])
    ws['!cols'] = [12, 10, 12, 10, 20, 14, 20].map((wch) => ({ wch }))
    X.utils.book_append_sheet(wb, ws, `${+mon.slice(0, 4)}년 ${+mon.slice(5)}월`)
  }
  return X.write(wb, { type: 'array', bookType: 'xlsx' })
}
