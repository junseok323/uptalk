// 지난 대화를 개수 제한 없이 본다 (PC·휴대폰 공용).
// 앱은 방마다 최근 300개만 받아 두고(App.jsx loadMsgs), 위로 올리면 여기서 100개씩 이어 받는다.
// 화면에 한꺼번에 그리는 글은 MAX 개까지다. 그보다 위로 가면 '창(win)'이 되어 아래쪽을 내려놓고, 아래로 오면 다시 받는다.
// 검색 결과나 답장한 글로 건너뛸 때도 그 글 앞뒤만 받아 창으로 보여 준다.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase.js'

export const FIRST = 300 // 방을 열 때 받는 글 수
const PAGE = 100
const MAX = 600
const isReal = (m) => !m._pending && !m._failed
const older = (a, b) => a.created_at === b.created_at ? a.id - b.id : Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id
// 두 목록을 겹치지 않게 합친다. 보내는 중인 글은 늘 맨 아래
export function mergeMsgs(a, b) {
  const by = new Map()
  for (const m of [...a, ...b]) by.set(m.id, m)
  const all = [...by.values()]
  return [...all.filter(isReal).sort(older), ...all.filter((m) => !isReal(m))]
}
// 서버에서 받아 둔 것인지 (기기에 저장해 둔 글은 빈틈이 있을 수 있어 이어 붙이지 않는다)
const solid = (list) => !!list?.length && !list.some((m) => m._c)

// m 바로 앞(또는 뒤)의 글 n 개. 같은 시각에 올라온 글이 있어도 빠지지 않게 id 까지 본다. 결과는 늘 오래된 것부터
async function around(rid, m, n, newer) {
  const at = `"${m.created_at}"`, op = newer ? 'gt' : 'lt'
  let q = supabase.from('messages').select('*').eq('room_id', rid)
  q = newer ? q.gte('created_at', m.created_at) : q.lte('created_at', m.created_at)
  const { data, error } = await q.or(`created_at.${op}.${at},and(created_at.eq.${at},id.${op}.${m.id})`)
    .order('created_at', { ascending: newer }).order('id', { ascending: newer }).limit(n)
  if (error) throw error
  return newer ? data : data.reverse()
}

