// 가입 승인 (030_signup_approval.sql): 가입한 사람은 관리자가 승인할 때까지 기다리는 화면만 본다
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { SOLO } from './util.js'
import { notify, unregisterPush } from './platform.js'
import logo from './qm-logo-white.png'

// 마지막으로 확인한 상태를 기기에 적어 둔다: 직원은 켤 때마다 기다리지 않고, 인터넷이 없어도 앱이 열린다
const KEY = 'qm-approval'
const saved = (uid) => { try { const [u, s] = (localStorage.getItem(KEY) || '').split(':'); return u === uid ? s : '' } catch { return '' } }
const save = (uid, s) => { try { localStorage.setItem(KEY, `${uid}:${s}`) } catch { /* 무시 */ } }

// 'ok' | 'wait' | 'none'. 확인하지 못하면 ''
async function ask() {
  const slow = new Promise((r) => setTimeout(() => r({ error: true }), 6000))
  const { data, error } = await Promise.race([supabase.rpc('my_approval'), slow])
  return error || !['ok', 'wait', 'none'].includes(data) ? '' : data
}

// 내 승인 상태. undefined = 확인 중.
// 확인하지 못하면(인터넷 없음, 서버에 030 이 없음) 마지막으로 안 상태, 그것도 없으면 연다. 막는 일은 서버가 한다
export function useApproval(uid) {
  const [st, setSt] = useState({})
  const now = !uid ? undefined : SOLO ? 'ok' : st.uid === uid ? st.s : saved(uid) === 'ok' ? 'ok' : undefined
  const check = useCallback(async () => {
    if (!uid || SOLO) return
    const s = await ask()
    if (s) save(uid, s)
    setSt((x) => ({ uid, s: s || (x.uid === uid && x.s) || saved(uid) || 'ok' }))
  }, [uid])
  useEffect(() => { check() }, [check])
  // 기다리는 동안에는 15초마다, 그리고 앱으로 돌아올 때마다 다시 본다
  useEffect(() => {
    if (now !== 'wait') return
    const i = setInterval(check, 15000)
    const back = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', back)
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', back) }
  }, [now, check])
  return [now, check]
}

export function Waiting({ gone, name, onCheck }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const again = async () => { setBusy(true); setMsg(''); await onCheck(); setBusy(false); setMsg('아직 승인 전이에요. 승인되면 이 화면이 저절로 바뀌어요.') }
  const out = () => unregisterPush(supabase).finally(() => supabase.auth.signOut())
  return (
    <div className="center">
      <div className="card login">
        <div className="brand lhead"><img src={logo} alt="QM Qualified Measurement" /></div>
        {gone ? <>
          <h1>가입이 승인되지 않았어요</h1>
          <p className="lhelp">관리자가 가입을 거절했거나 계정을 지웠어요. 우리 회사 직원이면 관리자에게 말한 뒤 다시 가입해 주세요.</p>
          <button type="button" className="btn" onClick={out}>로그인 화면으로</button>
        </> : <>
          <h1>관리자 승인을 기다리고 있어요</h1>
          <p className="lhelp" role="status">{name ? `${name}님, ` : ''}가입 신청을 받았어요. 관리자가 승인하면 큐엠톡이 바로 열려요.</p>
          <p className="lhelp muted">앱을 닫아도 괜찮아요. 급하면 관리자에게 직접 말해 주세요.</p>
          {msg && <p className="note" role="status">{msg}</p>}
          <button type="button" className="btn" onClick={again} disabled={busy}>{busy ? '확인하는 중…' : '승인됐는지 확인하기'}</button>
          <button type="button" className="link" onClick={out}>로그아웃</button>
        </>}
      </div>
    </div>
  )
}

// 관리자: 승인을 기다리는 사람들 [{ id, name, color, phone, created_at }] 과 다시 불러오기
export function useSignups(isAdmin) {
  const [list, setList] = useState([])
  const told = useRef(new Set())
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('pending_signups')
    if (Array.isArray(data)) setList(data) // 서버에 030 이 없으면 빈 목록 그대로
    return data || []
  }, [])
  useEffect(() => {
    if (!isAdmin || SOLO) { setList([]); return }
    load()
    let late
    const ch = supabase.channel('signups')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'approvals' }, async ({ new: r }) => {
        const who = (await load()).find((x) => x.id === r.user_id)
        clearTimeout(late); late = setTimeout(load, 4000) // 부서와 번호는 가입 바로 뒤에 따로 저장된다
        if (!who || told.current.has(who.id)) return
        told.current.add(who.id)
        notify({ title: '가입 승인 요청', body: `${who.name}님이 가입했어요. [가입자 관리]에서 승인해 주세요.`, msgId: `join-${who.id}`, initial: '!' })
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'approvals' }, load)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'approvals' }, load)
      .subscribe((s) => { if (s === 'SUBSCRIBED') load() })
    const back = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', back)
    return () => { clearTimeout(late); document.removeEventListener('visibilitychange', back); supabase.removeChannel(ch) }
  }, [isAdmin, load])
  return [list, load]
}
