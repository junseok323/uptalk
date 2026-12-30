// 업무 진행 기록 (표: task_logs·task_tags, supabase/migrations/014_task_logs.sql)
// 수락한 뒤 문제가 생기면 [상황 기록]으로 태그(문제 발생·자재 대기 등)와 메모를 남긴다. 기록은 쌓이고,
// 마지막 태그가 업무에 붙어 보인다. [해결]을 남기면 태그가 풀린다. 상대(지시한 사람 ↔ 담당자)에게 알림이 간다.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { notify } from './platform.js'
import { parseTask } from './taskmeta.js'
import { uploadMany } from './files.js'

// 기록에 붙은 서류·사진: meta.files = [{url, name, type, size}] (업무 첨부 tasks.files 와 같은 모양)
export const logFiles = (l) => (Array.isArray(l?.meta?.files) ? l.meta.files : [])

// 기록들(오래된 것부터)에서 지금 붙어 있는 태그: 마지막 태그 기록. 그 뒤에 '해결'이 있으면 없음
export function currentTag(list) {
  let cur = null
  for (const l of list || []) { if (l.resolved) cur = null; else if (l.tag) cur = l }
  return cur
}

// 업무 흐름 기록 종류
export const FLOW = {
  decline: { label: '못 함', color: '#d93025', who: '업무를 못 하게 됐대요' },
  extend: { label: '연장 요청', color: '#d9822b', who: '기한 연장을 요청했어요' },
  extend_ok: { label: '연장 승인', color: '#2e9e5b', who: '기한 연장을 승인했어요' },
  extend_no: { label: '연장 안 됨', color: '#8b8b8b', who: '기한 연장을 거절했어요' },
  question: { label: '질문', color: '#3b82f6', who: '질문을 남겼어요' },
  answer: { label: '답변', color: '#2e9e5b', who: '답변을 남겼어요' },
  reassign: { label: '다시 지시', color: '#8b5cf6', who: '다른 사람에게 다시 지시했어요' },
  cancel: { label: '취소', color: '#8b8b8b', who: '업무를 취소했어요' },
  rework: { label: '보완 요청', color: '#c98a34', who: '보완을 요청했어요' },
  ap_no: { label: '반려', color: '#c98a34', who: '결재를 반려했어요' }
}
// 보완 요청 이유: 가장 최근 보완 요청 기록의 메모
export const reworkNote = (list) => (list || []).findLast((l) => l.kind === 'rework')?.note || ''
// 결재 반려 이유: 가장 최근 반려 기록의 메모
export const rejectNote = (list) => (list || []).findLast((l) => l.kind === 'ap_no')?.note || ''
// 아직 답을 기다리는 요청 (연장 요청·질문·못 함): 그 뒤에 상대가 답한 기록이 없으면
export function pendingAsk(list, task) {
  let ask = null
  for (const l of list || []) {
    if (['extend', 'question', 'decline'].includes(l.kind)) ask = l
    else if (ask && l.user_id !== ask.user_id && ['answer', 'extend_ok', 'extend_no', 'reassign', 'cancel', 'note'].includes(l.kind)) ask = null
  }
  return ask && task && !task.done ? ask : null
}

