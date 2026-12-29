import { useState } from 'react'
import { supabase } from './supabase.js'
import { unregisterPush } from './platform.js'
import logo from './qm-logo-white.png'

// 비밀번호 바꾸기 (026_change_password.sql). 임시 비밀번호로 로그인한 뒤의 화면과 내 프로필이 같이 쓴다
const SAY = {
  wrong: '지금 비밀번호가 맞지 않아요.',
  many: '여러 번 틀렸어요. 10분 뒤에 다시 해 주세요.',
  short: '새 비밀번호는 6자 이상으로 해 주세요.',
  long: '새 비밀번호가 너무 길어요. 조금 줄여 주세요.',
  same: '지금과 다른 비밀번호로 정해 주세요.'
}
async function changePassword(cur, pw, pw2) {
  if (pw.length < 6) return SAY.short
  if (pw !== pw2) return '새 비밀번호 두 개가 서로 달라요.'
  const { data, error } = await supabase.rpc('change_my_password', { p_current: cur, p_new: pw })
  if (error) return /change_my_password|schema cache/i.test(error.message) ? '아직 비밀번호를 바꿀 수 없어요. 관리자에게 말해 주세요.' : '바꾸지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'
  return data === 'ok' ? '' : SAY[data] || '바꾸지 못했어요. 다시 해 주세요.'
}

// 방금 로그인할 때 쓴 비밀번호. 바로 이어지는 화면에서 다시 묻지 않으려고 메모리에만 잠깐 둔다 (저장하지 않는다)
let justUsed = ''
export const rememberLogin = (pw) => { justUsed = pw }
export const freshLogin = () => !!justUsed
export const isTempPassword = async () => {
  const slow = new Promise((r) => setTimeout(() => r({ error: true }), 6000)) // 인터넷이 느려도 계속 붙잡지 않는다
  const { data, error } = await Promise.race([supabase.rpc('my_password_is_temp'), slow])
  if (error || data !== true) justUsed = ''
  return !error && data === true // 서버에 026 이 없거나 확인하지 못하면 막지 않는다
}

// 임시 비밀번호로 로그인했을 때: 새 비밀번호를 정해야 큐엠톡이 열린다
export default function TempPassword({ onDone }) {
  const [known] = useState(justUsed)
  const [ask, setAsk] = useState(!known) // 앱을 껐다 켰으면 임시 비밀번호를 다시 묻는다
  const [cur, setCur] = useState(known)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setMsg('')
    const m = await changePassword(cur, pw, pw2)
    setBusy(false)
    if (!m) { justUsed = ''; return onDone() }
    if (m === SAY.wrong) { setAsk(true); setCur('') }
    setMsg(m === SAY.wrong ? '임시 비밀번호가 맞지 않아요.' : m)
  }
  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <div className="brand lhead"><img src={logo} alt="QM Qualified Measurement" /></div>
        <h1>새 비밀번호를 정해 주세요</h1>
        <p className="lhelp">지금은 관리자가 정해 준 임시 비밀번호예요. 나만 아는 비밀번호로 바꾸면 큐엠톡이 열려요.</p>
        {ask && <label>임시 비밀번호<input id="np-cur" className="f" type="password" value={cur} onChange={(e) => setCur(e.target.value)} required autoComplete="current-password" /></label>}
        <label>새 비밀번호 (6자 이상)<input id="np-new" className="f" type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} autoComplete="new-password" /></label>
        <label>새 비밀번호 확인<input id="np-new2" className="f" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required minLength={6} autoComplete="new-password" /></label>
        {msg && <p className="note" role="alert">{msg}</p>}
        <button className="btn" disabled={busy}>{busy ? '잠시만요…' : '바꾸고 시작하기'}</button>
        <button type="button" className="link" onClick={() => { justUsed = ''; unregisterPush(supabase).finally(() => supabase.auth.signOut()) }}>로그아웃</button>
      </form>
    </div>
  )
}

// 내 프로필 안의 비밀번호 바꾸기 (프로필 창이 이미 form 이라 여기서는 form 을 쓰지 않는다)
export function MyPassword() {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ cur: '', pw: '', pw2: '' })
  const [msg, setMsg] = useState('')
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const close = () => { setOpen(false); setF({ cur: '', pw: '', pw2: '' }); setMsg('') }
  const save = async () => {
    if (busy) return
    if (!f.cur) return setMsg('지금 비밀번호를 적어 주세요.')
    setBusy(true); setMsg('')
    const m = await changePassword(f.cur, f.pw, f.pw2)
    setBusy(false)
    if (m) return setMsg(m)
    close(); setOk(true)
  }
  const field = (k, id, ac) => ({ id, className: 'f', type: 'password', autoComplete: ac, value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }), onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); save() } } })
  if (!open) return (
    <div className="mypw">
      <button type="button" className="btn ghost" onClick={() => { setOk(false); setOpen(true) }}>비밀번호 바꾸기</button>
      {ok && <small role="status">바꿨어요. 다음 로그인부터 새 비밀번호를 쓰세요.</small>}
    </div>
  )
  return (
    <div className="mypw open">
      <b>비밀번호 바꾸기</b>
      <label>지금 비밀번호<input {...field('cur', 'mp-cur', 'current-password')} /></label>
      <label>새 비밀번호 (6자 이상)<input {...field('pw', 'mp-new', 'new-password')} /></label>
      <label>새 비밀번호 확인<input {...field('pw2', 'mp-new2', 'new-password')} /></label>
      {msg && <p className="note" role="alert">{msg}</p>}
      <div className="pacts">
        <button type="button" className="btn" onClick={save} disabled={busy}>{busy ? '잠시만요…' : '바꾸기'}</button>
        <button type="button" className="btn ghost" onClick={close} disabled={busy}>취소</button>
      </div>
      <small className="muted">지금 비밀번호를 모르면 로그아웃한 뒤 [비밀번호를 잊었어요]를 눌러 주세요.</small>
    </div>
  )
}
