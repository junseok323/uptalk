import { autoType } from './keypad.js'
import { useLang, setMyLang, apiKey } from './translate.js'
import { useEffect, useState } from 'react'
import { uploadAvatar, removeAvatar } from './avatar.js'
import { Modal } from './Dialogs.jsx'
import Avatar from './Avatar.jsx'
import { deptOf } from './config.js'
import { AdminTag } from './AdminDialog.jsx'
import { supabase } from './supabase.js'
import { fmtPhone, okPhone } from './Login.jsx'
import { MyPassword } from './NewPassword.jsx'

export default function ProfileDialog({ me, profile, isAdmin, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [preview, setPreview] = useState(profile)
  const [phone, setPhone] = useState(profile?.phone || '')
  const [phoneMsg, setPhoneMsg] = useState('')

  // 내 전화번호 (폰 앱에서 프로필을 길게 누르면 이 번호로 전화)
  const savePhone = async () => {
    setPhoneMsg('')
    if (phone.trim() && !okPhone(phone)) return setPhoneMsg('휴대폰 번호를 확인해 주세요 (예: 010-1234-5678).')
    const v = fmtPhone(phone)
    const { error } = await supabase.from('profiles').update({ phone: v || null }).eq('id', me.id)
    if (error) return setPhoneMsg(/phone/.test(error.message) ? '서버에 전화번호 칸이 아직 없어요. 관리자가 008 SQL 을 적용하면 저장돼요.' : '저장하지 못했어요: ' + error.message)
    setPhone(v); setPhoneMsg('저장했어요.'); onSaved()
  }

  const upload = async (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    setBusy(true); setMsg('')
    try {
      const url = await uploadAvatar(f, me.id)
      setPreview({ ...preview, avatar_url: url }); onSaved()
    } catch (err) {
      setMsg('사진을 올리지 못했어요: ' + (err.message || err))
    }
    setBusy(false)
  }
  const remove = async () => {
    setBusy(true)
    try { await removeAvatar(me.id) } catch (err) { setBusy(false); return setMsg(err.message) }
    setBusy(false)
    setPreview({ ...preview, avatar_url: null }); onSaved()
  }

  return (
    <Modal title="내 프로필" ok="닫기" onClose={onClose} onSubmit={() => true}>
      <div className="prof">
        <div className="big"><Avatar p={preview} /></div>
        <div>
          <b style={{ fontSize: 18 }}>{profile?.name}{isAdmin && <AdminTag />}</b>
          <p className="muted" style={{ margin: 0 }}>{deptOf(profile)?.name}</p>
        </div>
      </div>
      <div className="pacts">
        <label className="btn" style={{ color: 'var(--on-acc)' }}>
          {busy ? '올리는 중…' : '사진 바꾸기'}
          <input id="avatar-file" type="file" accept="image/*" hidden onChange={upload} disabled={busy} />
        </label>
        {preview?.avatar_url && <button type="button" className="btn ghost" onClick={remove} disabled={busy}>사진 지우기</button>}
      </div>
      {msg && <p className="note">{msg}</p>}
      <label>내 전화번호
        <div className="phonerow">
          <input id="my-phone" className="f" type="tel" inputMode="tel" placeholder="010-1234-5678" value={phone} maxLength={20}
            onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); savePhone() } }} />
          <button type="button" className="btn ghost" onClick={savePhone}>번호 저장</button>
        </div>
      </label>
      {phoneMsg && <p className="muted small" style={{ margin: 0 }}>{phoneMsg}</p>}
      <MyPassword />
      <LangPick />
    </Modal>
  )
}

// 번호가 없는 직원에게 로그인 뒤 한 번 묻는다. [나중에] 를 누르면 3일 뒤 다시 묻는다
export function PhoneAsk({ me, onClose, onSaved }) {
  const [phone, setPhone] = useState('')
  const [msg, setMsg] = useState('')
  const later = () => { try { localStorage.setItem('qm-phone-later', String(Date.now())) } catch {} onClose() }
  return (
    <Modal title="휴대폰 번호를 알려 주세요" ok="저장" onClose={later} onSubmit={() => {
      if (!okPhone(phone)) { setMsg('휴대폰 번호를 확인해 주세요 (예: 010-1234-5678).'); return false }
      supabase.from('profiles').update({ phone: fmtPhone(phone) }).eq('id', me.id).then(({ error }) => {
        if (error) { setMsg('저장하지 못했어요: ' + error.message); return }
        onSaved(); onClose()
      })
      return false
    }}>
      <p className="muted small" style={{ margin: 0 }}>동료가 휴대폰 앱에서 내 프로필을 길게 누르면 이 번호로 전화를 걸 수 있어요. 나중에 내 프로필에서 바꿀 수 있어요.</p>
      <input id="ask-phone" className="f" type="tel" inputMode="tel" autoFocus={autoType} placeholder="010-1234-5678" maxLength={13} value={phone} onChange={(e) => setPhone(e.target.value)} />
      {msg && <p className="note">{msg}</p>}
      <button type="button" className="link" onClick={later}>나중에 할게요</button>
    </Modal>
  )
}

// 화면 언어 (한국어 / 中文). 중국어로 바꾸면 화면 글자와 채팅이 자동 번역된다
export function LangPick() {
  const lang = useLang()
  const [hasKey, setHasKey] = useState(null)
  useEffect(() => { apiKey().then((k) => setHasKey(!!k)) }, [])
  return (
    <div className="langpick" data-notr>
      <span>화면 언어 · 语言</span>
      <div className="seg2">
        <button type="button" className={lang === 'ko' ? 'on' : ''} onClick={() => setMyLang('ko')}>한국어</button>
        <button type="button" className={lang === 'zh' ? 'on' : ''} onClick={() => setMyLang('zh')}>中文</button>
      </div>
      {hasKey === false && <small className="muted">번역 키가 아직 없어요. 관리자가 [가입자 관리]에서 넣으면 번역이 켜져요.</small>}
    </div>
  )
}
