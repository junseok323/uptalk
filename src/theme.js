import { useEffect, useState } from 'react'

// 화면 모드: 'light' | 'dark'. 기본은 다크, 바꾸면 기억한다.
const KEY = 'qm-theme'
const initial = () => {
  try { const s = localStorage.getItem(KEY); if (s === 'light' || s === 'dark') return s } catch {}
  return 'dark' // 기본은 다크 모드
}
export const applyTheme = (t) => { document.documentElement.dataset.theme = t }
applyTheme(initial())

export function useTheme() {
  const [t, setT] = useState(initial)
  useEffect(() => { applyTheme(t); try { localStorage.setItem(KEY, t) } catch {} }, [t])
  return [t, () => setT((x) => (x === 'dark' ? 'light' : 'dark'))]
}