export function useTaskLogs(me, tasks, profiles, fail = () => {}) {
  const [tags, setTags] = useState([])
  const [logs, setLogs] = useState({}) // task_id -> [log] (오래된 것부터)
  const [ready, setReady] = useState(false)
  const live = useRef({ tasks, profiles })
  const reworkSeen = useRef({}) // task_id -> 이유가 담긴 보완 요청 알림을 띄운 시각 (App 의 상태 변화 알림과 겹치지 않게)
  live.current = { tasks, profiles }
  const load = useCallback(async () => {
    if (!me?.id) return
    const since = new Date(Date.now() - 400 * 864e5).toISOString()
    const [t, l] = await Promise.all([
      supabase.from('task_tags').select('*').order('sort').order('created_at'),
      supabase.from('task_logs').select('*').gte('created_at', since).order('created_at').limit(5000)
    ])
    if (t.error || l.error) { setReady(false); return }
    setReady(true)
    setTags(t.data || [])
    const by = {}
    for (const x of l.data || []) (by[x.task_id] ||= []).push(x)
    setLogs(by)
  }, [me?.id])
  useEffect(() => {
    load()
    if (!me?.id) return
    const c = supabase.channel('qm-tasklogs')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_tags' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_logs' }, (p) => {
        load()
        const l = p.new
        if (p.eventType !== 'INSERT' || !l || l.user_id === me.id) return
        const t = live.current.tasks.find((x) => x.id === l.task_id)
        if (!t || (t.assignee !== me.id && t.created_by !== me.id)) return
        const who = live.current.profiles[l.user_id]?.name || '동료'
        const what = FLOW[l.kind]?.who || (l.resolved ? '문제를 해결했어요' : l.tag ? `[${l.tag}] 표시를 달았어요` : '진행 상황을 남겼어요')
        const n = logFiles(l).length
        const text = [parseTask(t).title, l.note, n ? `첨부 ${n}개` : ''].filter(Boolean).join(' · ')
        const rw = l.kind === 'rework' || l.kind === 'ap_no'
        if (l.kind === 'rework') reworkSeen.current[l.task_id] = Date.now()
        const hot = rw || (l.tag && !l.resolved)
        notify({ title: `${who}님이 ${FLOW[l.kind] ? '' : '업무에 '}${what}`, body: text.slice(0, 140), initial: hot ? '!' : '✓', color: hot ? l.color || '#d93025' : undefined, ink: hot ? '#fff' : undefined, view: 'tasks', ...(rw ? { key: `task:${l.task_id}` } : {}) })
      })
      .subscribe()
    const vis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', vis)
    return () => { supabase.removeChannel(c); document.removeEventListener('visibilitychange', vis) }
  }, [me?.id, load])

  const addLog = async (taskId, { tag = null, note = '', resolved = false, kind = 'note', meta = null, files = [] }) => {
    // 서류가 하나라도 안 올라가면 기록도 남기지 않는다 (빠진 줄 모르고 넘어가지 않게)
    if (files.length) {
      const up = await uploadMany(files, me.id)
      const bad = up.find((x) => x.error)
      if (bad) { fail(bad.error); return false }
      meta = { ...meta, files: up.map(({ meta: m }) => ({ url: m.file_url, name: m.file_name, type: m.file_type, size: m.file_size })) }
    }
    const row = { task_id: taskId, user_id: me.id, tag: tag?.name || null, color: tag?.color || null, note: note.trim() || null, resolved, kind, meta }
    const r = await supabase.from('task_logs').insert(row).select().single()
    if (r.error) { fail(r.error); return false }
    setLogs((all) => ({ ...all, [taskId]: [...(all[taskId] || []).filter((x) => x.id !== r.data.id), r.data] }))
    return true
  }
  const delLog = async (l) => { fail((await supabase.from('task_logs').delete().eq('id', l.id)).error); load() }
  const addTag = async (name, color) => { const r = await supabase.from('task_tags').insert({ name: name.trim(), color, sort: 100 + tags.length, created_by: me.id }); fail(r.error); load(); return !r.error }
  const editTag = async (id, f) => { fail((await supabase.from('task_tags').update(f).eq('id', id)).error); load() }
  const delTag = async (id) => { fail((await supabase.from('task_tags').delete().eq('id', id)).error); load() }
  const tagOf = (taskId) => currentTag(logs[taskId])
  const askOf = (task) => pendingAsk(logs[task.id], task)
  const reworkOf = (task) => (!task.done && parseTask(task).rework ? reworkNote(logs[task.id]) : '')
  const rejectOf = (task) => { const p = parseTask(task); return p.approval && p.status === 'rejected' ? rejectNote(logs[task.id]) : '' }
  return { ready, tags, logs, tagOf, askOf, reworkOf, rejectOf, reworkSeen, addLog, delLog, addTag, editTag, delTag }
}
