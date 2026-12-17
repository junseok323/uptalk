import { useState } from 'react'
import { uploadAvatar, removeAvatar } from './avatar.js'
import { Modal } from './Dialogs.jsx'
import Avatar from './Avatar.jsx'
import { deptOf } from './config.js'
import { AdminTag } from './AdminDialog.jsx'

export default function ProfileDialog({ me, profile, isAdmin, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [preview, setPreview] = useState(profile)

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
    </Modal>
  )
}
