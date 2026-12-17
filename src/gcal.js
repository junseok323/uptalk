// 구글 캘린더 연결 (supabase/migrations/006_gcal.sql)
// 직원이 등록한 구글 캘린더 iCal 주소를 서버(DB)가 받아 오고, 여기서 일정 모양으로 바꿔 캘린더에 함께 보여 준다.
// 구글 일정은 읽기 전용: DB events 표에 넣지 않고 화면에만 겹쳐 보인다. 수정은 구글 캘린더에서 하면 몇 분 안에 반영된다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ICAL from 'ical.js'
import { supabase } from './supabase.js'
import { addDays, ds } from './util.js'

const REFRESH = 10 * 60e3 // 10분마다 다시 받기 (서버는 5분 동안 받아 둔 걸 준다)
const pad = (n) => String(n).padStart(2, '0')
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const dateOf = (t) => `${t.year}-${pad(t.month)}-${pad(t.day)}` // 종일 일정 날짜 (시간대 없음)

// iCal 글 → 업무톡 일정 목록. 반복 일정은 from ~ to 사이만 펼친다
export function parseIcs(text, feed, from, to) {
  const out = []
  const root = new ICAL.Component(ICAL.parse(text))
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(tz) } catch {}
  }
  const vevents = root.getAllSubcomponents('vevent')
  const moved = {} // uid -> 반복 중 바뀐 회차들
  for (const v of vevents) if (v.hasProperty('recurrence-id')) (moved[v.getFirstPropertyValue('uid')] ||= []).push(v)
  const lo = ICAL.Time.fromJSDate(from), hi = ICAL.Time.fromJSDate(to)

  const push = (item, start, end) => {
    if (item.component.getFirstPropertyValue('status') === 'CANCELLED') return
    const allDay = start.isDate
    let date, endDate, time = null, endTime = null
    if (allDay) {
      date = dateOf(start)
      // 종일 일정의 끝 날짜는 그 다음 날로 적혀 있다
      const e = end ? end.clone() : start.clone()
      if (end) e.adjust(-1, 0, 0, 0)
      endDate = dateOf(e) > date ? dateOf(e) : null
    } else {
      const s = start.toJSDate(), e = end ? end.toJSDate() : s
      date = ds(s); time = hm(s)
      // 자정에 끝나면 그 전날까지
      const last = e > s && e.getHours() === 0 && e.getMinutes() === 0 ? addDays(e, -1) : e
      endDate = ds(last) > date ? ds(last) : null
      if (end && +e !== +s) endTime = hm(e)
    }
    out.push({
      id: `g:${feed.id}:${item.uid}:${start.toString()}`,
      title: (item.summary || '(제목 없음)').slice(0, 100),
      date, end_date: endDate, time, end_time: endTime,
      location: item.location || null,
      memo: (item.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+\n/g, '\n').trim().slice(0, 500) || null,
      color: feed.color, category_id: 'gcal:' + feed.id,
      created_by: null, attendees: [], gcal: feed.name
    })
  }

  for (const v of vevents) {
    if (v.hasProperty('recurrence-id')) continue
    let ev
    try { ev = new ICAL.Event(v) } catch { continue }
    if (!ev.startDate) continue
    for (const x of moved[ev.uid] || []) { try { ev.relateException(x) } catch {} }
    if (!ev.isRecurring()) {
      const end = ev.endDate || ev.startDate
      if (end.compare(lo) >= 0 && ev.startDate.compare(hi) <= 0) push(ev, ev.startDate, ev.endDate)
      continue
    }
    const it = ev.iterator()
    for (let n = 0, t; n < 5000 && (t = it.next()); n++) {
      if (t.compare(hi) > 0) break
      const o = ev.getOccurrenceDetails(t)
      if ((o.endDate || o.startDate).compare(lo) < 0) continue
      push(o.item, o.startDate, o.endDate)
    }
  }
  return out
}

// 구글 iCal 주소를 정리한다. 'webcal://' 도 받아 준다
export const normalizeUrl = (u) => (u || '').trim().replace(/^webcal:\/\//i, 'https://')
export const looksLikeGcal = (u) => /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#]+\/[^/?#]+\/basic\.ics$/.test(normalizeUrl(u))

// feeds: 연결된 캘린더 목록 (null = 서버에 기능이 아직 없음), events: 펼친 구글 일정
export function useGcal(me) {
  const [feeds, setFeeds] = useState(null)
  const [byFeed, setByFeed] = useState({})
  const last = useRef(0)
  const load = useCallback(async () => {
    last.current = Date.now()
    const { data, error } = await supabase.from('calendar_feeds').select('*').order('created_at')
    if (error) { setFeeds(null); return }
    setFeeds(data)
    const from = addDays(new Date(), -190), to = addDays(new Date(), 400)
    const next = {}
    await Promise.all(data.map(async (f) => {
      const { data: ics } = await supabase.rpc('calendar_feed_ics', { p_feed: f.id })
      if (typeof ics !== 'string') return
      try { next[f.id] = parseIcs(ics, f, from, to) } catch (e) { console.warn('gcal parse', f.name, e) }
    }))
    setByFeed((old) => {
      // 받기에 실패한 캘린더는 예전 일정을 그대로 둔다
      const m = {}
      for (const f of data) m[f.id] = next[f.id] || (old[f.id] || []).map((e) => ({ ...e, color: f.color, gcal: f.name }))
      return m
    })
  }, [])
  useEffect(() => {
    if (!me?.id) return
    load()
    const t = setInterval(load, REFRESH)
    const vis = () => { if (document.visibilityState === 'visible' && Date.now() - last.current > 2 * 60e3) load() }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [me?.id, load])

  const add = async ({ name, color, url, shared }) => {
    const { error } = await supabase.rpc('add_calendar_feed', { p_name: name, p_color: color, p_url: normalizeUrl(url), p_shared: !!shared })
    if (error) throw new Error(error.message)
    await load()
  }
  const remove = async (id) => {
    const { error } = await supabase.from('calendar_feeds').delete().eq('id', id)
    if (error) throw new Error(error.message)
    await load()
  }
  const events = useMemo(() => Object.values(byFeed).flat(), [byFeed])
  return { feeds, events, add, remove, reload: load }
}
