import { useEffect, useRef, useState } from 'react'
import { COLORS, today } from './util.js'
import { DEPTS } from './config.js'

function Modal({ title, onClose, onSubmit, children, ok = '등록' }) {
  const ref = useRef(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit(); ref.current?.close() }}>
        <h3>{title}</h3>
        {children}
        <div className="acts">
          <button type="button" className="btn ghost" onClick={() => ref.current?.close()}>취소</button>
          <button className="btn">{ok}</button>
        </div>
      </form>
    </dialog>
  )
}

export function EventDialog({ date, rooms, roomId, onClose, onSave }) {
  const [f, setF] = useState({ title: '', date: date || today(), time: '10:00', color: COLORS[0][0], memo: '' })
  const [share, setShare] = useState(roomId || '')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <Modal title="일정 등록" onClose={onClose} onSubmit={() => f.title.trim() && onSave({ ...f, title: f.title.trim(), time: f.time || null, memo: f.memo.trim() || null }, share || null)}>
      <label>제목<input id="ev-title" className="f" required autoFocus value={f.title} onChange={set('title')} placeholder="예: 주간 회의" /></label>
      <div className="row">
        <label>날짜<input id="ev-date" className="f" type="date" required value={f.date} onChange={set('date')} /></label>
        <label>시간 (비우면 종일)<input id="ev-time" className="f" type="time" value={f.time} onChange={set('time')} /></label>
      </div>
      <div className="row">
        <label>분류<select id="ev-color" className="f" value={f.color} onChange={set('color')}>{COLORS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
        <label>채팅방에 공유<select id="ev-room" className="f" value={share} onChange={(e) => setShare(e.target.value)}>
          <option value="">공유 안 함</option>
          {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select></label>
      </div>
      <label>메모<input id="ev-memo" className="f" value={f.memo} onChange={set('memo')} placeholder="장소, 참석자 등" /></label>
    </Modal>
  )
}

export function TaskDialog({ me, profiles, onClose, onSave }) {
  const [title, setTitle] = useState('')
  const [due, setDue] = useState(today())
  const [assignee, setAssignee] = useState(me.id)
  const people = Object.values(profiles).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const inDept = (d) => people.filter((p) => p.color === d.color)
  return (
    <Modal title="업무 추가 · 지시" ok="추가" onClose={onClose} onSubmit={() => title.trim() && onSave({ title: title.trim(), due: due || null, assignee })}>
      <label>할 일<input id="task-title" className="f" required autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <div className="row">
        <label>담당자<select id="task-assignee" className="f" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          {DEPTS.map((d) => inDept(d).length > 0 && (
            <optgroup key={d.name} label={d.name}>
              {inDept(d).map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? `${p.name} (나)` : p.name}</option>)}
            </optgroup>
          ))}
        </select></label>
        <label>마감일<input id="task-due" className="f" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
      </div>
    </Modal>
  )
}

export function RoomDialog({ onClose, onSave }) {
  const [name, setName] = useState('')
  return (
    <Modal title="채팅방 만들기" ok="만들기" onClose={onClose} onSubmit={() => name.trim() && onSave(name.trim())}>
      <label>채팅방 이름<input id="room-name" className="f" required autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 개발팀" /></label>
    </Modal>
  )
}
