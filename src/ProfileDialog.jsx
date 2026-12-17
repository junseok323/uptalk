import { useState } from 'react'
import { uploadAvatar, removeAvatar } from './avatar.js'
import { Modal } from './Dialogs.jsx'
import Avatar from './Avatar.jsx'
import { deptOf } from './config.js'
import { AdminTag } from './AdminDialog.jsx'
import { supabase } from './supabase.js'

export default function ProfileDialog({ me, profile, isAdmin, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [preview, setPreview] = useState(profile)
  const [phone, setPhone] = useState(profile?.phone || '')
  const [phoneMsg, setPhoneMsg] = useState('')

  // 내 전화번호 (폰 앱에서 프로필을 길게 누르면 이 번호로 전화)
  const savePhone = async () => {
    const v = phone.replace(/[^0-9+-]/g, '')
    setPhoneMsg('')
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
    </Modal>
  )
}
