import React, { useEffect, useState } from 'react'
import { isNative, openUrl } from '../platform.js'
import { MEAS_URL } from '../TopBar.jsx'
import { getLocation } from './media.js'
import { GuardSheet } from './person.jsx'
import { IcGauge, IcNav, IcHome, IcOffice } from './icons.jsx'
import { today, ds, addDays } from '../util.js'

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

export function NavSheet({ events, me }) {
  const [mode, setMode] = useState(null) // 'site' | 'back' | null
  useEffect(() => {
    const on = (e) => setMode(e.detail)
    window.addEventListener('qm-nav', on)
    return () => window.removeEventListener('qm-nav', on)
  }, [])
  if (!mode) return null
  return <NavInner key={mode} mode={mode} events={events} me={me} onClose={() => setMode(null)} />
}

function NavInner({ mode, events, me, onClose }) {
  const [app, setApp] = useState(() => load('qm-nav', isNative ? 'tmap' : 'kakao'))
  const pickApp = (id) => { setApp(id); save('qm-nav', id) }
  const [q, setQ] = useState('')
  const pk = 'qm-places-' + (me?.id || '')
  const [places, setPlaces] = useState(() => load(pk, {}))
  const [edit, setEdit] = useState(null) // 'home' | 'office'
  const [addr, setAddr] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const recent = load('qm-nav-recent', [])
  const upc = upcoming(events)
  const label = { home: '집', office: '회사' }
  const store = (k, v) => { const n = { ...places, [k]: v }; setPlaces(n); save(pk, n); setEdit(null); setAddr(''); setErr('') }
  const here = async (k) => {
    setBusy(true); setErr('')
    try { const p = await getLocation(); store(k, { name: label[k], lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6), here: true }) } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const apps = (
    <div className="nav-apps">
      {NAV_APPS.map((a) => <button key={a.id} type="button" className={app === a.id ? 'on' : ''} onClick={() => pickApp(a.id)}>{a.name}</button>)}
    </div>
  )
  return (
    <GuardSheet onClose={onClose}>
      <div className="sheet req mnav" onClick={(e) => e.stopPropagation()}>
        {mode === 'site' ? <>
          <b>현장가기</b>
          <small className="muted">내 위치에서 바로 길안내를 시작해요</small>
          <form className="nav-q" onSubmit={(e) => { e.preventDefault(); if (q.trim()) { go(app, { name: q.trim() }); onClose() } }}>
            <input className="f" autoFocus enterKeyHint="go" value={q} onChange={(e) => setQ(e.target.value)} placeholder="현장 이름이나 주소 (예: 합천 ○○교)" />
            <button className="btn" disabled={!q.trim()}>안내</button>
          </form>
          {upc.length > 0 && <><h4>다가오는 일정</h4><div className="nav-chips">{upc.map((x) => <button key={x.q} type="button" onClick={() => { go(app, { name: x.q }); onClose() }}>{x.label}{x.q !== x.label && <small>{x.q}</small>}</button>)}</div></>}
          {recent.length > 0 && <><h4>최근</h4><div className="nav-chips">{recent.map((x) => <button key={x} type="button" onClick={() => { go(app, { name: x }); onClose() }}>{x}</button>)}</div></>}
        </> : edit ? <>
          <b>{label[edit]} 위치 저장</b>
          <small className="muted">한 번만 저장하면 다음부터 바로 길안내해요</small>
          <button type="button" className="btn nav-here" disabled={busy} onClick={() => here(edit)}>{busy ? '위치 찾는 중…' : `지금 있는 곳을 ${label[edit]}로 저장`}</button>
          <form className="nav-q" onSubmit={(e) => { e.preventDefault(); if (addr.trim()) store(edit, { name: addr.trim() }) }}>
            <input className="f" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="또는 주소 입력 (예: 대전 유성구 ○○로 12)" />
            <button className="btn ghost" disabled={!addr.trim()}>저장</button>
          </form>
          {err && <p className="err-t">{err}</p>}
          <div className="acts"><button type="button" className="btn ghost" onClick={() => setEdit(null)}>돌아가기</button></div>
        </> : <>
          <b>복귀하기</b>
          <small className="muted">어디로 돌아갈까요?</small>
          <div className="nav-back">
            {['office', 'home'].map((k) => (
              <button key={k} type="button" onClick={() => { if (places[k]) { go(app, places[k]); onClose() } else setEdit(k) }}>
                <i>{k === 'home' ? <IcHome /> : <IcOffice />}</i><b>{label[k]}</b>
                <small>{places[k] ? (places[k].here ? '저장한 위치' : places[k].name) : '눌러서 위치 저장'}</small>
              </button>
            ))}
          </div>
          {(places.home || places.office) && <div className="nav-edit">{['office', 'home'].filter((k) => places[k]).map((k) => <button key={k} type="button" onClick={() => setEdit(k)}>{label[k]} 위치 바꾸기</button>)}</div>}
        </>}
        {!edit && isNative && <><h4>내비 앱</h4>{apps}</>}
      </div>
    </GuardSheet>
  )
}
