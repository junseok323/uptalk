// 출퇴근: 출근/퇴근 버튼, 기록 보기, CSV 받기, 회사·현장 관리 (PC·휴대폰 같은 창)
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { Modal } from './Dialogs.jsx'
import { getLocation } from './mobile/media.js'
import { isIOSApp, isNative, openUrl } from './platform.js'
import { currentOf, findAddress, loadPlaces, loadRange, punch } from './commute.js'
import { csvRows, noteOf, spanOf, toCsv, toXlsx } from './commutecsv.js'
import { addDays, desktop, ds, fmt, hm, today } from './util.js'
import './commute.css'

const mapUrl = (x) => `https://map.kakao.com/link/map/${encodeURIComponent(x.name || '위치')},${x.lat},${x.lng}`
const errText = (e) => e?.message || String(e)

// 휴대폰 채팅 목록 맨 위: 오늘 상태 한 줄. 누르면 출퇴근 창
export function CommuteCard({ commute, onOpen }) {
  if (!commute?.ready) return null
  const r = currentOf(commute.rows)
  return (
    <button type="button" className="cmt-card" onClick={onOpen}>
      <b>출퇴근</b>
      <span>{r ? [r.in_at && `출근 ${hm(r.in_at)}`, r.out_at && `퇴근 ${hm(r.out_at)}`].filter(Boolean).join(' · ') : '아직 출근 전이에요'}</span>
      <em>{!r ? '출근하기' : r.out_at ? '기록 보기' : '퇴근하기'}</em>
    </button>
  )
}

export default function CommuteDialog({ me, isAdmin, isManager, profiles, commute, onClose }) {
  const [tab, setTab] = useState('me')
  // 전체 기록은 관리자만 (서버 권한도 같다, 029). 회사·현장 관리는 경영지원부도
  const tabs = [['me', '내 출퇴근'], ...(isAdmin ? [['all', '전체 기록']] : []), ['office', '회사'], ['site', '현장']]
  return (
    <Modal title="출퇴근" ok="닫기" hideCancel wide onClose={onClose} onSubmit={() => true}>
      {isManager && (
        <div className="cmt-tabs" role="tablist">
          {tabs.map(([k, n]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>
          ))}
        </div>
      )}
      {tab === 'me' && <Mine commute={commute} />}
      {tab === 'all' && isAdmin && <All profiles={profiles} />}
      {(tab === 'office' || tab === 'site') && <Places key={tab} kind={tab} isAdmin={isAdmin} />}
    </Modal>
  )
}

