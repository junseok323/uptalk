import { autoType } from '../keypad.js'
import React, { useEffect, useState } from 'react'
import { isNative, isIOSApp, openUrl, openNavApp } from '../platform.js'
import { MEAS_URL } from '../TopBar.jsx'
import { getLocation } from './media.js'
import { GuardSheet } from './person.jsx'
import { IcGauge, IcNav, IcHome, IcOffice, IcMates } from './icons.jsx'
import { today, ds, addDays } from '../util.js'
import { kindOf, plainMemo } from '../attendance.js'
import { supabase } from '../supabase.js'
import { isPerson } from '../config.js'
import { MeasButton } from '../Meas.jsx'
import { findAddress } from '../commute.js'

// 캘린더 위 바로가기 줄: 계측프로그램 · 현장가기 · 복귀하기
// 길안내는 폰에 깔린 내비 앱으로 넘긴다 (T맵, 카카오맵, 네이버지도, 구글지도). 고른 앱은 qm-nav 에 저장
const APP = 'com.qm.uptalk'
export const NAV_APPS = [
  { id: 'tmap', name: 'T맵' },
  { id: 'kakao', name: '카카오맵' },
  { id: 'naver', name: '네이버지도' },
  { id: 'google', name: '구글지도' },
]
const enc = encodeURIComponent
// 좌표가 있으면 바로 길안내, 없으면 그 이름으로 검색 화면을 연다 (구글은 주소만으로도 바로 안내)
export function navUrl(app, dest) {
  const { name, lat, lng } = dest
  const has = lat != null && lng != null
  if (!isNative) {
    return has ? `https://map.kakao.com/link/to/${enc(name || '도착')},${lat},${lng}` : `https://map.kakao.com/link/search/${enc(name)}`
  }
  if (app === 'tmap') return has ? `tmap://route?goalname=${enc(name || '도착')}&goalx=${lng}&goaly=${lat}` : `tmap://search?name=${enc(name)}`
  if (app === 'kakao') return has ? `kakaomap://route?ep=${lat},${lng}&by=CAR` : `kakaomap://search?q=${enc(name)}`
  if (app === 'naver') return has ? `nmap://navigation?dlat=${lat}&dlng=${lng}&dname=${enc(name || '도착')}&appname=${APP}` : `nmap://search?query=${enc(name)}&appname=${APP}`
  // 아이폰에는 google.navigation: 주소가 없어서 웹 주소로 (구글지도 앱이 있으면 앱이 열린다)
  if (isIOSApp) return `https://www.google.com/maps/dir/?api=1&destination=${has ? `${lat},${lng}` : enc(name)}&travelmode=driving&dir_action=navigate`
  return `google.navigation:q=${has ? `${lat},${lng}` : enc(name)}`
}

// 회사는 모든 직원 공통 (고정)
export const OFFICE = { name: '인천 서구 가좌로 54', label: '회사' }

// 집은 profiles.home (supabase/migrations/010_home.sql) 에 JSON 으로. 직원끼리 서로 보인다
const homeCache = {}
export function homeOf(p) {
  if (!p) return null
  if (p.id in homeCache) return homeCache[p.id]
  try { return p.home ? JSON.parse(p.home) : null } catch { return p.home ? { name: p.home } : null }
}
async function saveHome(id, v) {
  const { error } = await supabase.from('profiles').update({ home: v ? JSON.stringify(v) : null }).eq('id', id)
  if (error) return /home/.test(error.message) ? '서버에 집 위치 칸이 아직 없어요. 관리자에게 DB 설정(010_home)을 부탁해 주세요.' : error.message
  homeCache[id] = v
  return ''
}

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v))
export const openNav = (mode) => window.dispatchEvent(new CustomEvent('qm-nav', { detail: mode }))

const isWide = () => window.matchMedia('(min-width: 700px)').matches
async function openDest(app, url, fallback) {
  if (!isNative) return openUrl(url), true // 웹: 새 창. 앱(안드로이드·아이폰): 내비 앱으로 넘긴다
  // 펼친 폴드(넓은 화면)는 화면 분할 옆 창으로
  const ok = await openNavApp(url, isWide())
  if (!ok && fallback) await openNavApp(fallback, isWide())
  return ok
}
const coordOf = (d) => (d.lat != null && d.lng != null ? `${d.lat},${d.lng}` : d.name)

