import { useState } from 'react'
import { supabase } from './supabase.js'
import { DEPTS, nameToEmail } from './config.js'
import logo from './qm-logo-white.png'

export default function Login() {
  const [mode, setMode] = useState('in')
  const [name, setName] = useState(() => { try { return localStorage.getItem('qm-name') || '' } catch { return '' } })
  const [dept, setDept] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setMsg('')
    const n = name.trim()
    if (mode === 'up') {
      if (!dept) return setMsg('부서를 골라 주세요.')
      if (pw !== pw2) return setMsg('비밀번호 두 개가 서로 달라요.')
    }
    setBusy(true)
    const email = nameToEmail(n)
    let r
    if (mode === 'in') {
      r = await supabase.auth.signInWithPassword({ email, password: pw })
    } else {
      const d = DEPTS.find((x) => x.name === dept)
      r = await supabase.auth.signUp({ email, password: pw, options: { data: { name: n, dept: d.name } } })
      if (!r.error) {
        if (!r.data.session) r = await supabase.auth.signInWithPassword({ email, password: pw })
        const uid = r.data?.user?.id
        if (uid) await supabase.from('profiles').update({ name: n, color: d.color }).eq('id', uid)
      }
    }
    setBusy(false)
    if (r.error) {
      const m = r.error.message
      if (m === 'Invalid login credentials') return setMsg('이름 또는 비밀번호가 맞지 않아요. 처음이면 아래 "처음이에요"를 눌러 가입하세요.')
      if (/already registered|already exists/i.test(m)) return setMsg('같은 이름이 이미 있어요. 이름 뒤에 구분을 붙여 주세요 (예: 김철수B).')
      if (/at least 6|Password should/i.test(m)) return setMsg('비밀번호는 6자 이상으로 해 주세요.')
      return setMsg(m)
    }
    try { localStorage.setItem('qm-name', n) } catch {}
  }

  const up = mode === 'up'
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
        <label>비밀번호<input id="l-pw" className="f" type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} autoComplete={up ? 'new-password' : 'current-password'} /></label>
        {up && <label>비밀번호 확인<input id="l-pw2" className="f" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required minLength={6} autoComplete="new-password" /></label>}
        {msg && <p className="note">{msg}</p>}
        <button className="btn" disabled={busy}>{busy ? '잠시만요…' : up ? '가입하고 시작하기' : '로그인'}</button>
        <button type="button" className="link" onClick={() => { setMode(up ? 'in' : 'up'); setMsg('') }}>
          {up ? '이미 가입했어요. 로그인하기' : '처음이에요. 가입하기'}
        </button>
      </form>
    </div>
  )
}