function Mine({ commute }) {
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const r = currentOf(commute.rows)
  const go = async (kind) => {
    setBusy(kind); setMsg(null)
    const x = await punch(kind)
    if (x.ok) await commute.load()
    setMsg(x); setBusy('')
  }
  const Btn = ({ kind, name, at, place, off }) => (
    <button type="button" className={`cmt-go ${kind}`} disabled={!!busy || off} onClick={() => go(kind)}>
      <b>{busy === kind ? '위치 확인 중…' : name}</b>
      <small>{at ? `${hm(at)} · ${place}` : '아직 안 눌렀어요'}</small>
    </button>
  )
  return (
    <>
      <p className="cmt-day">{fmt(r?.work_date || today())}</p>
      {desktop
        ? <p className="muted small" style={{ margin: 0 }}>출근·퇴근은 휴대폰 큐엠톡에서 눌러 주세요. PC는 정확한 위치를 알 수 없어요.</p>
        : <>
            <div className="cmt-btns">
              <Btn kind="in" name="출근" at={r?.in_at} place={r?.in_place} off={r?.work_date === today()} />
              <Btn kind="out" name="퇴근" at={r?.out_at} place={r?.out_place} />
            </div>
            <p className="muted small" style={{ margin: 0 }}>등록된 회사나 현장 200m 안에서만 돼요. 버튼을 누를 때 한 번만 위치를 확인하고, 좌표는 저장하지 않아요.</p>
          </>}
      {msg && <p className={`cmt-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}{!msg.ok && isIOSApp && /권한/.test(msg.text) && ' 아이폰 앱을 최신 버전으로 업데이트해야 할 수도 있어요.'}</p>}
      <h4 className="cmt-h">내 기록 (최근 2달)</h4>
      {commute.rows.length ? <Rows rows={commute.rows} /> : <p className="muted small">아직 기록이 없어요.</p>}
    </>
  )
}

function Rows({ rows, profiles }) {
  return (
    <div className="cmt-scroll">
      <table className="cmt-t">
        <thead><tr><th>날짜</th>{profiles && <th>이름</th>}<th>출근</th><th>퇴근</th><th>시간</th><th>비고</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{fmt(r.work_date)}</td>
              {profiles && <td><b>{profiles[r.user_id]?.name ?? ''}</b></td>}
              <td>{r.in_at ? hm(r.in_at) : '-'}<small>{r.in_place}</small></td>
              <td>{r.out_at ? hm(r.out_at) : '-'}<small>{r.out_place}</small></td>
              <td>{spanOf(r)}</td>
              <td>{noteOf(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// 관리자만: 달마다 전체 직원 기록과 CSV
function All({ profiles }) {
  const [m, setM] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const from = ds(m), to = ds(addDays(new Date(m.getFullYear(), m.getMonth() + 1, 1), -1))
  const label = `${m.getFullYear()}년 ${m.getMonth() + 1}월`
  useEffect(() => {
    let dead = false
    setRows(null); setErr('')
    loadRange(from, to).then((x) => !dead && setRows(x), (e) => !dead && setErr('기록을 불러오지 못했어요: ' + errText(e)))
    return () => { dead = true }
  }, [from, to])
  const move = (n) => setM(new Date(m.getFullYear(), m.getMonth() + n, 1))
  const year = m.getFullYear()
  const save = (data, type, name) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([data], { type }))
    a.download = name
    document.body.append(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  }
  const downCsv = () => save(toCsv(csvRows(rows, profiles)), 'text/csv;charset=utf-8', `출퇴근기록_${from.slice(0, 7)}.csv`)
  // 한 해를 한 파일로, 달마다 시트 하나
  const downXlsx = async () => {
    setBusy(true); setErr('')
    try {
      const all = await loadRange(`${year}-01-01`, `${year}-12-31`)
      if (all.length) save(await toXlsx(all, profiles), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `출퇴근기록_${year}년.xlsx`)
      else setErr(`${year}년 기록이 없어요.`)
    } catch (e) { setErr('엑셀 파일을 만들지 못했어요: ' + errText(e)) }
    setBusy(false)
  }
  return (
    <>
      <div className="cmt-bar">
        <button type="button" className="btn ghost" aria-label="지난달" onClick={() => move(-1)}>‹</button>
        <b>{label}</b>
        <button type="button" className="btn ghost" aria-label="다음 달" disabled={to >= today()} onClick={() => move(1)}>›</button>
        {!isNative && <span className="cmt-dl">
          <button type="button" className="btn ghost" disabled={!rows} onClick={downCsv} title={`${label} 기록만 CSV로`}>이달 CSV</button>
          <button type="button" className="btn" disabled={busy} onClick={downXlsx} title="달마다 시트를 나눈 엑셀 파일">{busy ? '만드는 중…' : `${year}년 엑셀`}</button>
        </span>}
      </div>
      {isNative && <p className="muted small" style={{ margin: 0 }}>엑셀·CSV 파일은 PC 큐엠톡에서 받을 수 있어요.</p>}
      {err && <p className="cmt-msg bad">{err}</p>}
      {!rows ? !err && <p className="muted small">불러오는 중…</p> : rows.length ? <Rows rows={rows} profiles={profiles} /> : <p className="muted small">{label} 기록이 없어요.</p>}
    </>
  )
}

// 회사(office)와 현장(site)을 따로 보고 추가한다
function Places({ kind, isAdmin }) {
  const what = kind === 'office' ? '회사' : '현장'
  const [list, setList] = useState(null)
  const [msg, setMsg] = useState(null)
  const [name, setName] = useState('')
  const [q, setQ] = useState('')
  const [found, setFound] = useState(null) // 주소 찾기 결과
  const [pos, setPos] = useState(null) // 고른 위치 { address, lat, lng, acc }
  const [busy, setBusy] = useState('')
  const [sure, setSure] = useState(null) // 지우기 한 번 더
  const [key, setKey] = useState(null)
  const bad = (text) => setMsg({ ok: false, text })
  const load = useCallback(() => loadPlaces().then((x) => setList(x.filter((p) => p.kind === kind)), (e) => bad('장소를 불러오지 못했어요: ' + errText(e))), [kind])
  useEffect(() => { load() }, [load])

  const search = async () => {
    if (q.trim().length < 2) return
    setBusy('find'); setMsg(null); setFound(null); setPos(null)
    const r = await findAddress(q.trim())
    setBusy('')
    if (r.error) { if (r.nokey && isAdmin) setKey((k) => k ?? ''); return bad(r.error) }
    if (r.list.length === 1) return setPos(r.list[0])
    setFound(r.list)
  }
  const here = async () => {
    setBusy('here'); setMsg(null); setFound(null)
    try {
      const p = await getLocation({ maximumAge: 0 })
      if (p.acc > 50) bad(`위치 오차가 ${Math.round(p.acc)}m로 커요. 밖으로 나가 다시 누르면 더 정확해요.`)
      setPos({ address: q.trim(), lat: p.lat, lng: p.lng, acc: p.acc })
    } catch (e) { bad(errText(e)) }
    setBusy('')
  }
  const add = async () => {
    setBusy('add'); setMsg(null)
    const n = name.trim()
    const { error } = await supabase.from('work_places').insert({ kind, name: n, address: pos.address || null, lat: +pos.lat.toFixed(6), lng: +pos.lng.toFixed(6) })
    setBusy('')
    if (error) return bad('저장하지 못했어요: ' + error.message)
    setName(''); setQ(''); setPos(null); setMsg({ ok: true, text: `${what} [${n}] 추가했어요.` }); load()
  }
  const del = async (x) => {
    if (sure !== x.id) return setSure(x.id)
    setBusy('del'); setSure(null); setMsg(null)
    const { data, error } = await supabase.from('work_places').delete().eq('id', x.id).select('id')
    setBusy('')
    if (error || !data?.length) return bad('지우지 못했어요' + (error ? ': ' + error.message : ''))
    setMsg({ ok: true, text: `${what} [${x.name}] 지웠어요. 지난 출퇴근 기록은 그대로 남아요.` }); load()
  }
  const saveKey = async () => {
    setBusy('key'); setMsg(null)
    const { error } = await supabase.rpc('set_kakao_key', { p_key: key })
    setBusy('')
    if (error) return bad(error.message)
    setKey(null); setMsg({ ok: true, text: '키를 저장했어요. 이제 주소로 찾을 수 있어요.' })
  }
  const enter = (fn) => (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!e.nativeEvent.isComposing) fn() } }
  return (
    <>
      <p className="muted small" style={{ margin: 0 }}>등록한 {what} 200m 안에서 출근·퇴근할 수 있어요.</p>
      {!list ? <p className="muted small">불러오는 중…</p> : (
        <ul className="cmt-places">
          {!list.length && <li className="muted small">아직 등록한 {what} 위치가 없어요. 아래에서 추가해 주세요.</li>}
          {list.map((x) => (
            <li key={x.id}>
              <span><b>{x.name}</b><small>{x.address || '지금 있는 곳으로 등록'} · 반경 {x.radius}m</small></span>
              <button type="button" className="btn ghost" onClick={() => openUrl(mapUrl(x))}>지도</button>
              <button type="button" className={`btn ${sure === x.id ? 'danger' : 'ghost'}`} disabled={!!busy} onClick={() => del(x)}>{sure === x.id ? '정말 삭제' : '삭제'}</button>
            </li>
          ))}
        </ul>
      )}
      <h4 className="cmt-h">{what} 추가</h4>
      <input className="f" aria-label={`${what} 이름`} maxLength={40} placeholder={kind === 'office' ? '이름 (예: 본사)' : '이름 (예: 합천 ○○교)'} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={enter(() => {})} />
      <div className="cmt-find">
        <input className="f" aria-label="주소" maxLength={100} placeholder="주소 (예: 인천 서해구 가좌로 54)" value={q} onChange={(e) => { setQ(e.target.value); setPos(null); setFound(null) }} onKeyDown={enter(search)} />
        <button type="button" className="btn ghost" disabled={!!busy || q.trim().length < 2} onClick={search}>{busy === 'find' ? '찾는 중…' : '주소 찾기'}</button>
      </div>
      {!desktop && <button type="button" className="btn ghost" disabled={!!busy} onClick={here}>{busy === 'here' ? '위치 확인 중…' : '주소가 없으면: 지금 있는 곳으로'}</button>}
      {found && (found.length
        ? <div className="cmt-found">{found.map((x) => <button key={`${x.address}${x.lat}`} type="button" onClick={() => { setPos(x); setFound(null) }}>{x.address}</button>)}</div>
        : <p className="muted small" style={{ margin: 0 }}>찾은 주소가 없어요. 도로명과 번호를 확인하거나, 현장에서 [지금 있는 곳으로]를 눌러 주세요.</p>)}
      {pos && (
        <div className="cmt-pos">
          <span><b>{pos.acc != null ? '지금 있는 곳' : pos.address}</b><small>{pos.lat.toFixed(5)}, {pos.lng.toFixed(5)}{pos.acc != null && ` · 오차 약 ${Math.round(pos.acc)}m`}</small></span>
          <button type="button" className="btn ghost" onClick={() => openUrl(mapUrl({ name: name.trim(), ...pos }))}>지도에서 확인</button>
          <button type="button" className="btn" disabled={!!busy || !name.trim()} onClick={add}>{name.trim() ? '추가' : '이름을 적어 주세요'}</button>
        </div>
      )}
      {msg && <p className={`cmt-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</p>}
      {isAdmin && (key == null
        ? <button type="button" className="link cmt-key" onClick={() => setKey('')}>카카오 지도 키 넣기</button>
        : <div className="cmt-find">
            <input className="f" type="password" autoComplete="off" aria-label="카카오 REST API 키" placeholder="카카오 REST API 키 붙여넣기" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={enter(saveKey)} />
            <button type="button" className="btn ghost" disabled={!!busy || !key.trim()} onClick={saveKey}>저장</button>
          </div>)}
    </>
  )
}