// 여러 곳 들르기 (동료 태워 주기): 경유지를 한 번에 넣을 수 있는 앱
// 구글지도: 주소만으로 경유지 9곳까지. 네이버지도: 좌표가 있는 곳만 경유지 5곳까지. T맵·카카오맵: 주소로는 안 돼서 한 곳씩 이어서 안내
export function multiUrl(app, stops, final) {
  if (app === 'google') return `https://www.google.com/maps/dir/?api=1&destination=${enc(coordOf(final))}&waypoints=${stops.map((x) => enc(coordOf(x))).join('%7C')}&travelmode=driving&dir_action=navigate`
  if (app === 'naver' && stops.length <= 5 && [...stops, final].every((x) => x.lat != null)) {
    return `nmap://route/car?dlat=${final.lat}&dlng=${final.lng}&dname=${enc(final.name)}` + stops.map((x, i) => `&v${i + 1}lat=${x.lat}&v${i + 1}lng=${x.lng}&v${i + 1}name=${enc(x.name)}`).join('') + `&appname=${APP}`
  }
  return null
}

// 출장 일지 (supabase/migrations/011_trips.sql). 길안내를 열 때 한 줄 남기고, 출발 위치는 찾는 대로 채운다
async function logTrip(kind, dest, stops, riders) {
  try {
    const { data, error } = await supabase.from('trips').insert({ kind, dest: dest.name, stops: stops?.length ? stops : null, riders: riders?.length ? riders : null }).select('id').single()
    if (error || !data) return
    getLocation().then((p) => supabase.from('trips').update({ from_lat: +p.lat.toFixed(6), from_lng: +p.lng.toFixed(6) }).eq('id', data.id)).catch(() => {})
  } catch {}
}

// 마지막에 쓴 내비 앱을 기억해서 다음에 기본으로 고른다
async function go(app, dest, kind = 'site', stops = [], riders = []) {
  if (dest.name && kind === 'site' && !dest.shared) save('qm-nav-recent', [dest.name, ...load('qm-nav-recent', []).filter((x) => x !== dest.name)].slice(0, 5))
  if (isNative) save('qm-nav', app)
  logTrip(kind, dest, stops, riders)
  if (stops.length) {
    const url = multiUrl(app, stops, dest)
    if (url) return openDest(app, url)
    // 한 곳씩: 첫 경유지부터, 나머지는 큐엠톡으로 돌아오면 이어서
    save('qm-nav-queue', { app, rest: [...stops.slice(1), dest], at: Date.now() })
    return openDest(app, navUrl(app, stops[0]), navUrl('google', stops[0]))
  }
  return openDest(app, navUrl(app, dest), app !== 'google' && navUrl('google', dest))
}

// 대화 속 주소로 안내하기. T맵·카카오맵·네이버지도는 좌표가 있어야 바로 길안내가 시작돼서, 서버(카카오 주소 검색)에서 좌표를 찾아 온다.
// 못 찾으면 좌표 없이 연다 (그 앱의 검색 화면). 같은 주소는 다시 묻지 않는다
const coords = new Map()
export function locate(name) {
  if (!coords.has(name)) {
    const p = findAddress(name).then((r) => (r.list?.[0] ? { name, lat: r.list[0].lat, lng: r.list[0].lng } : { name }), () => ({ name }))
    coords.set(name, p)
    p.then((d) => { if (d.lat == null) coords.delete(name) })
  }
  return coords.get(name)
}
// dest: { name, lat?, lng?, shared? }. 내비 앱을 고른 적이 없으면 먼저 고르게 한다
export async function guideTo(dest) {
  if (isNative && !load('qm-nav', null)) return openNav({ dest })
  if (dest.lat == null && isNative && load('qm-nav', null) !== 'google') {
    dest = await Promise.race([locate(dest.name), new Promise((r) => setTimeout(r, 4000, dest))])
  }
  return go(isNative ? load('qm-nav', 'tmap') : 'kakao', dest)
}

export function QuickBar({ me }) {
  return (
    <div className="mquick">
      <button onClick={() => openUrl(MEAS_URL)}><IcGauge />계측프로그램</button>
      {me && <MeasButton me={me} quick />}
      <button onClick={() => openNav('site')}><IcNav />현장가기</button>
      <button onClick={() => openNav('back')}><IcHome />복귀하기</button>
    </div>
  )
}

// 앞으로 7일 일정 중 장소 후보 (메모가 있으면 메모, 없으면 제목)
function upcoming(events) {
  const a = today(), b = ds(addDays(new Date(), 7))
  const seen = new Set()
  return (events || []).filter((e) => (e.end_date || e.date) >= a && e.date <= b && !kindOf(e.title))
    .sort((x, y) => x.date.localeCompare(y.date))
    .map((e) => ({ label: e.title, q: plainMemo(e.memo) || e.title, date: e.date }))
    .filter((x) => !seen.has(x.q) && seen.add(x.q)).slice(0, 6)
}

