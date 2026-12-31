import { autoType } from './keypad.js'
import { apiKey, saveApiKey } from './translate.js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase.js'
import { Modal } from './Dialogs.jsx'
import Avatar from './Avatar.jsx'
import { DEPTS, deptOf } from './config.js'
import { tempPassword } from './pwreq.js'
import { hm, ds, today } from './util.js'
import { registerPush } from './platform.js'

// 관리자 표시 (이름 옆)
export const AdminTag = () => <span className="admtag">관리자</span>

const day = (t) => {
  if (!t) return '없음'
  const d = new Date(t)
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`
}
const ago = (t) => {
  if (!t) return '로그인 기록 없음'
  const m = (Date.now() - new Date(t)) / 60000
  if (m < 60) return '방금 로그인'
  if (m < 1440) return `${Math.floor(m / 60)}시간 전 로그인`
  if (m < 1440 * 30) return `${Math.floor(m / 1440)}일 전 로그인`
  return `${day(t)} 로그인`
}
const FILTERS = [['all', '전체'], ['nodept', '부서 없음'], ['banned', '정지'], ['admin', '관리자']]
const MSG = (e) => {
  const m = e?.message || String(e)
  if (/admin_users|function .* does not exist|schema cache/i.test(m)) return '서버에 관리자 설정(007)이 아직 없어요. Supabase SQL Editor 에서 007_admin.sql 을 실행해 주세요.'
  return m
}

// 가입자 목록과 관리 (PC·휴대폰 같은 화면)
// requests: 처리 안 된 비밀번호 찾기 요청 (pwreq.js)
// signups: 가입 승인을 기다리는 사람 (approval.jsx)
export default function AdminDialog({ me, requests = [], signups = [], onClose, onChanged }) {
  const [all, setAll] = useState(null)
  const [err, setErr] = useState('')
  const [joinDept, setJoinDept] = useState({}) // 승인할 때 고친 부서: { 사람 id: color }
  const [joinNo, setJoinNo] = useState('') // [거절]을 한 번 누른 사람 id
  const [joinNote, setJoinNote] = useState('')
  const [note, setNote] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(null) // 펼친 사람 id
  const [edit, setEdit] = useState({}) // { name, color }
  const [pw, setPw] = useState(null) // 비밀번호 초기화 입력 중이면 문자열
  const [sure, setSure] = useState('') // 'ban' | 'del' 한 번 더 누르기
  const [busy, setBusy] = useState(false)
  const [reqPw, setReqPw] = useState(null) // 요청 줄에서 초기화 중: { id, pw }
  const [reqNote, setReqNote] = useState('')

  const load = useCallback(async () => {
    const [{ data, error }, ph] = await Promise.all([
      supabase.rpc('admin_users'),
      supabase.from('profiles').select('id,phone') // 전화번호(008). 서버에 없으면 번호 칸을 숨긴다
    ])
    if (error) return setErr(MSG(error))
    const phones = ph.error ? null : Object.fromEntries((ph.data || []).map((x) => [x.id, x.phone || '']))
    setErr(''); setAll((data || []).map((u) => ({ ...u, phone: phones ? phones[u.id] ?? '' : null })))
  }, [])
  useEffect(() => { load() }, [load])

  // 승인을 기다리는 사람은 위쪽 승인 칸에만 보인다
  const list = useMemo(() => all && all.filter((u) => !signups.some((x) => x.id === u.id)), [all, signups])
  const shown = useMemo(() => {
    const s = q.trim()
    return (list || []).filter((u) => (!s || u.name.includes(s) || (deptOf(u)?.name || '').includes(s)) &&
      (filter === 'all' || (filter === 'nodept' && !deptOf(u)) || (filter === 'banned' && u.banned) || (filter === 'admin' && u.is_admin)))
  }, [list, q, filter])
  const count = (f) => (list || []).filter((u) => (f === 'nodept' ? !deptOf(u) : f === 'banned' ? u.banned : f === 'admin' ? u.is_admin : true)).length

  const toggle = (u) => {
    setPw(null); setSure(''); setNote('')
    if (open === u.id) return setOpen(null)
    setOpen(u.id); setEdit({ name: u.name, color: deptOf(u)?.color || '', phone: u.phone ?? '' })
  }
  const run = async (fn, args, done, more) => {
    setBusy(true); setNote('')
    let { error } = fn ? await supabase.rpc(fn, args) : {}
    if (!error && more) ({ error } = await supabase.rpc(...more))
    setBusy(false); setSure('')
    if (error) return setNote(MSG(error))
    if (fn === 'admin_reset_password' && args.uid === me.id) registerPush(supabase, me.id) // 내 것을 바꾸면 이 기기의 알림 주소도 지워지므로 다시 올린다
    setNote(done); await load(); onChanged?.()
  }
  const runReq = async (fn, args, done) => {
    setBusy(true); setReqNote('')
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) return setReqNote(MSG(error))
    setReqPw(null); setReqNote(done); onChanged?.()
  }
  const runJoin = async (fn, args, done) => {
    setBusy(true); setJoinNote('')
    const { error } = await supabase.rpc(fn, args)
    setBusy(false); setJoinNo('')
    setJoinNote(error ? MSG(error) : done)
    onChanged?.(); load() // 다른 관리자가 먼저 처리했을 때도 목록을 맞춘다
  }
  const noEnter = (e) => { if (e.key === 'Enter') e.preventDefault() }

  return (
    <Modal title="가입자 관리" ok="닫기" hideCancel wide onClose={onClose} onSubmit={() => true}>
      {(signups.length > 0 || joinNote) && (
        <section className="pwreqs" aria-label="가입 승인 요청">
          {signups.length > 0 && <>
            <b>가입 승인 요청 {signups.length}건</b>
            <small className="muted">우리 회사 직원이 맞는지, 부서가 맞는지 보고 승인해 주세요. 승인 전에는 대화와 직원 정보를 볼 수 없어요.</small>
          </>}
          {signups.map((s) => {
            const color = joinDept[s.id] ?? deptOf(s)?.color ?? ''
            const at = new Date(s.created_at)
            return (
              <div key={s.id} className="pwreq">
                <span className="adm-who">
                  <b>{s.name}</b>
                  <small>{s.phone ? <a href={`tel:${s.phone}`}>{s.phone}</a> : '등록된 번호 없음'} · {ds(at) === today() ? '오늘' : day(at)} {hm(at)} 가입</small>
                </span>
                <span className="adm-pw">
                  <select className="f" aria-label={`${s.name}님 부서`} value={color} onChange={(e) => setJoinDept({ ...joinDept, [s.id]: e.target.value })}>
                    {!color && <option value="">부서 고르기</option>}
                    {DEPTS.map((x) => <option key={x.color} value={x.color}>{x.name}</option>)}
                  </select>
                  <button type="button" className="btn" disabled={busy || !color}
                    onClick={() => runJoin('admin_approve_signup', { uid: s.id, new_color: color }, `${s.name}님 가입을 승인했어요. 이제 큐엠톡을 쓸 수 있어요.`)}>승인</button>
                  <button type="button" className="btn ghost" disabled={busy}
                    onClick={() => (joinNo === s.id ? runJoin('admin_reject_signup', { uid: s.id }, `${s.name}님 가입을 거절했어요.`) : setJoinNo(s.id))}>
                    {joinNo === s.id ? '정말 거절하기' : '거절'}</button>
                </span>
              </div>
            )
          })}
          {joinNote && <p className="reqnote" role="status">{joinNote}</p>}
        </section>
      )}
      {(requests.length > 0 || reqNote) && (
        <section className="pwreqs" aria-label="비밀번호 찾기 요청">
          {requests.length > 0 && <>
            <b>비밀번호 찾기 요청 {requests.length}건</b>
            <small className="muted">등록된 번호로 전화하거나 직접 만나서 본인인지 확인한 뒤 바꿔 주세요.</small>
          </>}
          {requests.map((r) => {
            const u = (all || []).find((x) => x.id === r.user_id)
            const name = u?.name ?? '…'
            const on = reqPw?.id === r.id
            const at = new Date(r.created_at)
            return (
              <div key={r.id} className="pwreq">
                <span className="adm-who">
                  <b>{name}</b>
                  <small>{deptOf(u)?.name || '부서 없음'} · {u?.phone ? <a href={`tel:${u.phone}`}>{u.phone}</a> : '등록된 번호 없음'} · {ds(at) === today() ? '오늘' : day(at)} {hm(at)}</small>
                </span>
                {on
                  ? <span className="adm-pw">
                      <input className="f" aria-label={`${name}님 새 비밀번호`} placeholder="새 비밀번호 (6자 이상)" value={reqPw.pw} onChange={(e) => setReqPw({ id: r.id, pw: e.target.value })} onKeyDown={noEnter} />
                      <button type="button" className="btn" disabled={busy || reqPw.pw.length < 6}
                        onClick={() => runReq('admin_reset_password', { uid: r.user_id, new_password: reqPw.pw }, `${name}님 비밀번호를 "${reqPw.pw}" 로 바꿨어요. 로그인돼 있던 기기는 모두 로그아웃돼요. 본인에게 알려 주세요. 다시 로그인하면 새 비밀번호를 직접 정하게 돼요.`)}>바꾸기</button>
                      <button type="button" className="btn ghost" onClick={() => setReqPw(null)}>취소</button>
                    </span>
                  : <span className="adm-pw">
                      <button type="button" className="btn" disabled={busy || !u} onClick={() => { setReqNote(''); setReqPw({ id: r.id, pw: tempPassword() }) }}>비밀번호 초기화</button>
                      <button type="button" className="btn ghost" disabled={busy} onClick={() => runReq('admin_dismiss_password_request', { rid: r.id }, `${name}님 요청을 지웠어요. 비밀번호는 그대로예요.`)}>요청 지우기</button>
                    </span>}
              </div>
            )
          })}
          {reqNote && <p className="reqnote" role="status">{reqNote}</p>}
        </section>
      )}
      <TrKey />
      {err ? <p className="note">{err}</p> : <>
        <input className="f" type="search" placeholder="이름이나 부서로 찾기" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
        <div className="chips">
          {FILTERS.map(([k, t]) => (
            <button type="button" key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
              {t} {list ? count(k) : ''}
            </button>
          ))}
        </div>
        {!list ? <p className="muted">불러오는 중…</p> : shown.length === 0 ? <p className="muted">해당하는 가입자가 없어요.</p> : (
          <ul className="adm">
            {shown.map((u) => {
              const d = deptOf(u)
              const isOpen = open === u.id
              const self = u.id === me.id
              return (
                <li key={u.id} className={`${isOpen ? 'open' : ''} ${u.banned ? 'ban' : ''}`}>
                  <button type="button" className="adm-row" onClick={() => toggle(u)} aria-expanded={isOpen}>
                    <Avatar p={u} />
                    <span className="adm-who">
                      <b>{u.name}{self && ' (나)'}{u.is_admin && <AdminTag />}{u.banned && <span className="bantag">정지</span>}</b>
                      <small>{d?.name || '부서 없음'}{u.phone ? ` · ${u.phone}` : ''} · 가입 {day(u.created_at)} · {ago(u.last_sign_in_at)}</small>
                    </span>
                  </button>
                  {isOpen && (
                    <div className="adm-edit">
                      <div className="row">
                        <label>표시 이름<input className="f" maxLength={20} value={edit.name}
                          onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} /></label>
                        <label>부서<select className="f" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })}>
                          {!d && <option value="">부서 없음</option>}
                          {DEPTS.map((x) => <option key={x.color} value={x.color}>{x.name}</option>)}
                        </select></label>
                      </div>
                      {u.phone != null && <label>전화번호<input className="f" type="tel" inputMode="tel" maxLength={20} placeholder="010-0000-0000" value={edit.phone}
                        onChange={(e) => setEdit({ ...edit, phone: e.target.value })}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} /></label>}
                      <small className="muted">이름을 바꿔도 로그인할 때 쓰는 이름은 그대로예요.</small>
                      <div className="adm-acts">
                        {(() => {
                          const prof = edit.name.trim() !== u.name || (edit.color || null) !== (d?.color || null)
                          const phone = u.phone != null && edit.phone.trim() !== u.phone
                          return <button type="button" className="btn" disabled={busy || !edit.name.trim() || (!prof && !phone)}
                            onClick={() => run(prof ? 'admin_set_profile' : null, { uid: u.id, new_name: edit.name.trim(), new_color: edit.color || null },
                              `${edit.name.trim()}님 정보를 바꿨어요.`, phone ? ['admin_set_phone', { uid: u.id, new_phone: edit.phone.trim() }] : null)}>저장</button>
                        })()}
                        {pw == null
                          ? <button type="button" className="btn ghost" disabled={busy} onClick={() => setPw('')}>비밀번호 초기화</button>
                          : <span className="adm-pw">
                              <input className="f" autoFocus={autoType} placeholder="새 비밀번호 (6자 이상)" value={pw} onChange={(e) => setPw(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
                              <button type="button" className="btn" disabled={busy || pw.length < 6}
                                onClick={() => { const p = pw; setPw(null); run('admin_reset_password', { uid: u.id, new_password: p }, `${u.name}님 비밀번호를 "${p}" 로 바꿨어요. 로그인돼 있던 기기는 모두 로그아웃돼요. 본인에게 알려 주세요. 다시 로그인하면 새 비밀번호를 직접 정하게 돼요.`) }}>바꾸기</button>
                              <button type="button" className="btn ghost" onClick={() => setPw(null)}>취소</button>
                            </span>}
                        {!self && <button type="button" className="btn ghost" disabled={busy}
                          onClick={() => run('admin_set_admin', { uid: u.id, make: !u.is_admin }, u.is_admin ? `${u.name}님 관리자를 해제했어요.` : `${u.name}님을 관리자로 지정했어요.`)}>
                          {u.is_admin ? '관리자 해제' : '관리자로 지정'}</button>}
                        {!self && (u.banned
                          ? <button type="button" className="btn ghost" disabled={busy} onClick={() => run('admin_set_banned', { uid: u.id, ban: false }, `${u.name}님 정지를 풀었어요.`)}>정지 해제</button>
                          : <button type="button" className="btn ghost" disabled={busy}
                              onClick={() => (sure === 'ban' ? run('admin_set_banned', { uid: u.id, ban: true }, `${u.name}님을 정지했어요. 이제 로그인할 수 없어요.`) : setSure('ban'))}>
                              {sure === 'ban' ? '정말 정지하기' : '사용 정지'}</button>)}
                        {!self && <button type="button" className="btn danger" disabled={busy}
                          onClick={() => (sure === 'del' ? run('admin_delete_user', { uid: u.id }, `${u.name}님 계정을 삭제했어요.`).then(() => setOpen(null)) : setSure('del'))}>
                          {sure === 'del' ? '삭제 확인 (메시지도 지워져요)' : '계정 삭제'}</button>}
                      </div>
                      {sure === 'ban' && <small className="muted">정지하면 로그인할 수 없고, 쓴 대화와 일정은 그대로 남아요. 언제든 풀 수 있어요.</small>}
                      {sure === 'del' && <small className="note">삭제하면 이 사람이 쓴 메시지까지 모두 지워지고 되돌릴 수 없어요. 보통은 사용 정지를 쓰세요.</small>}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {note && <p className="note" role="status">{note}</p>}
      </>}
    </Modal>
  )
}

// 구글 번역 API 키 (중국어 자동 번역용). 서버 app_settings 에 저장 (016)
function TrKey() {
  const [has, setHas] = useState(null)
  const [v, setV] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { apiKey(true).then((k) => setHas(!!k)) }, [])
  const save = async () => {
    const e = await saveApiKey(v)
    if (e) return setMsg(e.code === '42P01' || /app_settings/.test(e.message) ? '서버에 설정 표가 아직 없어요. 016 SQL 을 먼저 실행해 주세요.' : '저장하지 못했어요: ' + e.message)
    setV(''); setHas(!!v.trim()); setMsg(v.trim() ? '저장했어요. 이제 번역이 켜져요.' : '키를 지웠어요.')
  }
  return (
    <div className="trkey">
      <b>중국어 자동 번역 (구글 번역 API 키)</b> <span className="muted small">{has === null ? '' : has ? '· 넣어져 있음' : '· 없음'}</span>
      <div className="phonerow">
        <input className="f" type="password" autoComplete="off" placeholder={has ? '바꾸려면 새 키를 붙여넣기' : 'AIza… 로 시작하는 키를 붙여넣기'} value={v} onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } }} />
        <button type="button" className="btn ghost" onClick={save} disabled={!v.trim() && !has}>{v.trim() ? '저장' : '지우기'}</button>
      </div>
      {msg && <p className="muted small" style={{ margin: 0 }}>{msg}</p>}
    </div>
  )
}
