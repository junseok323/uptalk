export const WD = ['일', '월', '화', '수', '목', '금', '토']
const pad = (n) => String(n).padStart(2, '0')
// 날짜는 항상 로컬 기준 'YYYY-MM-DD'
export const ds = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const pd = (s) => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c) }
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
export const today = () => ds(new Date())
export const fmt = (s) => { const d = pd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})` }
export const hm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const COLORS = [['#e0a100', '회의'], ['#3a3a3a', '업무'], ['#2f6fed', '외근'], ['#0f9d76', '휴가']]
// 따로 띄운 채팅방 창이면 방 id (#pop=<id>). 이 창에서는 알림·배지를 메인 창에 맡긴다
export const SOLO = typeof location !== 'undefined' ? decodeURIComponent((location.hash.match(/pop=([^&]+)/) || [])[1] || '') || null : null
const rawDesktop = typeof window !== 'undefined' ? window.desktop : undefined
export const desktop = rawDesktop && SOLO
  ? { ...rawDesktop, notify: () => {}, badge: () => {}, jumpList: () => {}, onOpenRoom: () => () => {}, showNotice: () => {}, onNoticeAck: () => () => {} }
  : rawDesktop