export function useHistory({ msgsRef, setMsgs, addReactions, fail }) {
  const [win, setWinState] = useState(null) // { rid, list, up, down } up/down = 위/아래에 더 있음
  const winRef = useRef(null)
  const setWin = (w) => { winRef.current = w; setWinState(w) }
  const [top, setTop] = useState({}) // roomId -> true 면 위에 더 없음 (첫 대화까지 봄)
  const [busy, setBusy] = useState(null) // 'up' | 'down' | 'jump'
  const busyRef = useRef(false)
  const [target, setTarget] = useState(null) // 건너뛸 글 { rid, id, n }
  const seq = useRef(0)
  const live = (rid) => msgsRef.current[rid]

  const run = async (kind, f) => {
    if (busyRef.current) return
    busyRef.current = true; setBusy(kind)
    try { await f() } catch (e) { fail({ message: '지난 대화를 불러오지 못했어요. (' + (e.message || e) + ')' }) }
    busyRef.current = false; setBusy(null)
  }

  const loadOlder = (rid) => run('up', async () => {
    const w0 = winRef.current?.rid === rid ? winRef.current : null
    const list = w0 ? w0.list : live(rid)
    if (!w0 && !solid(list)) return
    if (w0 ? !w0.up : top[rid]) return
    const first = list.find(isReal)
    if (!first) return
    const page = await around(rid, first, PAGE, false)
    await addReactions(page.map((m) => m.id))
    const more = page.length === PAGE
    const w = winRef.current?.rid === rid ? winRef.current : null
    if (!!w !== !!w0) return // 받는 사이에 [최근 대화로]를 눌렀다
    const now = w ? w.list : live(rid)
    if (now?.find(isReal)?.id !== first.id) return
    const next = mergeMsgs(page, now)
    if (w) return setWin({ rid, up: more, down: w.down || next.length > MAX, list: next.slice(0, MAX) })
    if (next.length <= MAX) { setTop((t) => ({ ...t, [rid]: !more })); return setMsgs((all) => (all[rid] ? { ...all, [rid]: mergeMsgs(page, all[rid]) } : all)) }
    setWin({ rid, up: more, down: true, list: next.filter(isReal).slice(0, MAX) })
    trim(rid)
  })
  // 최근 글 목록은 처음 크기로 되돌린다
  const trim = (rid) => {
    if ((live(rid)?.length || 0) <= FIRST) return
    setMsgs((all) => (all[rid]?.length > FIRST ? { ...all, [rid]: all[rid].slice(-FIRST) } : all))
    setTop((t) => ({ ...t, [rid]: false }))
  }
  // 창의 맨 아래가 최근 글 목록과 이어지면 하나로 합친다
  const joinLive = (rid, list, up, reachedEnd) => {
    const cur = live(rid)
    if (!solid(cur)) return false
    const ids = new Set(cur.map((m) => m.id))
    if (!reachedEnd && !list.some((m) => ids.has(m.id))) return false
    const all = mergeMsgs(list, cur)
    const cut = all.length > MAX
    setMsgs((x) => ({ ...x, [rid]: mergeMsgs(list, x[rid] || []).slice(-MAX) }))
    setTop((t) => ({ ...t, [rid]: !up && !cut }))
    setWin(null)
    return true
  }
  const loadNewer = (rid) => run('down', async () => {
    const w0 = winRef.current
    if (w0?.rid !== rid) return
    const last = w0.list[w0.list.length - 1]
    const page = await around(rid, last, PAGE, true)
    await addReactions(page.map((m) => m.id))
    const w = winRef.current
    if (w?.rid !== rid || w.list[w.list.length - 1]?.id !== last.id) return
    const next = mergeMsgs(w.list, page)
    if (joinLive(rid, next, w.up, page.length < PAGE)) return
    setWin({ rid, down: true, up: w.up || next.length > MAX, list: next.slice(-MAX) })
  })

  const close = useCallback((rid) => { if (winRef.current?.rid === rid) setWin(null) }, []) // 최근 대화로
  // 그 글로 건너뛴다. m 은 { room_id, id, created_at, … } 메시지 한 줄
  const jumpTo = async (m) => {
    const rid = m.room_id, n = ++seq.current
    setTarget({ rid, id: m.id, n })
    const has = (l) => l?.some((x) => x.id === m.id)
    if (winRef.current?.rid === rid && has(winRef.current.list)) return
    if (solid(live(rid)) && has(live(rid))) { close(rid); return }
    try {
      const [a, b] = await Promise.all([around(rid, m, PAGE / 2, false), around(rid, m, PAGE / 2, true)])
      const list = [...a, m, ...b]
      await addReactions(list.map((x) => x.id))
      if (seq.current !== n) return
      const up = a.length === PAGE / 2, end = b.length < PAGE / 2
      if (!joinLive(rid, list, up, end)) setWin({ rid, list, up, down: true })
    } catch (e) { if (seq.current === n) { setTarget(null); fail({ message: '그 대화로 가지 못했어요. (' + (e.message || e) + ')' }) } }
  }
  const landed = useCallback((n) => setTarget((t) => (t?.n === n ? null : t)), [])
  // 수정·삭제를 창에도 반영한다
  const patch = useCallback((f) => { const w = winRef.current; if (w) setWin({ ...w, list: f(w.list) }) }, [])

  return {
    list: (rid) => (win?.rid === rid ? win.list : msgsRef.current[rid]),
    up: (rid) => (win?.rid === rid ? win.up : solid(msgsRef.current[rid]) && !top[rid]),
    down: (rid) => win?.rid === rid,
    setTop, busy, target, landed, loadOlder, loadNewer, jumpTo, close, patch, addReactions
  }
}

// ---- 화면 쪽 ----

