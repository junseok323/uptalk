// 메시지 글에서 날짜·시간 찾기: "내일 2시 독산 미팅", "12/20 오후 3시 반", "금요일 14:30"
import { ds, addDays } from '../util.js'
const WDK = ['일', '월', '화', '수', '목', '금', '토']
const pad = (n) => String(n).padStart(2, '0')
export function parseWhen(text, now = new Date()) {
  const t = text || ''
  let date = null, time = null
  if (/모레/.test(t)) date = addDays(now, 2)
  else if (/내일/.test(t)) date = addDays(now, 1)
  else if (/오늘/.test(t)) date = now
  let m = t.match(/(\d{1,2})\s*[/.월]\s*(\d{1,2})\s*일?/)
  if (m) { const d = new Date(now.getFullYear(), +m[1] - 1, +m[2]); if (d < addDays(now, -30)) d.setFullYear(d.getFullYear() + 1); date = d }
  else if ((m = t.match(/(?:^|[^\d])(\d{1,2})일/))) { const d = new Date(now.getFullYear(), now.getMonth(), +m[1]); if (d < addDays(now, -1)) d.setMonth(d.getMonth() + 1); date = d }
  if (!date && (m = t.match(/(다음\s*주\s*)?([월화수목금토일])요일/))) {
    const idx = WDK.indexOf(m[2])
    if (m[1]) { const nextMon = addDays(now, 7 - ((now.getDay() + 6) % 7)); date = addDays(nextMon, (idx + 6) % 7) }
    else date = addDays(now, (idx - now.getDay() + 7) % 7 || 7)
  }
  if ((m = t.match(/(\d{1,2}):(\d{2})/))) time = `${pad(+m[1])}:${m[2]}`
  else if ((m = t.match(/(오전|오후|아침|저녁|밤)?\s*(\d{1,2})\s*시\s*(반|(\d{1,2})\s*분)?/))) {
    let h = +m[2]
    const min = m[3] === '반' ? 30 : m[4] ? +m[4] : 0
    if ((m[1] === '오후' || m[1] === '저녁' || m[1] === '밤') && h < 12) h += 12
    else if (!m[1] && h >= 1 && h <= 7) h += 12 // "2시" 는 보통 오후
    time = `${pad(h)}:${pad(min)}`
  }
  return { date: date ? ds(date) : null, time }
}
