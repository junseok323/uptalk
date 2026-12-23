// 계측 점검 바로 하기 (표: meas_checks, supabase/migrations/020_meas_checks.sql)
// 누구나(휴대폰·PC) [계측 데이터 보기] → meas_checks 에 pending 한 줄.
// '계측 점검 PC'로 켠 PC 큐엠톡이 맡아서 계측 사이트를 훑고(electron/meascheck.cjs), 결과를 적고 전체채팅방에 올린다.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { desktop, SOLO } from './util.js'

// ---- 이 PC가 계측 점검 PC인지 (이 PC에만 저장) ----
const KEY = 'qm-meas-pc'
export const canMeasure = () => !!desktop?.measCheck && !SOLO // 따로 띄운 채팅방 창에서는 맡지 않는다
export const measPcOn = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
export const setMeasPc = (on) => { localStorage.setItem(KEY, on ? '1' : '0'); window.dispatchEvent(new Event('qm-meas-pc')) }

const STALE = 10 * 60e3 // 10분 넘게 '점검 중'이면 멈춘 것으로 본다

// ---- 보고 글 ----
const p2 = (n) => String(n).padStart(2, '0')
const md = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}` }
const num = (v) => { const x = Number(v); if (!Number.isFinite(x)) return String(v ?? ''); return Math.abs(x) >= 10 ? x.toFixed(1) : Math.abs(x) >= 1 ? x.toFixed(2) : x.toFixed(3) }
const cut = (arr, n, f) => arr.slice(0, n).map(f).join(', ') + (arr.length > n ? ` 외 ${arr.length - n}개` : '')
const overKey = (s, o) => `${s.name}|${o.code}`
const gapKey = (s, g) => `${s.name}|${g.code}`

// 지난 점검과 비교: 새로 넘은(또는 차수가 올라간) 초과, 새로 생긴 끊김·무수신
export function diffMeas(res, prev) {
  const po = new Map(), pg = new Set(), pn = new Set()
  for (const s of prev?.sites || []) {
    for (const o of s.over) po.set(overKey(s, o), o.lv)
    for (const g of s.gaps) if (g.open) pg.add(gapKey(s, g))
    if (s.noData) pn.add(s.name)
  }
  const has = !!prev
  return {
    newOver: (s, o) => has && (po.get(overKey(s, o)) ?? 0) < o.lv,
    newGap: (s, g) => has && g.open && !pg.has(gapKey(s, g)),
    newNoData: (s) => has && s.noData && !pn.has(s.name),
    fixed: has ? (prev.sites || []).flatMap((s) => s.gaps.filter((g) => g.open).map((g) => ({ s, g })))
      .filter(({ s, g }) => { const n = res.sites.find((x) => x.name === s.name); return n && !n.noData && !n.gaps.some((x) => x.open && x.code === g.code) }) : []
  }
}

export function measReport(res, prev, who) {
  const d = diffMeas(res, prev)
  const sites = res.sites
  const over = sites.flatMap((s) => s.over.map((o) => ({ s, o })))
  const lv = (n) => over.filter((x) => x.o.lv === n).length
  const newOver = over.filter(({ s, o }) => d.newOver(s, o)).length
  const noData = sites.filter((s) => s.noData)
  const gapSites = sites.filter((s) => s.gaps.some((g) => g.open))
  const newGap = sites.flatMap((s) => s.gaps.filter((g) => d.newGap(s, g))).length
  const L = []
  L.push(`[계측 점검] ${md(res.at)}${who ? ` · ${who}님 요청` : ''}`)
  L.push('지금 바로 점검한 결과 알려드려요.')
  L.push(`현장 ${sites.length}곳 · 채널 ${res.channels.toLocaleString()}개`)
  L.push(`기준초과 ${over.length}개 (3차 ${lv(3)} · 2차 ${lv(2)} · 1차 ${lv(1)}${prev ? `, 신규 ${newOver}` : ''})`)
  L.push(`끊김 ${gapSites.length}곳${prev ? ` (신규 ${newGap}개 채널)` : ''} · 무수신 현장 ${noData.length}곳`)
  if (over.length) {
    L.push('', '■ 기준초과')
    for (const s of sites.filter((x) => x.over.length)) L.push(`· ${s.name}: ${cut(s.over, 6, (o) => `${o.code} ${o.lv}차 ${num(o.value)}${d.newOver(s, o) ? ' (신규)' : ''}`)}`)
  }
  if (noData.length) {
    L.push('', '■ 무수신 현장')
    for (const s of noData) L.push(`· ${s.name}: ${s.latest ? `마지막 수신 ${md(s.latest)}` : '26시간 넘게 수신 없음'}${d.newNoData(s) ? ' (신규)' : ''}`)
  }
  const gs = sites.filter((s) => !s.noData && s.gaps.length)
  if (gs.length) {
    L.push('', '■ 끊김 (현장별)')
    for (const s of gs) {
      const open = s.gaps.filter((g) => g.open)
      const back = s.gaps.filter((g) => !g.open)
      const parts = []
      if (open.length) parts.push(cut(open, 5, (g) => `${g.code} ${g.since ? `${md(g.since)}부터 ${g.hours}시간째` : '26시간 넘게 안 들어옴'}${d.newGap(s, g) ? ' (신규)' : ''}`))
      if (back.length) parts.push(`복구 ${new Set(back.map((g) => g.code)).size}개 채널 (최근 24시간 안에 잠깐 끊겼다가 다시 들어와요)`)
      L.push(`· ${s.name}: ${parts.join(' / ')}`)
    }
  }
  const bad = sites.filter((s) => s.err || s.failed)
  if (bad.length) L.push('', `· 조회를 못 한 곳: ${cut(bad, 5, (s) => s.name)}`)
  L.push('')
  const notes = []
  if (newOver) notes.push(`새로 기준을 넘은 채널이 ${newOver}개 있어요. 한번 확인 부탁드려요.`)
  else if (prev) notes.push('새로 생긴 기준초과는 없어요.')
  if (newGap) notes.push(`새로 끊긴 채널이 ${newGap}개 있어요. 한번 확인 부탁드려요.`)
  if (d.fixed.length) notes.push(`지난 점검 때 끊겼던 ${d.fixed.length}개 채널은 다시 들어오고 있어요.`)
  if (!notes.length) notes.push(over.length || gapSites.length ? '지난 점검 기록이 없어 신규 여부는 다음 점검부터 알려드려요.' : '특이사항 없어요.')
  L.push('※ ' + notes.slice(0, 2).join(' '))
  L.push('자세한 내용은 큐엠톡 [현장 데이터 즉시 확인]에서 볼 수 있어요.')
  return L.join('\n')
}

// ---- 요청하기 (휴대폰·PC 누구나) ----
export async function askMeas(me) {
  // 이미 누가 요청해서 점검 중이면 그 결과를 같이 본다
  const cur = await supabase.from('meas_checks').select('*').in('status', ['pending', 'running']).gte('requested_at', new Date(Date.now() - STALE).toISOString()).order('requested_at', { ascending: false }).limit(1)
  if (cur.error) throw cur.error
  if (cur.data?.[0]) return cur.data[0]
  const r = await supabase.from('meas_checks').insert({ requested_by: me.id }).select().single()
  if (r.error) throw r.error
  return r.data
}

// 한 줄 지켜보기 (실시간 + 3초마다 확인)
export function useMeasRow(id) {
  const [row, setRow] = useState(null)
  useEffect(() => {
    if (!id) return
    let dead = false
    const load = async () => { const r = await supabase.from('meas_checks').select('*').eq('id', id).single(); if (!dead && r.data) setRow(r.data) }
    load()
    const c = supabase.channel('qm-meas-' + id).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'meas_checks', filter: `id=eq.${id}` }, (p) => setRow(p.new)).subscribe()
    const t = setInterval(load, 3000)
    return () => { dead = true; supabase.removeChannel(c); clearInterval(t) }
  }, [id])
  return row
}

export const lastDone = async (beforeId) => {
  let q = supabase.from('meas_checks').select('*').eq('status', 'done').order('finished_at', { ascending: false }).limit(1)
  if (beforeId) q = q.neq('id', beforeId)
  return (await q).data?.[0] || null
}

const progText = (p) => !p ? '' : p.step === 'sites' ? `현장 목록 보는 중${p.total ? ` (${p.done}/${p.total})` : ''}` : p.step === 'series' ? `채널 수신 기록 보는 중 (${p.done}/${p.total})` : p.step === 'done' ? '정리하는 중' : ''

// ---- 계측 점검 PC: 요청을 맡아서 점검하고 결과를 올린다 ----
export function useMeasWorker(me, post, notify) {
  const [on, setOn] = useState(measPcOn)
  const busy = useRef(false)
  const again = useRef(false)
  const postRef = useRef(post); postRef.current = post
  const notifyRef = useRef(notify); notifyRef.current = notify
  useEffect(() => { const h = () => setOn(measPcOn()); window.addEventListener('qm-meas-pc', h); return () => window.removeEventListener('qm-meas-pc', h) }, [])
  const run = useCallback(async () => {
    if (!on || !canMeasure()) return
    if (busy.current) { again.current = true; return }
    busy.current = true
    try {
      do {
        again.current = false
        // 멈춘 점검 정리
        await supabase.from('meas_checks').update({ status: 'failed', error: '점검이 중간에 멈췄어요. 다시 눌러 주세요.' }).eq('status', 'running').lt('started_at', new Date(Date.now() - STALE).toISOString())
        // 기다리는 요청을 한꺼번에 맡는다 (다른 PC가 먼저 맡은 건 빠진다)
        const got = await supabase.from('meas_checks').update({ status: 'running', worker: me.id, started_at: new Date().toISOString(), progress: '계측 사이트 여는 중' })
          .eq('status', 'pending').gte('requested_at', new Date(Date.now() - STALE).toISOString()).select()
        const rows = got.data || []
        if (!rows.length) break
        const ids = rows.map((r) => r.id)
        const upd = (f) => supabase.from('meas_checks').update(f).in('id', ids)
        let last = 0
        const off = desktop.onMeasProgress?.((p) => { if (Date.now() - last < 2500) return; last = Date.now(); const t = progText(p); if (t) upd({ progress: t }) })
        let res
        try { res = await desktop.measCheck() } catch (e) { res = { ok: false, error: e?.message || String(e) } } finally { off?.() }
        if (!res?.ok) {
          await upd({ status: 'failed', finished_at: new Date().toISOString(), error: String(res?.error || '점검 실패').slice(0, 300) })
          notifyRef.current?.({ title: res?.login ? '계측 사이트 로그인이 필요해요' : '계측 점검을 못 했어요', body: res?.login ? '[현장 데이터 즉시 확인] › 계측 점검 PC 설정 › [계측 사이트 로그인]에서 로그인해 주세요.' : String(res?.error || '').slice(0, 120), initial: '!' })
          continue
        }
        const prev = await lastDone()
        const asker = rows[0].requested_by
        const { data: pr } = await supabase.from('profiles').select('name').eq('id', asker).maybeSingle()
        const body = measReport(res.result, prev?.result, pr?.name)
        await upd({ status: 'done', finished_at: new Date().toISOString(), result: res.result, body, progress: null, error: null })
        try { await postRef.current?.(body) } catch {}
      } while (again.current)
    } finally { busy.current = false }
  }, [on, me.id])
  useEffect(() => {
    if (!on || !canMeasure()) return
    run()
    const c = supabase.channel('qm-meas-worker').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'meas_checks' }, run).subscribe()
    const t = setInterval(run, 30000) // 실시간이 끊겨도 30초 안에는 맡는다
    return () => { supabase.removeChannel(c); clearInterval(t) }
  }, [on, run])
  return on
}
