export const WD = ['일', '월', '화', '수', '목', '금', '토']
const pad = (n) => String(n).padStart(2, '0')
// 날짜는 항상 로컬 기준 'YYYY-MM-DD'
export const ds = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const pd = (s) => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c) }
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
export const today = () => ds(new Date())
export const fmt = (s) => { const d = pd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})` }
export const hm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const COLORS = [['#ff4f00', '회의'], ['#2f6fed', '업무'], ['#0f9d76', '외근'], ['#8a5cf6', '휴가']]
export const desktop = typeof window !== 'undefined' ? window.desktop : undefined
