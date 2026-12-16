import { useState } from 'react'
import { Modal } from './Dialogs.jsx'
import PeoplePicker from './PeoplePicker.jsx'
import { COLORS, today } from './util.js'

export const PALETTE = ['#ffc000', '#e67e22', '#d93a7a', '#c0392b', '#8a5cf6', '#2f6fed', '#16a3b8', '#0f9d76', '#6ab04c', '#8d8d8d', '#3a3a3a']

// 일정 등록·수정. cats 가 null 이면 서버에 분류 표가 아직 없는 상태 → 기본 색 목록을 쓴다
export function EventDialog({ me, ev, draft, date, cats, rooms, roomId, roomName, profiles, onClose, onSave, onNewCat }) {
  const base = ev || draft || {}
  const [f, setF] = useState({
    title: base.title || '',
    category_id: base.category_id || cats?.[0]?.id || '',
    color: base.color || COLORS[0][0],
    date: base.date || date || today(),
    end_date: base.end_date || base.date || date || today(),
    allDay: ev || draft ? !base.time : false,
    time: base.time || '10:00',
    end_time: base.end_time || '11:00',
    location: base.location || '',
    memo: base.memo || '',
    attendees: base.attendees || []
  })
  const [share, setShare] = useState(ev ? '' : draft?.room_id || roomId || '')
  const [more, setMore] = useState(!!(base.attendees?.length || base.location))
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const submit = () => {
    if (!f.title.trim()) return false
    const end = f.end_date < f.date ? f.date : f.end_date
    const cat = cats?.find((c) => c.id === f.category_id)
    const out = {
      title: f.title.trim(), date: f.date, time: f.allDay ? null : f.time || null,
      memo: f.memo.trim() || null, color: cat?.color || f.color
    }
    if (cats) Object.assign(out, {
      category_id: cat?.id || null, end_date: end === f.date ? null : end,
      end_time: f.allDay ? null : f.end_time || null, location: f.location.trim() || null,
      attendees: f.attendees, room_id: share || base.room_id || null
    })
    onSave(out, share || null)
  }

  return (
    <Modal wide title={ev ? '일정 수정' : draft ? 'AI가 채운 일정 확인' : '일정 등록'} ok={ev ? '저장' : '등록'} onClose={onClose} onSubmit={submit}>
      {draft && <p className="ainote">AI가 채웠어요. 맞는지 보고 [등록]을 눌러 주세요.{draft.aiNote ? ` (${draft.aiNote})` : ''}</p>}
      <input id="ev-title" className="f big" required autoFocus={!draft} value={f.title} onChange={set('title')} placeholder="제목 (예: ○○교 정밀점검)" aria-label="제목" />
      {cats ? (
        <div>
          <span className="lbl">업무 분류</span>
          <div className="chips">
            {cats.map((c) => (
              <button type="button" key={c.id} className={`chip ${f.category_id === c.id ? 'on' : ''}`} onClick={() => setF({ ...f, category_id: c.id })}>
                <i style={{ background: c.color }} />{c.name}
              </button>
            ))}
            <button type="button" className="chip add" onClick={onNewCat}>+ 분류 추가</button>
          </div>
        </div>
      ) : (
        <label>분류<select id="ev-color" className="f" value={f.color} onChange={set('color')}>{COLORS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
      )}
      <label className="inline"><input type="checkbox" checked={f.allDay} onChange={(e) => setF({ ...f, allDay: e.target.checked })} /> 종일</label>
      <div className="row">
        <label>시작<input id="ev-date" className="f" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, end_date: f.end_date < e.target.value ? e.target.value : f.end_date })} /></label>
        {!f.allDay && <label>시간<input id="ev-time" className="f" type="time" value={f.time} onChange={set('time')} /></label>}
      </div>
      {cats && (
        <div className="row">
          <label>종료<input id="ev-end-date" className="f" type="date" min={f.date} value={f.end_date} onChange={set('end_date')} /></label>
          {!f.allDay && <label>시간<input id="ev-end-time" className="f" type="time" value={f.end_time} onChange={set('end_time')} /></label>}
        </div>
      )}
      {cats && <label>장소<input id="ev-loc" className="f" value={f.location} onChange={set('location')} placeholder="현장 주소, 회의실 등" /></label>}
      <label>메모<textarea id="ev-memo" className="f" rows={2} value={f.memo} onChange={set('memo')} placeholder="준비물, 장비, 연락처 등" /></label>
      {cats && (more ? <>
        <span className="lbl">참석자</span>
        <PeoplePicker profiles={profiles} value={f.attendees} onChange={(a) => setF({ ...f, attendees: a })} />
      </> : <button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => setMore(true)}>+ 참석자 추가</button>)}
      {!ev && (
        <label>채팅방에 공유<select id="ev-room" className="f" value={share} onChange={(e) => setShare(e.target.value)}>
          <option value="">공유 안 함</option>
          {rooms.map((r) => <option key={r.id} value={r.id}>{roomName(r)}</option>)}
        </select></label>
      )}
    </Modal>
  )
}

export function CategoryDialog({ cat, onClose, onSave, onDelete }) {
  const [name, setName] = useState(cat?.name || '')
  const [color, setColor] = useState(cat?.color || PALETTE[5])
  return (
    <Modal title={cat ? '분류 수정' : '업무 분류 추가'} ok="저장" onClose={onClose} onSubmit={() => (name.trim() ? onSave({ name: name.trim(), color }) : false)}>
      <label>이름<input id="cat-name" className="f" required autoFocus maxLength={30} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 안전점검, 보고서 작성" /></label>
      <span className="lbl">색</span>
      <div className="swatches" role="radiogroup" aria-label="색">
        {PALETTE.map((c) => (
          <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={c}
            className={`sw ${color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
        ))}
      </div>
      {cat && onDelete && <button type="button" className="btn danger" style={{ justifySelf: 'start' }} onClick={onDelete}>이 분류 삭제</button>}
    </Modal>
  )
}
