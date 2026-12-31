import { useEffect, useState } from 'react'
import { supabase, wasKicked, clearKicked } from './supabase.js'
import { DEPTS, nameToEmail } from './config.js'
import { requestReset } from './pwreq.js'
import { unregisterPush } from './platform.js'
import { rememberLogin } from './NewPassword.jsx'
import logo from './qm-logo-white.png'

// 휴대폰 번호: 숫자만 남겨 010-1234-5678 꼴로 맞춘다
export const fmtPhone = (v) => {
  const d = String(v || '').replace(/[^0-9]/g, '')
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`
  return d
}
export const okPhone = (v) => /^01[016789]\d{7,8}$/.test(String(v || '').replace(/[^0-9]/g, ''))

export default function Login() {
  const [mode, setMode] = useState('in') // in 로그인 | up 가입 | forgot 비밀번호 찾기
  const [sent, setSent] = useState(false)
  const [name, setName] = useState(() => { try { return localStorage.getItem('qm-name') || '' } catch { return '' } })
  const [dept, setDept] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [phone, setPhone] = useState('')
  const [msg, setMsg] = useState(() => (wasKicked() ? '비밀번호가 초기화돼서 로그아웃됐어요. 새 비밀번호로 로그인해 주세요.' : ''))
  useEffect(() => { clearKicked(); unregisterPush(supabase) }, []) // 로그아웃된 기기는 푸시 주소를 다시 올리지 않는다
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setMsg('')
    const n = name.trim()
    if (mode === 'forgot') {
      if (!n) return setMsg('이름을 적어 주세요.')
      setBusy(true)
      const m = await requestReset(n)
      setBusy(false); setMsg(m); setSent(!m)
      return
    }
    if (mode === 'up') {
      if (!dept) return setMsg('부서를 골라 주세요.')
      if (pw !== pw2) return setMsg('비밀번호 두 개가 서로 달라요.')
      if (!okPhone(phone)) return setMsg('휴대폰 번호를 확인해 주세요 (예: 010-1234-5678).')
    }
    setBusy(true)
    const email = nameToEmail(n)
    let r
    if (mode === 'in') {
      rememberLogin(pw)
      r = await supabase.auth.signInWithPassword({ email, password: pw })
    } else {
      const d = DEPTS.find((x) => x.name === dept)
      r = await supabase.auth.signUp({ email, password: pw, options: { data: { name: n, dept: d.name } } })
      if (!r.error) {
        if (!r.data.session) r = await supabase.auth.signInWithPassword({ email, password: pw })
        const uid = r.data?.user?.id
        if (uid) {
          await supabase.from('profiles').update({ name: n, color: d.color }).eq('id', uid)
          await supabase.from('profiles').update({ phone: fmtPhone(phone) }).eq('id', uid) // 전화번호는 따로 (칸이 없어도 가입은 되게)
        }
      }
    }
    setBusy(false)
    if (r.error) {
      rememberLogin('')
      const m = r.error.message
      if (m === 'Invalid login credentials') return setMsg('이름 또는 비밀번호가 맞지 않아요. 처음이면 아래 "처음이에요"를 눌러 가입하세요.')
      if (/already registered|already exists/i.test(m)) return setMsg('같은 이름이 이미 있어요. 이름 뒤에 구분을 붙여 주세요 (예: 김철수B).')
      if (/at least 6|Password should/i.test(m)) return setMsg('비밀번호는 6자 이상으로 해 주세요.')
      return setMsg(m)
    }
    try { localStorage.setItem('qm-name', n) } catch {}
  }

  const up = mode === 'up'
  const go = (m) => { setMode(m); setMsg(''); setSent(false) }
  if (mode === 'forgot') return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <div className="brand lhead"><img src={logo} alt="QM Qualified Measurement" /></div>
        <h1>비밀번호 찾기</h1>
        {sent ? <>
          <p className="lhelp" role="status"><b>요청을 받았어요.</b><br />{name.trim()} 이름으로 가입돼 있으면 관리자에게 알림이 가요. 관리자가 본인인지 확인한 뒤 새 비밀번호를 알려 드려요.</p>
          <p className="lhelp muted">급하거나 연락이 없으면 관리자에게 직접 말해 주세요.</p>
          <button type="button" className="btn" onClick={() => go('in')}>로그인 화면으로</button>
        </> : <>
          <p className="lhelp">가입한 이름을 적고 요청을 보내면 관리자가 새 비밀번호로 바꿔 드려요. 대화와 기록은 그대로예요.</p>
          <label>이름<input id="l-name" className="f" value={name} onChange={(e) => setName(e.target.value)} required maxLength={20} autoComplete="username" placeholder="홍길동" /></label>
          {msg && <p className="note">{msg}</p>}
          <button className="btn" disabled={busy}>{busy ? '잠시만요…' : '관리자에게 요청하기'}</button>
          <button type="button" className="link" onClick={() => go('in')}>로그인으로 돌아가기</button>
        </>}
      </form>
    </div>
  )
  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <div className="brand lhead"><img src={logo} alt="QM Qualified Measurement" /></div>
        <h1>{up ? '큐엠톡 가입' : '큐엠톡 로그인'}</h1>
        <label>이름<input id="l-name" className="f" value={name} onChange={(e) => setName(e.target.value)} required maxLength={20} autoComplete="username" placeholder="홍길동" /></label>
        {up && (
          <div>
            <span className="lbl">부서</span>
            <div className="depts" role="radiogroup" aria-label="부서">
              {DEPTS.map((d) => (
                <button type="button" key={d.name} role="radio" aria-checked={dept === d.name}
                  className={`dept ${dept === d.name ? 'on' : ''}`} onClick={() => setDept(d.name)}>
                  <i style={{ background: d.color }} />{d.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {up && <label>휴대폰 번호<input id="l-phone" className="f" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required maxLength={13} autoComplete="tel" placeholder="010-1234-5678" /></label>}
        <label>비밀번호<input id="l-pw" className="f" type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} autoComplete={up ? 'new-password' : 'current-password'} /></label>
        {up && <label>비밀번호 확인<input id="l-pw2" className="f" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required minLength={6} autoComplete="new-password" /></label>}
        {up && <p className="lhelp muted">관리자가 승인하면 쓸 수 있어요.</p>}
        {msg && <p className="note">{msg}</p>}
        <button className="btn" disabled={busy}>{busy ? '잠시만요…' : up ? '가입 신청하기' : '로그인'}</button>
        {!up && <button type="button" className="link" onClick={() => go('forgot')}>비밀번호를 잊었어요</button>}
        <button type="button" className="link" onClick={() => go(up ? 'in' : 'up')}>
          {up ? '이미 가입했어요. 로그인하기' : '처음이에요. 가입하기'}
        </button>
      </form>
    </div>
  )
}