export function NavSheet({ events, me, profiles }) {
  const [mode, setMode] = useState(null) // 'site' | 'back' | null
  const [queue, setQueue] = useState(null)
  useEffect(() => {
    const on = (e) => setMode(e.detail)
    // 한 곳씩 안내 중이면 큐엠톡으로 돌아올 때 다음 곳을 묻는다
    const back = () => {
      if (document.visibilityState !== 'visible') return
      const q = load('qm-nav-queue', null)
      if (q && Date.now() - q.at < 6 * 3600e3 && q.rest?.length) setQueue(q)
    }
    window.addEventListener('qm-nav', on)
    document.addEventListener('visibilitychange', back)
    return () => { window.removeEventListener('qm-nav', on); document.removeEventListener('visibilitychange', back) }
  }, [])
  if (queue) {
    const next = queue.rest[0]
    const stop = () => { localStorage.removeItem('qm-nav-queue'); setQueue(null) }
    return (
      <GuardSheet onClose={() => setQueue(null)}>
        <div className="sheet req mnav" onClick={(e) => e.stopPropagation()}>
          <b>다음 곳으로 안내할까요?</b>
          <small className="muted">남은 곳: {queue.rest.map((x) => x.name).join(' → ')}</small>
          <button type="button" className="btn nav-here" onClick={() => {
            const rest = queue.rest.slice(1)
            if (rest.length) save('qm-nav-queue', { ...queue, rest, at: Date.now() }); else localStorage.removeItem('qm-nav-queue')
            setQueue(null)
            openDest(queue.app, navUrl(queue.app, next), navUrl('google', next))
          }}>{next.name}(으)로 안내</button>
          <div className="acts"><button type="button" className="btn ghost" onClick={stop}>그만 (안내 끝내기)</button></div>
        </div>
      </GuardSheet>
    )
  }
  if (!mode) return null
  if (mode.dest) {
    return (
      <GuardSheet onClose={() => setMode(null)}>
        <div className="sheet req mnav" onClick={(e) => e.stopPropagation()}>
          <b>어느 내비로 안내할까요?</b>
          <small className="muted">{mode.dest.name}. 고른 앱은 기억해 둘게요.</small>
          <div className="nav-apps big">{NAV_APPS.map((a) => <button key={a.id} type="button" className={load('qm-nav', null) === a.id ? 'on' : ''} onClick={() => { save('qm-nav', a.id); setMode(null); guideTo(mode.dest) }}>{a.name}</button>)}</div>
          <div className="acts"><button type="button" className="btn ghost" onClick={() => setMode(null)}>취소</button></div>
        </div>
      </GuardSheet>
    )
  }
  return <NavInner key={mode} mode={mode} events={events} me={me} profiles={profiles || {}} onClose={() => setMode(null)} />
}

export const navAppName = () => NAV_APPS.find((a) => a.id === load('qm-nav', null))?.name || ''