// 대화 칸의 스크롤. pre = 말풍선 id 앞글자, list = 지금 그리는 글, finding = 검색 결과를 보는 중
// 맨 아래에 있으면 새 글을 따라 내려가고, 위에 글이 붙으면 보던 글이 그 자리에 있게 한다
export function useTalkScroll({ box, pre, rid, list, hist, finding, find, meId }) {
  const stick = useRef(true)
  const [atEnd, setAtEnd] = useState(true)
  const [fresh, setFresh] = useState(0) // 위를 보는 동안 새로 온 글 수
  const first = list?.[0]?.id, last = list?.[list.length - 1]?.id
  const down = !finding && hist.down(rid)
  const prev = useRef({})
  // 위쪽 글이 바뀌기 직전에, 지금 화면에 보이는 글들의 자리를 적어 둔다
  const snap = useRef(null)
  if (prev.current.first !== first && !stick.current && prev.current.finding === finding && box.current) {
    const r = box.current.getBoundingClientRect()
    snap.current = [...box.current.querySelectorAll(`[id^="${pre}"]`)].map((el) => ({ id: el.id, r: el.getBoundingClientRect() }))
      .filter((x) => x.r.height && x.r.bottom > r.top && x.r.top < r.bottom).map((x) => ({ id: x.id, top: x.r.top }))
    // 맨 위 글은 위에 글이 붙으면 이름줄이 사라져 높이가 바뀔 수 있어 마지막 기준으로 쓴다
    if (snap.current[0]?.id === pre + prev.current.first) snap.current.push(snap.current.shift())
  }
  const toEnd = () => { stick.current = true; setFresh(0); if (box.current) box.current.scrollTop = box.current.scrollHeight }

  useLayoutEffect(() => {
    const p = prev.current
    prev.current = { first, last, finding, down }
    const keep = snap.current
    snap.current = null
    if (!box.current) return
    const tail = list?.[list.length - 1]
    // 내가 보낸 글은 위를 보고 있었어도 따라 내려간다
    if (!finding && tail && tail.user_id === meId && tail._pending && p.last !== last) stick.current = true
    if (p.finding !== finding || p.last === undefined) stick.current = hist.target?.rid !== rid
    if (stick.current && !down) { box.current.scrollTop = box.current.scrollHeight; return }
    if (!keep) return
    for (const k of keep) {
      const el = document.getElementById(k.id)
      if (!el?.getClientRects().length) continue
      const d = el.getBoundingClientRect().top - k.top
      if (Math.abs(d) > 1) box.current.scrollTop += d
      break
    }
  }, [first, last, list?.length, finding, down]) // eslint-disable-line react-hooks/exhaustive-deps

  // 위를 보는 동안 온 새 글 세기 (아래 글이 이어 붙은 것은 세지 않는다)
  const tailRef = useRef(null)
  useEffect(() => {
    const p = tailRef.current
    tailRef.current = { last, down, finding }
    if (!p || p.last === last || p.down || down || finding || p.finding || stick.current) return
    const i = list ? list.findIndex((m) => m.id === p.last) : -1
    if (i >= 0) setFresh((x) => x + list.slice(i + 1).filter((m) => m.user_id !== meId).length)
  }, [last, down, finding]) // eslint-disable-line react-hooks/exhaustive-deps

  // 건너뛸 글이 그려지면 가운데로 옮기고 잠깐 표시한다
  const show = (id) => {
    const el = document.getElementById(pre + id)
    if (!el) return false
    stick.current = false; setAtEnd(false)
    const go = () => (el.getClientRects().length ? el : el.parentElement).scrollIntoView({ block: 'center' })
    go(); setTimeout(() => el.isConnected && go(), 300) // 사진이 늦게 떠서 밀린 만큼 한 번 더
    el.classList.add('hl'); setTimeout(() => el.classList.remove('hl'), 2000)
    return true
  }
  const t = hist.target
  useEffect(() => { if (t && t.rid === rid && !finding && show(t.id)) hist.landed(t.n) }, [t, first, last, finding, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => hist.close(rid), [rid]) // eslint-disable-line react-hooks/exhaustive-deps

  // 키보드가 올라오거나 고정한 글이 떠서 칸이 줄어도 맨 아래 대화가 보이게
  useEffect(() => {
    const ro = new ResizeObserver(() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight })
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const b = box.current
    if (!b) return
    const left = b.scrollHeight - b.scrollTop - b.clientHeight
    stick.current = !down && left < 80
    if (stick.current !== atEnd) setAtEnd(stick.current)
    if (stick.current && fresh) setFresh(0)
    if (t) return
    if (b.scrollTop < 500 && !stick.current) { if (finding) find.more(); else if (hist.up(rid)) hist.loadOlder(rid) }
    if (down && left < 500) hist.loadNewer(rid)
  }
  const goEnd = () => { stick.current = true; setFresh(0); setAtEnd(true); if (down) hist.close(rid); else toEnd() }
  return { stick, atEnd, fresh, toEnd, goEnd, onScroll, show }
}

// 이 방에서 찾기. 서버에서 찾으므로 화면에 없는 지난 글도 나온다. 서버가 답하지 못하면 화면에 있는 글에서 찾는다
// rid 가 null 이면 내가 들어가 있는 모든 방에서 찾는다
export function useFind(rid, q, addReactions) {
  const k = q.trim()
  const [res, setRes] = useState(null) // { k, list(오래된 것부터), more, error }
  const busy = useRef(false)
  const cur = useRef(null)
  cur.current = k
  const ask = async (before) => {
    const { data, error } = await supabase.rpc('search_messages', { p_q: k, p_room: rid, p_before: before ?? null, p_limit: 50 })
    if (error) throw error
    if (addReactions) await addReactions(data.map((m) => m.id))
    return { list: data.reverse(), more: data.length === 50 }
  }
  useEffect(() => {
    if (!k) { setRes(null); return }
    let dead = false
    const t = setTimeout(() => ask().then((r) => !dead && setRes({ k, ...r }), (e) => !dead && setRes({ k, list: null, more: false, error: e.message || String(e) })), 300)
    return () => { dead = true; clearTimeout(t) }
  }, [k, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  const more = async () => {
    if (busy.current || !res?.more || res.k !== k) return
    busy.current = true
    try { const r = await ask(res.list[0].id); if (cur.current === k) setRes((x) => (x?.k === k ? { k, list: [...r.list, ...x.list], more: r.more } : x)) } catch { /* 다시 올리면 또 시도한다 */ }
    busy.current = false
  }
  const ready = !!k && res?.k === k
  return { k, ready, list: ready ? res.list : null, hasMore: ready && res.more, error: ready ? res.error : null, more }
}

// 답장한 원래 글·고정한 글이 화면에 받아 둔 목록에 없으면 서버에서 받아 온다
// get(id) → 메시지 | null(볼 수 없음) | undefined(받는 중)
export function useRefs(room, list) {
  const byId = useMemo(() => Object.fromEntries((list || []).map((m) => [m.id, m])), [list])
  const [got, setGot] = useState({})
  const asked = useRef(new Set())
  const need = list ? [...new Set([room.pinned_message_id, ...list.map((m) => m.reply_to)])].filter((id) => id && !byId[id] && !asked.current.has(id)) : []
  const key = need.join(',')
  useEffect(() => {
    if (!key) return
    const ids = key.split(',').slice(0, 200)
    ids.forEach((id) => asked.current.add(Number(id)))
    supabase.from('messages').select('*').in('id', ids).then(({ data }) => {
      if (!data) return ids.forEach((id) => asked.current.delete(Number(id)))
      setGot((g) => ({ ...g, ...Object.fromEntries(ids.map((id) => [id, null])), ...Object.fromEntries(data.map((m) => [m.id, m])) }))
    })
  }, [key])
  return (id) => byId[id] ?? got[id]
}
