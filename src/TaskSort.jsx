// 업무 정렬: 시간순(마감 빠른 순) ↔ 상태순. 왼쪽 목록과 업무 화면이 같은 설정을 쓰고, 이 기기에 기억한다
import { useSyncExternalStore } from 'react'
import { parseTask, tone } from './taskmeta.js'

const KEY = 'qm-task-sort'
const subs = new Set()
const read = () => (localStorage.getItem(KEY) === 'state' ? 'state' : 'time')
const watch = (f) => { subs.add(f); return () => subs.delete(f) }
export const useTaskSort = () => useSyncExternalStore(watch, read)

// 상태순: 급한 것 → 수락 전 → 진행 중 → 보완 요청 → 완료(확인 전) → 거절 → 실패. 같은 상태끼리는 마감 빠른 순
const ORDER = ['soon', 'wait', 'go', 'fix', 'fin', 'rej', 'fail', 'end']
const due = (t) => parseTask(t).dueAt?.getTime() ?? Infinity
const byDue = (a, b) => { const x = due(a), y = due(b); return x === y ? 0 : x - y }
export const sortTasks = (list, mode) => [...list].sort((a, b) => (mode === 'state' ? ORDER.indexOf(tone(a)) - ORDER.indexOf(tone(b)) : a.done - b.done) || byDue(a, b))

export function SortBtn({ className = '' }) {
  const mode = useTaskSort()
  return (
    <button type="button" className={`tsort ${className}`} title={mode === 'state' ? '상태별로 보는 중 · 누르면 마감 빠른 순' : '마감 빠른 순으로 보는 중 · 누르면 상태별'}
      onClick={() => { localStorage.setItem(KEY, mode === 'state' ? 'time' : 'state'); subs.forEach((f) => f()) }}>
      ⇅ {mode === 'state' ? '상태순' : '시간순'}
    </button>
  )
}
