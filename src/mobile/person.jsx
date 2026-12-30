import { autoType } from '../keypad.js'
import { useEffect, useState } from 'react'
import Avatar from '../Avatar.jsx'
import { deptOf } from '../config.js'
import { openUrl } from '../platform.js'
import { supabase } from '../supabase.js'

// 길게 눌러 연 창: 손을 뗄 때 생기는 클릭이 창 안 버튼(예: 문자 보내기)을 누르지 않게 처음 0.6초는 클릭을 막는다
export function GuardSheet({ className = 'sheet-bg', onClose, children }) {
  const [t0] = useState(() => Date.now())
  return (
    <div className={className} onClickCapture={(e) => { if (Date.now() - t0 < 600) { e.stopPropagation(); e.preventDefault() } }} onClick={onClose}>
      {children}
    </div>
  )
}

// 프로필 사각형을 길게 누르면 그 사람 카드 (전화·문자·1:1 대화)
export const openPerson = (id) => window.dispatchEvent(new CustomEvent('qm-person', { detail: id }))
export const personPress = (id) => ({
  onContextMenu: (e) => { e.preventDefault(); e.stopPropagation(); openPerson(id) }
})

// 전화번호는 profiles.phone (supabase/migrations/008_phone.sql). 저장한 값은 다시 불러오기 전까지 여기 들고 있는다
const local = {}
export const phoneOf = (p) => (p ? (p.id in local ? local[p.id] : p.phone) || '' : '')
const digits = (s) => s.replace(/[^\d+]/g, '')
export const fmtPhone = (s) => {
  const d = digits(s)
  if (/^02\d{7,8}$/.test(d)) return d.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3')
  if (/^0\d{9,10}$/.test(d)) return d.replace(/^(0\d{2})(\d{3,4})(\d{4})$/, '$1-$2-$3')
  return s
}

export async function savePhone(id, phone) {
  const v = fmtPhone(phone.trim())
  const { error } = await supabase.from('profiles').update({ phone: v || null }).eq('id', id)
  if (error) return /phone/.test(error.message) ? '서버에 전화번호 칸이 아직 없어요. 관리자에게 DB 설정(008_phone)을 부탁해 주세요.' : error.message
  local[id] = v
  return ''
}

export function PersonSheet({ me, profiles, onlineSet, onDm, onCall }) {
  const [id, setId] = useState(null)
  useEffect(() => {
    const h = (e) => setId(e.detail)
    window.addEventListener('qm-person', h)
    return () => window.removeEventListener('qm-person', h)
  }, [])
  const p = id && profiles[id]
  if (!p) return null
  const tel = phoneOf(p)
  const close = () => setId(null)
  return (
    <GuardSheet key={id} onClose={close}>
      <div className="sheet mperson" onClick={(e) => e.stopPropagation()}>
        <div className="sh-h"><Avatar p={p} online={onlineSet?.has(p.id)} /><b>{p.name}</b><small>{deptOf(p)?.name}</small></div>
        <p className="ph">{tel || '번호 없음'}{!tel && <small>{p.id === me.id ? '더보기 > 내 전화번호에서 넣을 수 있어요' : '본인이 더보기 > 내 전화번호에서 넣을 수 있어요'}</small>}</p>
        {tel && p.id !== me.id && <>
          <button className="call" onClick={() => { openUrl('tel:' + digits(tel)); close() }}>전화 걸기</button>
          <button onClick={() => { openUrl('sms:' + digits(tel)); close() }}>문자 보내기</button>
        </>}
        {p.id !== me.id && onCall && <button onClick={() => { onCall(p.id); close() }}>부르기 (사장실·회의실로 오라고 알리기)</button>}
        {p.id !== me.id && onDm && <button onClick={() => { onDm(p.id); close() }}>1:1 대화</button>}
        <button onClick={close}>닫기</button>
      </div>
    </GuardSheet>
  )
}

export function PhoneSheet({ me, profile, onClose }) {
  const [v, setV] = useState(phoneOf(profile))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet req" onClick={(e) => e.stopPropagation()} onSubmit={async (e) => {
        e.preventDefault(); setBusy(true)
        const m = await savePhone(me.id, v)
        setBusy(false)
        if (m) setErr(m); else onClose()
      }}>
        <b>내 전화번호</b>
        <small className="muted">동료가 내 프로필을 길게 누르면 바로 전화할 수 있어요.</small>
        <input className="f" type="tel" inputMode="tel" autoFocus={autoType} value={v} onChange={(e) => setV(e.target.value)} placeholder="010-1234-5678" />
        {err && <p className="err-t">{err}</p>}
        <div className="acts"><button type="button" className="btn ghost" onClick={onClose}>취소</button><button className="btn" disabled={busy}>저장</button></div>
      </form>
    </div>
  )
}
