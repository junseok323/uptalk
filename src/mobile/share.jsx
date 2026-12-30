// 다른 앱에서 '공유 → 큐엠톡' 으로 받은 사진·파일·글을 보낼 방 고르기
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabase.js'
import { uploadFile, sizeText } from '../files.js'
import { originalImage } from './media.js'
import { CapApp, isAndroid, isIOSApp, notify } from '../platform.js'

// 여러 장을 3개씩 동시에 원본으로 올린 뒤, 고른 순서대로 메시지를 넣는다. 실패하면 알림
async function sendInBackground({ files, text, room, me, label }) {
  const metas = new Array(files.length)
  let next = 0, failed = 0
  const worker = async () => {
    while (next < files.length) {
      const i = next++
      try { metas[i] = await uploadFile(await originalImage(files[i]), me.id) } catch { failed++ }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  for (const meta of metas) {
    if (!meta) continue
    const { error } = await supabase.from('messages').insert({ room_id: room.id, user_id: me.id, ...meta })
    if (error) failed++
  }
  if (text) {
    const { error } = await supabase.from('messages').insert({ room_id: room.id, user_id: me.id, body: text })
    if (error) failed++
  }
  if (failed) notify({ title: '큐엠톡', body: `${label}에 ${failed}개를 보내지 못했어요. 다시 공유해 주세요.`, roomId: room.id })
}

export function ShareSheet({ share, me, rooms, roomName, isManager, onClose, onDone }) {
  // <dialog> 라서 파일 보기나 업무 창이 떠 있어도 그 위에 뜬다
  const dlg = useRef(null)
  useEffect(() => {
    dlg.current.querySelector('.mshare').setAttribute('autofocus', '') // 글칸에 커서가 가서 자판이 올라오지 않게
    dlg.current.showModal()
  }, [])
  const [text, setText] = useState(share.text || '')
  const [q, setQ] = useState('')
  const [stay, setStay] = useState(false) // 보낸 뒤 보던 앱으로 돌아갈지. 공유할 때마다 기본은 큐엠톡
  const thumbs = useMemo(() => share.files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null)), [share])
  useEffect(() => () => thumbs.forEach((u) => u && URL.revokeObjectURL(u)), [thumbs])
  const list = rooms
    .filter((r) => r.type !== 'notice' || isManager)
    .filter((r) => !q || roomName(r).includes(q))
  // 방을 누르면 창은 바로 닫고 올리기는 뒤에서 알아서 한다. 고른 대로 보낸 방을 열어 두거나 보던 앱으로 돌아간다
  const send = (r) => {
    sendInBackground({ files: share.files, text: text.trim(), room: r, me, label: roomName(r) })
    onDone(r.id, stay)
    if (isAndroid && stay) CapApp.minimizeApp().catch(() => {})
  }
  return (
    <dialog ref={dlg} className="shdlg" aria-label="큐엠톡으로 보내기" onCancel={(e) => { e.preventDefault(); onClose() }}>
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet mshare" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <b className="sh-t">큐엠톡으로 보내기</b>
        {share.files.length > 0 && (
          <div className="shf">
            {share.files.map((f, i) => thumbs[i]
              ? <img key={i} src={thumbs[i]} alt={f.name} />
              : <span key={i} className="fi">📎 {f.name}<small>{sizeText(f.size)}</small></span>)}
          </div>
        )}
        <textarea rows={2} placeholder={share.files.length ? '함께 보낼 말 (선택)' : '보낼 글'} value={text} onChange={(e) => setText(e.target.value)} />
        {isAndroid && (
          <div className="sha" role="group" aria-label="보낸 뒤에">
            <span>보낸 뒤에</span>
            <button className={stay ? '' : 'on'} aria-pressed={!stay} onClick={() => setStay(false)}>큐엠톡 열기</button>
            <button className={stay ? 'on' : ''} aria-pressed={stay} onClick={() => setStay(true)}>보던 앱으로</button>
          </div>
        )}
        {isIOSApp && <p className="shios">보내면 그 방이 열려요. 보던 앱으로 돌아가려면 방에 올라간 걸 본 뒤, 화면 왼쪽 위의 ◀를 누르거나 맨 아래를 오른쪽으로 미세요.</p>}
        {share.failed > 0 && <p className="shios">{share.failed}개는 가져오지 못했어요.</p>}
        <input className="shq" placeholder="방 이름 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="shr">
          {list.map((r) => (
            <button key={r.id} onClick={() => send(r)}><span className="nm">{roomName(r)}</span><small>{{ notice: '공지', dm: '1:1', open: '전체', project: '채팅방' }[r.type] || ''}</small></button>
          ))}
        </div>
        <button className="cl" onClick={onClose}>취소</button>
      </div>
    </div>
    </dialog>
  )
}
