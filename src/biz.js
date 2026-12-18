// 업체(공용)와 큐엠 발주 현황. 표: vendors, orders (supabase/migrations/012_vendors_orders.sql)
// 업체는 일정·업무·발주 어디서나 vendor_id 로 이어 붙이는 공용 목록이다. 표가 아직 없으면 ready=false
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { notify } from './platform.js'

// 어디서나 업체 이름을 꺼내 쓰도록 (캘린더 등은 props 없이)
const names = new Map()
export const vendorOf = (id) => (id && names.get(id)) || ''

export function useBiz(uid, fail = () => {}) {
  const [vendors, setVendors] = useState([])
  const [orders, setOrders] = useState([])
  const [ready, setReady] = useState(false)
  const load = useCallback(async () => {
    if (!uid) return
    const [v, o] = await Promise.all([
      supabase.from('vendors').select('*').order('name'),
      supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(1000)
    ])
    if (v.error || o.error) { setReady(false); return }
    setReady(true)
    names.clear(); for (const x of v.data || []) names.set(x.id, x.name)
    setVendors(v.data || [])
    setOrders(o.data || [])
  }, [uid])
  useEffect(() => {
    load()
    if (!uid) return
    const c = supabase.channel('qm-biz')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vendors' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (p) => {
        load()
        // 나에게 새 발주가 오면 알림
        const o = p.new
        if (p.eventType === 'INSERT' && o?.assignee === uid && o.created_by !== uid) notify({ title: '새 발주가 왔어요', body: `${o.site} · ${o.content}`.slice(0, 120), initial: '발' })
      })
      .subscribe()
    const vis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', vis)
    return () => { supabase.removeChannel(c); document.removeEventListener('visibilitychange', vis) }
  }, [uid, load])

  const run = async (q) => { const r = await q; if (r.error) { fail(r.error); return null } load(); return r.data ?? true }
  const addVendor = async (name, extra = {}) => {
    const n = name.trim()
    if (!n) return null
    const dup = vendors.find((v) => v.name.trim().toLowerCase() === n.toLowerCase())
    if (dup) return dup
    const r = await run(supabase.from('vendors').insert({ name: n, ...extra }).select().single())
    return r && r !== true ? r : null
  }
  return {
    ready, vendors, orders, reload: load,
    vendorName: (id) => vendors.find((v) => v.id === id)?.name || '',
    addVendor,
    editVendor: (id, f) => run(supabase.from('vendors').update(f).eq('id', id)),
    delVendor: (id) => run(supabase.from('vendors').delete().eq('id', id)),
    addOrder: (o) => run(supabase.from('orders').insert({ ...o, created_by: uid })),
    editOrder: (id, f) => run(supabase.from('orders').update(f).eq('id', id)),
    doneOrder: (o, done = true) => run(supabase.from('orders').update(done ? { done_at: new Date().toISOString(), done_by: uid } : { done_at: null, done_by: null }).eq('id', o.id)),
    delOrder: (id) => run(supabase.from('orders').delete().eq('id', id))
  }
}

// 월별 묶음: [{ key: '2026-12', label: '2026년 12월', items }] 최신 달부터
export function byMonth(items, dateOf) {
  const m = new Map()
  for (const it of items) {
    const d = dateOf(it)
    const k = d && !isNaN(d) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : '날짜 없음'
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(it)
  }
  return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, list]) => ({
    key, label: key.includes('-') ? `${key.slice(0, 4)}년 ${+key.slice(5)}월` : key,
    items: list.sort((a, b) => (dateOf(b)?.getTime() || 0) - (dateOf(a)?.getTime() || 0))
  }))
}