function NavInner({ mode, events, me, profiles, onClose }) {
  const [app, setApp] = useState(() => (isNative ? load('qm-nav', 'tmap') : 'kakao'))
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(false) // 내 집 저장 중
  const [mates, setMates] = useState(false) // 동료 집 목록
  const [addr, setAddr] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [, bump] = useState(0)
  const [riders, setRiders] = useState([]) // 태울 동료 (누른 순서대로 들른다)
  const recent = load('qm-nav-recent', [])
  const upc = upcoming(events)
  const myHome = homeOf(profiles[me?.id])
  const others = Object.values(profiles).filter((p) => p.id !== me?.id && isPerson(p)).sort((a, b) => (homeOf(a) ? 0 : 1) - (homeOf(b) ? 0 : 1) || (a.name || '').localeCompare(b.name || '', 'ko'))
  const start = (dest) => { go(app, dest, mode); onClose() }
  const home = (p) => { const h = homeOf(p); return { ...h, name: h.lat != null ? `${p.name} 집` : h.name } }
  const backTo = (dest) => { go(app, dest, 'back', riders.map((id) => home(profiles[id])), riders); onClose() }
  // 동료 집에서 끝내기: 마지막에 고른 동료 집이 도착지, 앞의 동료들은 경유지
  const endAtMate = () => { const last = riders[riders.length - 1]; go(app, home(profiles[last]), 'back', riders.slice(0, -1).map((id) => home(profiles[id])), riders); onClose() }
  const toggleRider = (id) => setRiders((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]))
  const store = async (v) => {
    setBusy(true); setErr('')
    const m = await saveHome(me.id, v)
    setBusy(false)
    if (m) return setErr(m)
    setEdit(false); setAddr(''); bump((x) => x + 1)
  }
  const here = async () => {
    setBusy(true); setErr('')
    try { const p = await getLocation(); await store({ name: '저장한 위치', lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }) } catch (e) { setErr(e.message); setBusy(false) }
  }
  const foot = isNative && <><h4>내비 앱 <small>(마지막에 쓴 앱이 골라져 있어요)</small></h4><div className="nav-apps">{NAV_APPS.map((a) => <button key={a.id} type="button" className={app === a.id ? 'on' : ''} onClick={() => setApp(a.id)}>{a.name}</button>)}</div></>
  return (
    <GuardSheet onClose={onClose}>
      <div className="sheet req mnav" onClick={(e) => e.stopPropagation()}>
        {mode === 'site' ? <>
          <b>현장가기</b>
          <small className="muted">내 위치에서 바로 길안내를 시작해요</small>
          <form className="nav-q" onSubmit={(e) => { e.preventDefault(); if (q.trim()) start({ name: q.trim() }) }}>
            <input className="f" autoFocus={autoType} enterKeyHint="go" value={q} onChange={(e) => setQ(e.target.value)} placeholder="현장 이름이나 주소 (예: 합천 ○○교)" />
            <button className="btn" disabled={!q.trim()}>안내</button>
          </form>
          {upc.length > 0 && <><h4>다가오는 일정</h4><div className="nav-chips">{upc.map((x) => <button key={x.q} type="button" onClick={() => start({ name: x.q })}>{x.label}{x.q !== x.label && <small>{x.q}</small>}</button>)}</div></>}
          {recent.length > 0 && <><h4>최근</h4><div className="nav-chips">{recent.map((x) => <button key={x} type="button" onClick={() => start({ name: x })}>{x}</button>)}</div></>}
        </> : edit ? <>
          <b>내 집 위치 저장</b>
          <small className="muted">한 번만 저장하면 다음부터 바로 길안내해요. <b className="warn">다른 직원에게도 보여요</b> (동료를 집에 내려 줄 때 쓰여요).</small>
          <button type="button" className="btn nav-here" disabled={busy} onClick={here}>{busy ? '저장 중…' : '지금 있는 곳을 내 집으로 저장'}</button>
          <form className="nav-q" onSubmit={(e) => { e.preventDefault(); if (addr.trim()) store({ name: addr.trim() }) }}>
            <input className="f" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="또는 주소 입력 (예: 인천 서구 ○○로 12)" />
            <button className="btn ghost" disabled={!addr.trim() || busy}>저장</button>
          </form>
          {err && <p className="err-t">{err}</p>}
          <div className="acts">
            {myHome && <button type="button" className="btn ghost danger" onClick={() => store(null)}>내 집 지우기</button>}
            <button type="button" className="btn ghost" onClick={() => setEdit(false)}>돌아가기</button>
          </div>
        </> : mates ? <>
          <b>동료 집</b>
          <small className="muted">태워 줄 동료를 내려 줄 순서대로 눌러 주세요</small>
          <div className="nav-list">
            {others.map((p) => {
              const h = homeOf(p)
              const n = riders.indexOf(p.id)
              return (
                <button key={p.id} type="button" disabled={!h} className={n >= 0 ? 'on' : ''} onClick={() => toggleRider(p.id)}>
                  <em>{n >= 0 ? n + 1 : ''}</em>
                  <span><b>{p.name}</b><small>{h ? (h.lat != null ? '저장한 위치' : h.name) : '집 위치를 아직 저장 안 했어요'}</small></span>
                </button>
              )
            })}
          </div>
          {riders.length > 0 && <>
            <p className="nav-foot">{riders.map((id) => profiles[id]?.name).join(' → ')} 순서로 들러요. {riders.length > 1 && (app === 'google' ? '구글지도는 경유지로 한 번에 안내해요.' : app === 'naver' ? '네이버지도는 위치를 저장한 집만 경유지로 한 번에, 아니면 한 곳씩 이어서 안내해요.' : '이 앱은 한 곳씩 안내하고, 큐엠톡으로 돌아오면 다음 곳을 이어서 안내해요.')}</p>
            <div className="nav-go">
              <button type="button" className="btn" onClick={endAtMate}>{riders.length > 1 ? '동료 집까지만' : `${profiles[riders[0]]?.name} 집으로`}</button>
              <button type="button" className="btn ghost" onClick={() => backTo({ name: OFFICE.name })}>들렀다 회사로</button>
              {myHome && <button type="button" className="btn ghost" onClick={() => backTo({ ...myHome, name: myHome.lat != null ? '내 집' : myHome.name })}>들렀다 내 집으로</button>}
            </div>
          </>}
          <div className="acts"><button type="button" className="btn ghost" onClick={() => { setMates(false); setRiders([]) }}>돌아가기</button></div>
        </> : <>
          <b>복귀하기</b>
          <small className="muted">어디로 돌아갈까요?</small>
          <div className="nav-back three">
            <button type="button" onClick={() => backTo({ name: OFFICE.name })}>
              <i><IcOffice /></i><b>회사</b><small>{OFFICE.name}</small>
            </button>
            <button type="button" onClick={() => (myHome ? backTo({ ...myHome, name: myHome.lat != null ? '내 집' : myHome.name }) : setEdit(true))}>
              <i><IcHome /></i><b>내 집</b><small>{myHome ? myHome.name : '눌러서 위치 저장'}</small>
            </button>
            <button type="button" onClick={() => setMates(true)}>
              <i><IcMates /></i><b>동료 집</b><small>동료 태워 주기</small>
            </button>
          </div>
          {myHome && <div className="nav-edit"><button type="button" onClick={() => setEdit(true)}>내 집 위치 바꾸기</button></div>}
        </>}
        {!edit && foot}
      </div>
    </GuardSheet>
  )
}

