import React, { useEffect, useState } from 'react'
import { isNative, openUrl } from '../platform.js'
import { MEAS_URL } from '../TopBar.jsx'
import { getLocation } from './media.js'
import { GuardSheet } from './person.jsx'
import { IcGauge, IcNav, IcHome, IcOffice } from './icons.jsx'
import { today, ds, addDays } from '../util.js'
import { supabase } from '../supabase.js'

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

function go(app, dest) {
  if (dest.name) save('qm-nav-recent', [dest.name, ...load('qm-nav-recent', []).filter((x) => x !== dest.name)].slice(0, 5))
  const url = navUrl(app, dest)
  if (isNative && !/^https?:/.test(url)) window.location.href = url
  else openUrl(url)
}

export function QuickBar() {
  return (
    <div className="mquick">
      <button onClick={() => openUrl(MEAS_URL)}><IcGauge />계측프로그램</button>
      <button onClick={() => openNav('site')}><IcNav />현장가기</button>
      <button onClick={() => openNav('back')}><IcHome />복귀하기</button>
    </div>
  )
}

// 앞으로 7일 일정 중 장소 후보 (메모가 있으면 메모, 없으면 제목)
function upcoming(events) {
  const a = today(), b = ds(addDays(new Date(), 7))
  const seen = new Set()
  return (events || []).filter((e) => (e.end_date || e.date) >= a && e.date <= b)
    .sort((x, y) => x.date.localeCompare(y.date))
    .map((e) => ({ label: e.title, q: (e.memo || '').trim() || e.title, date: e.date }))
    .filter((x) => !seen.has(x.q) && seen.add(x.q)).slice(0, 6)
}

export function NavSheet({ events, me, profiles }) {
  const [mode, setMode] = useState(null) // 'site' | 'back' | null
  useEffect(() => {
    const on = (e) => setMode(e.detail)
    window.addEventListener('qm-nav', on)
    return () => window.removeEventListener('qm-nav', on)
  }, [])
  if (!mode) return null
  return <NavInner key={mode} mode={mode} events={events} me={me} profiles={profiles || {}} onClose={() => setMode(null)} />
}

export const navAppName = () => NAV_APPS.find((a) => a.id === load('qm-nav', null))?.name || ''

function NavInner({ mode, events, me, profiles, onClose }) {
  const [app, setApp] = useState(() => (isNative ? load('qm-nav', null) : 'kakao'))
  const [pending, setPending] = useState(null) // 앱을 아직 안 골랐을 때 갈 곳
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(false) // 내 집 저장 중
  const [addr, setAddr] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [, bump] = useState(0)
  const recent = load('qm-nav-recent', [])
  const upc = upcoming(events)
  const myHome = homeOf(profiles[me?.id])
  const others = Object.values(profiles).filter((p) => p.id !== me?.id && homeOf(p)).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'))
  const start = (dest) => {
    if (!app) return setPending(dest)
    go(app, dest); onClose()
  }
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
  if (pending) return (
    <GuardSheet onClose={onClose}>
      <div className="sheet req mnav" onClick={(e) => e.stopPropagation()}>
        <b>어떤 내비 앱을 쓸까요?</b>
        <small className="muted">한 번 고르면 다음부터 바로 열려요. 나중에 더보기 › 길안내 앱에서 바꿀 수 있어요.</small>
        <div className="nav-apps big">
          {NAV_APPS.map((a) => <button key={a.id} type="button" onClick={() => { save('qm-nav', a.id); go(a.id, pending); onClose() }}>{a.name}</button>)}
        </div>
      </div>
    </GuardSheet>
  )
  const foot = isNative && app && <p className="nav-foot">{NAV_APPS.find((a) => a.id === app)?.name}로 열려요 · 바꾸려면 더보기 › 길안내 앱</p>
  return (
    <GuardSheet onClose={onClose}>
      <div className="sheet req mnav" onClick={(e) => e.stopPropagation()}>
        {mode === 'site' ? <>
          <b>현장가기</b>
          <small className="muted">내 위치에서 바로 길안내를 시작해요</small>
          <form className="nav-q" onSubmit={(e) => { e.preventDefault(); if (q.trim()) start({ name: q.trim() }) }}>
            <input className="f" autoFocus enterKeyHint="go" value={q} onChange={(e) => setQ(e.target.value)} placeholder="현장 이름이나 주소 (예: 합천 ○○교)" />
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
        </> : <>
          <b>복귀하기</b>
          <small className="muted">어디로 돌아갈까요?</small>
          <div className="nav-back">
            <button type="button" onClick={() => start({ name: OFFICE.name })}>
              <i><IcOffice /></i><b>회사</b><small>{OFFICE.name}</small>
            </button>
            <button type="button" onClick={() => (myHome ? start(myHome) : setEdit(true))}>
              <i><IcHome /></i><b>내 집</b><small>{myHome ? myHome.name : '눌러서 위치 저장'}</small>
            </button>
          </div>
          {myHome && <div className="nav-edit"><button type="button" onClick={() => setEdit(true)}>내 집 위치 바꾸기</button></div>}
          {others.length > 0 && <><h4>동료 집에 내려 주기</h4><div className="nav-chips">{others.map((p) => <button key={p.id} type="button" onClick={() => start({ ...homeOf(p), name: homeOf(p).lat != null ? `${p.name} 집` : homeOf(p).name })}>{p.name}<small>{homeOf(p).lat != null ? '저장한 위치' : homeOf(p).name}</small></button>)}</div></>}
        </>}
        {!edit && foot}
      </div>
    </GuardSheet>
  )
}
