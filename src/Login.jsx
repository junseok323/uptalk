import { useState } from 'react'
import { supabase } from './supabase.js'

export default function Login() {
  const [mode, setMode] = useState('in')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setMsg('')
    const r = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password: pw })
      : await supabase.auth.signUp({ email, password: pw, options: { data: { name: name.trim() } } })
    // 가입 직후 세션이 없으면 (이메일 자동 확인 상태) 바로 로그인 시도
    if (mode === 'up' && !r.error && !r.data.session) {
      const s = await supabase.auth.signInWithPassword({ email, password: pw })
      if (!s.error) { setBusy(false); return }
    }
    setBusy(false)
    if (r.error) return setMsg(r.error.message === 'Invalid login credentials' ? '이메일 또는 비밀번호가 맞지 않아요.' : r.error.message)
    if (mode === 'up' && !r.data.session) setMsg('가입 확인 메일을 보냈어요. 메일의 링크를 누른 뒤 로그인해 주세요.')
  }

  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <div className="brand"><span className="logo">톡</span>업무톡</div>
        <h1>{mode === 'in' ? '로그인' : '처음 오셨나요? 가입하기'}</h1>
        {mode === 'up' && <label>이름<input id="l-name" className="f" value={name} onChange={(e) => setName(e.target.value)} required placeholder="홍길동" /></label>}
        <label>회사 이메일<input id="l-email" className="f" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label>비밀번호<input id="l-pw" className="f" type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        {msg && <p className="note">{msg}</p>}
        <button className="btn" disabled={busy}>{busy ? '잠시만요…' : mode === 'in' ? '로그인' : '가입하기'}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg('') }}>
          {mode === 'in' ? '계정이 없으면 가입하기' : '이미 계정이 있으면 로그인'}
        </button>
      </form>
    </div>
  )
}