// 출장 일지: 현장가기·복귀하기 기록. 관리자·경영지원부는 전체를 본다
export function TripLog({ me, profiles, isManager, onClose }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [all, setAll] = useState(false)
  useEffect(() => {
    let gone = false
    const since = new Date(Date.now() - 62 * 864e5).toISOString()
    // 전체 직원은 두 달이면 500건을 넘으므로 끝까지 나눠 받는다
    const load = async () => {
      const got = new Map()
      for (let at = 0; ; at += 500) {
        let q = supabase.from('trips').select('*').gte('created_at', since).order('created_at', { ascending: false }).order('id', { ascending: false }).range(at, at + 499)
        if (!all) q = q.eq('user_id', me.id)
        const { data, error } = await q
        if (gone) return
        if (error) return setErr(error.code === '42501' || /permission/.test(error.message) ? '서버에서 출장 일지 권한이 막혀 있어요. 관리자에게 DB 설정(011_trips)을 부탁해 주세요.' : /trips/.test(error.message) ? '서버에 출장 일지 표가 아직 없어요. 관리자에게 DB 설정(011_trips)을 부탁해 주세요.' : error.message)
        for (const r of data) got.set(r.id, r)
        setRows([...got.values()])
        if (data.length < 500) return
      }
    }
    setRows(null)
    setErr('')
    load()
    return () => { gone = true }
  }, [all, me.id])
  const byDay = {}
  for (const r of rows || []) (byDay[ds(new Date(r.created_at))] ||= []).push(r)
  const nm = (id) => profiles[id]?.name ?? ''
  return (
    <GuardSheet onClose={onClose}>
      <div className="sheet req mnav mtrip" onClick={(e) => e.stopPropagation()}>
        <b>출장 일지</b>
        <small className="muted">현장가기·복귀하기를 누를 때마다 자동으로 남아요 (최근 2달)</small>
        {isManager && <div className="nav-apps"><button type="button" className={!all ? 'on' : ''} onClick={() => setAll(false)}>내 기록</button><button type="button" className={all ? 'on' : ''} onClick={() => setAll(true)}>전체 직원</button></div>}
        {err && <p className="err-t">{err}</p>}
        <div className="trip-l">
          {rows && !rows.length && <p className="muted">아직 기록이 없어요</p>}
          {Object.entries(byDay).map(([d, list]) => (
            <div key={d}>
              <h4>{new Date(d + 'T00:00').toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' })}</h4>
              {list.map((r) => (
                <div key={r.id} className="trip">
                  <span className="t">{new Date(r.created_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className={`k ${r.kind}`}>{r.kind === 'site' ? '현장' : '복귀'}</span>
                  <span className="d">
                    <span>{all && r.user_id !== me.id && <b>{nm(r.user_id)} · </b>}{r.dest}</span>
                    {r.riders?.length > 0 && <small>태움: {r.riders.map(nm).join(', ')}</small>}
                    {r.from_lat != null && <small><a href={`https://map.kakao.com/link/map/출발,${r.from_lat},${r.from_lng}`} onClick={(e) => { e.preventDefault(); openUrl(e.currentTarget.href) }}>출발 위치 보기</a></small>}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="acts"><button type="button" className="btn ghost" onClick={onClose}>닫기</button></div>
      </div>
    </GuardSheet>
  )
}
