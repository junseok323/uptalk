import { useState } from 'react'
import { Modal } from './Dialogs.jsx'
import { unseenNotes, markSeen } from './changelog.js'

// 업데이트된 뒤 처음 열면 무엇이 바뀌었는지 보여준다 (닫기만 누르면 됨)
export default function WhatsNew() {
  const [notes, setNotes] = useState(unseenNotes)
  if (!notes.length) return null
  const close = () => { markSeen(); setNotes([]) }
  return (
    <Modal title="큐엠톡이 업데이트됐어요" ok="확인" onClose={close} onSubmit={close} hideCancel>
      {notes.map((n) => (
        <div key={n.version} className="wn">
          <b>버전 {n.version}</b>
          <ul>{n.items.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </div>
      ))}
    </Modal>
  )
}
