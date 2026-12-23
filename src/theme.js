import { useEffect, useState } from 'react'

// 화면 모드: 'gray'(기본, 눈 편한 회색) | 'light' | 'dark'. 바꾸면 기억한다.
const KEY = 'qm-theme'
const initial = () => {
  try { const s = localStorage.getItem(KEY); if (s === 'light' || s === 'dark' || s === 'gray') return s } catch {}
  return 'gray' // 기본은 눈 편한 회색 모드
}
export const applyTheme = (t) => { document.documentElement.dataset.theme = t }
applyTheme(initial())

export function useTheme() {
  const [t, setT] = useState(initial)
  useEffect(() => { applyTheme(t); try { localStorage.setItem(KEY, t) } catch {} }, [t])
  const ORDER = ['gray', 'light', 'dark']
  return [t, () => setT((x) => ORDER[(ORDER.indexOf(x) + 1) % ORDER.length]), setT]
}
