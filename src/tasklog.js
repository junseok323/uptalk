// 업무 진행 기록 (표: task_logs·task_tags, supabase/migrations/014_task_logs.sql)
// 수락한 뒤 문제가 생기면 [상황 기록]으로 태그(문제 발생·자재 대기 등)와 메모를 남긴다. 기록은 쌓이고,
// 마지막 태그가 업무에 붙어 보인다. [해결]을 남기면 태그가 풀린다. 상대(지시한 사람 ↔ 담당자)에게 알림이 간다.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { notify } from './platform.js'
import { parseTask } from './taskmeta.js'

// 기록들(오래된 것부터)에서 지금 붙어 있는 태그: 마지막 태그 기록. 그 뒤에 '해결'이 있으면 없음
export function currentTag(list) {
  let cur = null
  for (const l of list || []) { if (l.resolved) cur = null; else if (l.tag) cur = l }
  return cur
}

export function useTaskLogs(me, tasks, profiles, fail = () => {}) {
  const [tags, setTags] = useState([])
  const [logs, setLogs] = useState({}) // task_id -> [log] (오래된 것부터)
  const [ready, setReady] = useState(false)
  const live = useRef({ tasks, profiles })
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
        const what = l.resolved ? '문제를 해결했어요' : l.tag ? `[${l.tag}] 표시를 달았어요` : '진행 상황을 남겼어요'
        notify({ title: `${who}님이 업무에 ${what}`, body: `${parseTask(t).title}${l.note ? ` · ${l.note}` : ''}`.slice(0, 140), initial: l.tag && !l.resolved ? '!' : '✓', color: l.tag && !l.resolved ? l.color || '#d93025' : undefined, ink: l.tag && !l.resolved ? '#fff' : undefined, view: 'tasks' })
      })
      .subscribe()
    const vis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', vis)
    return () => { supabase.removeChannel(c); document.removeEventListener('visibilitychange', vis) }
  }, [me?.id, load])

  const addLog = async (taskId, { tag = null, note = '', resolved = false }) => {
    const row = { task_id: taskId, user_id: me.id, tag: tag?.name || null, color: tag?.color || null, note: note.trim() || null, resolved }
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
  return { ready, tags, logs, tagOf, addLog, delLog, addTag, editTag, delTag }
}
