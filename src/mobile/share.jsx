// 다른 앱에서 '공유 → 큐엠톡' 으로 받은 사진·파일·글을 보낼 방 고르기
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase.js'
import { uploadFile, sizeText } from '../files.js'
import { shrinkImage } from './media.js'

export function ShareSheet({ share, me, rooms, roomName, isManager, onClose, onDone }) {
  const [text, setText] = useState(share.text || '')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const thumbs = useMemo(() => share.files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null)), [share])
  useEffect(() => () => thumbs.forEach((u) => u && URL.revokeObjectURL(u)), [thumbs])
  const list = rooms
    .filter((r) => r.type !== 'notice' || isManager)
    .filter((r) => !q || roomName(r).includes(q))
  const send = async (r) => {
    setErr('')
    try {
      let n = 0
      for (let f of share.files) {
        setBusy(`보내는 중… ${++n}/${share.files.length}`)
        f = await shrinkImage(f)
        const meta = await uploadFile(f, me.id)
        const { error } = await supabase.from('messages').insert({ room_id: r.id, user_id: me.id, ...meta })
        if (error) throw error
      }
      if (text.trim()) {
        const { error } = await supabase.from('messages').insert({ room_id: r.id, user_id: me.id, body: text.trim() })
        if (error) throw error
      }
      onDone(r.id)
    } catch (e) {
      setErr('보내지 못했어요: ' + (e.message || e)); setBusy('')
    }
  }
  return (
    <div className="sheet-bg" onClick={() => !busy && onClose()}>
      <div className="sheet mshare" onClick={(e) => e.stopPropagation()}>
        <b className="sh-t">큐엠톡으로 보내기</b>
        {share.files.length > 0 && (
          <div className="shf">
            {share.files.map((f, i) => thumbs[i]
              ? <img key={i} src={thumbs[i]} alt={f.name} />
              : <span key={i} className="fi">📎 {f.name}<small>{sizeText(f.size)}</small></span>)}
          </div>
        )}
        <textarea rows={2} placeholder={share.files.length ? '함께 보낼 말 (선택)' : '보낼 글'} value={text} onChange={(e) => setText(e.target.value)} />
        <input className="shq" placeholder="방 이름 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
        {err && <p className="err-s">{err}</p>}
        <div className="shr">
          {busy ? <p className="pad muted">{busy}</p> : list.map((r) => (
            <button key={r.id} onClick={() => send(r)}><span className="nm">{roomName(r)}</span><small>{{ notice: '공지', dm: '1:1', open: '전체', project: '채팅방' }[r.type] || ''}</small></button>
          ))}
        </div>
        <button className="cl" onClick={onClose} disabled={!!busy}>취소</button>
      </div>
    </div>
  )
}
