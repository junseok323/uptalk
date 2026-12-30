import { autoType } from './keypad.js'
import TimePicker from './TimePicker.jsx'
import { useState } from 'react'
import { VendorSelect } from './Biz.jsx'
import { Modal } from './Dialogs.jsx'
import PeoplePicker from './PeoplePicker.jsx'
import { COLORS, today, fmt } from './util.js'
import { KINDS, LEAVE_COLOR, NIGHT_NEXT, kindOf, kindTitle, nightDays, nightNext, plainMemo, whoOf, withNight } from './attendance.js'

export const PALETTE = ['#ffc000', '#e67e22', '#d93a7a', '#c0392b', '#8a5cf6', '#2f6fed', '#16a3b8', '#0f9d76', '#6ab04c', '#8d8d8d', '#3a3a3a',
  '#f06292', '#a0522d', '#5c6bc0', '#00897b', '#9e9d24', '#7b1fa2', '#ff7043', '#26a69a', '#1e88e5']

// 메시지 글에서 일정 초안 만들기: '오늘·내일·모레', '12/24', '12월 24일', '금요일', '오후 2시 30분', '14:00' 정도를 알아본다
export function draftFromText(text, base = new Date()) {
  const t = (text || '').replace(/\s+/g, ' ').trim()
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate())
  let m
  if (/모레/.test(t)) d.setDate(d.getDate() + 2)
  else if (/내일/.test(t)) d.setDate(d.getDate() + 1)
  else if ((m = t.match(/(\d{1,2})\s*[/.월]\s*(\d{1,2})\s*일?/))) {
    d.setMonth(+m[1] - 1, +m[2])
    if (d < new Date(base.getFullYear(), base.getMonth(), base.getDate())) d.setFullYear(d.getFullYear() + 1)
  } else if ((m = t.match(/(다음\s*주\s*)?([월화수목금토일])요일/))) {
    const want = '일월화수목금토'.indexOf(m[2])
    if (m[1]) d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7) + (want + 6) % 7) // 다음 주 월요일부터 센다
    else d.setDate(d.getDate() + (want - d.getDay() + 7) % 7)
  }
  let time = null
  if ((m = t.match(/(\d{1,2}):(\d{2})/))) time = [+m[1], +m[2]]
  else if ((m = t.match(/(오전|오후|아침|저녁|밤)?\s*(\d{1,2})\s*시\s*(반|(\d{1,2})\s*분)?/))) {
    let h = +m[2]
    if (/오후|저녁|밤/.test(m[1] || '') && h < 12) h += 12
    else if (!m[1] && h >= 1 && h <= 6) h += 12 // '3시' 는 보통 오후
    time = [h, m[3] === '반' ? 30 : +(m[4] || 0)]
  }
  const pad = (n) => String(n).padStart(2, '0')
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const first = (text || '').trim().split('\n')[0].replace(/https?:\/\/\S+/g, '').trim() || (text || '').trim()
  const title = first.slice(0, 60)
  return { title, date, time: time && time[0] < 24 ? `${pad(time[0])}:${pad(Math.round(time[1] / 5) * 5 % 60)}` : null, memo: (text || '').trim() !== title ? (text || '').trim() : '' }
}

// 일정 등록·수정. cats 가 null 이면 서버에 분류 표가 아직 없는 상태 → 기본 색 목록을 쓴다
export function EventDialog({ me, ev, draft, date, endDate, cats, rooms, roomId, roomName, profiles, onClose, onSave, onNewCat, biz, onVendors }) {
  const base = ev || {}
  const dr = (!ev && draft) || {}
  const [kind, setKind] = useState(cats ? kindOf(base.title)?.name || dr.kind || '' : '') // 근무 등록 (월차·반차·야간 후 출근)
  const [next, setNext] = useState(nightNext(base.memo)) // 야간 일정: 마친 날 출근
  const [f, setF] = useState({
    title: base.title || dr.title || '',
    category_id: base.category_id || cats?.[0]?.id || '',
    color: base.color || COLORS[0][0],
    date: base.date || dr.date || date || today(),
    end_date: base.end_date || base.date || endDate || dr.date || date || today(),
    allDay: ev ? !base.time : draft ? !dr.time : !!(endDate && endDate > date), // 날짜를 끌어서 고른 기간 일정은 종일로 시작
    // 기본 근무 시간 09:00~18:00 (야간작업 분류는 01:00~04:00)
    time: base.time || dr.time || (/야간/.test(cats?.find((c) => c.id === (base.category_id || cats?.[0]?.id))?.name || '') ? '01:00' : '09:00'),
    end_time: base.end_time || (dr.time ? `${String(Math.min(23, +dr.time.slice(0, 2) + 1)).padStart(2, '0')}${dr.time.slice(2)}` : /야간/.test(cats?.find((c) => c.id === (base.category_id || cats?.[0]?.id))?.name || '') ? '04:00' : '18:00'),
    location: base.location || '',
    memo: plainMemo(base.memo) || dr.memo || '',
    attendees: kind ? (ev ? whoOf(base, profiles) : [me.id]) : base.attendees || [],
    vendor_id: base.vendor_id || null
  })
  const [share, setShare] = useState(ev ? '' : roomId || '')
  const [more, setMore] = useState(!!(base.attendees?.length || base.location))
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  const isNight = !kind && /야간/.test(`${cats?.find((c) => c.id === f.category_id)?.name || ''} ${f.title}`)
  const [backA, backB] = isNight ? nightDays({ ...f, time: f.allDay ? null : f.time, end_time: f.allDay ? null : f.end_time }) : []
  const kindTime = KINDS.find((k) => k.name === kind)?.time // 반차: 시간이 자동으로 들어가고, 고칠 수 있다
  const pickKind = (k) => {
    const off = kind === k
    const [time, end_time] = (!off && KINDS.find((x) => x.name === k).time) || ['09:00', '18:00']
    setF({ ...f, attendees: off ? [] : kind || f.attendees.length ? f.attendees : [me.id], time, end_time, ...(kind ? { allDay: false } : {}) })
    setKind(off ? '' : k)
  }

  const submit = () => {
    if (kind) {
      const who = f.attendees.length ? f.attendees : [me.id]
      onSave({
        title: kindTitle(kind, who, profiles), date: f.date, time: kindTime ? f.time : null, end_time: kindTime ? f.end_time : null, end_date: f.end_date > f.date ? f.end_date : null,
        memo: f.memo.trim() || null, color: LEAVE_COLOR, category_id: null, location: null, attendees: who, room_id: share || base.room_id || null
      }, share || null)
      return
    }
    if (!f.title.trim()) return false
    const end = f.end_date < f.date ? f.date : f.end_date
    const cat = cats?.find((c) => c.id === f.category_id)
    const out = {
      title: f.title.trim(), date: f.date, time: f.allDay ? null : f.time || null,
      memo: (isNight ? withNight(f.memo, next) : f.memo.trim()) || null, color: cat?.color || f.color
    }
    if (cats) Object.assign(out, {
      category_id: cat?.id || null, end_date: end === f.date ? null : end,
      end_time: f.allDay ? null : f.end_time || null, location: f.location.trim() || null,
      attendees: f.attendees, room_id: share || base.room_id || null
    })
    if (biz?.ready) out.vendor_id = f.vendor_id || null
    onSave(out, share || null)
  }

  return (
    <Modal wide title={ev ? '일정 수정' : '일정 등록'} ok={ev ? '저장' : '등록'} onClose={onClose} onSubmit={submit}>
      {cats && (
        <div>
          <span className="lbl">근무 등록 <small>(월차·반차는 여기서 고르면 끝나요)</small></span>
          <div className="chips">
            {KINDS.map((k) => (
              <button type="button" key={k.name} className={`chip ${kind === k.name ? 'on' : ''}`} aria-pressed={kind === k.name} onClick={() => pickKind(k.name)}>{k.name}</button>
            ))}
          </div>
        </div>
      )}
      {!kind && <input id="ev-title" className="f big" required autoFocus={autoType} value={f.title} onChange={set('title')} placeholder="제목 (예: ○○교 정밀점검)" aria-label="제목" />}
      {kind ? null : cats ? (
        <div>
          <span className="lbl">업무 분류</span>
          <div className="chips">
            {cats.map((c) => (
              <button type="button" key={c.id} className={`chip ${f.category_id === c.id ? 'on' : ''}`} onClick={() => setF({ ...f, category_id: c.id, ...(/야간/.test(c.name) ? { allDay: false, time: '01:00', end_time: '04:00' } : f.time === '01:00' && f.end_time === '04:00' ? { time: '09:00', end_time: '18:00' } : {}) })}>
                <i style={{ background: c.color }} />{c.name}
              </button>
            ))}
            <button type="button" className="chip add" onClick={onNewCat}>+ 분류 추가 · 색 바꾸기</button>
          </div>
        </div>
      ) : (
        <label>분류<select id="ev-color" className="f" value={f.color} onChange={set('color')}>{COLORS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
      )}
      {!kind && <label className="inline"><input type="checkbox" checked={f.allDay} onChange={(e) => setF({ ...f, allDay: e.target.checked })} /> 종일</label>}
      <div className="row">
        <label>시작<input id="ev-date" className="f" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, end_date: f.end_date < e.target.value ? e.target.value : f.end_date })} /></label>
        {(kind ? kindTime : !f.allDay) && <label>시간<TimePicker id="ev-time" value={f.time} onChange={set('time')} /></label>}
      </div>
      {cats && (
        <div className="row">
          <label>종료<input id="ev-end-date" className="f" type="date" min={f.date} value={f.end_date} onChange={set('end_date')} /></label>
          {(kind ? kindTime : !f.allDay) && <label>시간<TimePicker id="ev-end-time" value={f.end_time} onChange={set('end_time')} /></label>}
        </div>
      )}
      {isNight && cats && (
        <div>
          <span className="lbl">야간 마치고 {fmt(backA)}{backB > backA ? ` ~ ${fmt(backB)}` : ''} 출근 <small>(참석자 모두에게 적용)</small></span>
          <div className="chips">
            {NIGHT_NEXT.map((n) => <button type="button" key={n} className={`chip ${next === n ? 'on' : ''}`} aria-pressed={next === n} onClick={() => setNext(next === n ? '' : n)}>{n}</button>)}
          </div>
        </div>
      )}
      {!kind && biz?.ready && <VendorSelect biz={biz} id="ev-vendor" value={f.vendor_id} onChange={(v) => setF((x) => ({ ...x, vendor_id: v }))} onManage={onVendors} />}
      {cats && !kind && <label>장소<input id="ev-loc" className="f" value={f.location} onChange={set('location')} placeholder="현장 주소, 회의실 등" /></label>}
      <label>메모<textarea id="ev-memo" className="f" rows={2} value={f.memo} onChange={set('memo')} placeholder={kind ? '사유, 연락처 등 (안 적어도 돼요)' : '준비물, 장비, 연락처 등'} /></label>
      {cats && (more || kind ? <>
        <span className="lbl">{kind ? '누구' : '참석자'}</span>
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
      <label>이름<input id="cat-name" className="f" required autoFocus={autoType} maxLength={30} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 안전점검, 보고서 작성" /></label>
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

// 업무 분류 관리: 한 화면에서 추가·이름 바꾸기·색 바꾸기·삭제. 같은 색을 쓰는 분류는 표시하고 한 번에 다른 색으로 나눠 준다
export function CategoryManager({ me, isManager, cats, onSave, onDelete, onClose }) {
  const [name, setName] = useState('')
  const [open, setOpen] = useState(null) // 색을 고르는 분류 id ('new' = 새 분류)
  const [del, setDel] = useState(null)
  const [edit, setEdit] = useState({}) // id -> 고치는 중인 이름
  const can = (c) => c.created_by === me.id || isManager
  const list = cats || []
  const norm = (c) => (c || '').toLowerCase()
  const count = {}
  for (const c of list) count[norm(c.color)] = (count[norm(c.color)] || 0) + 1
  const dup = (c) => count[norm(c.color)] > 1
  const used = new Set(list.map((c) => norm(c.color)))
  const free = () => PALETTE.find((x) => !used.has(norm(x))) || PALETTE[list.length % PALETTE.length]
  const [newColor, setNewColor] = useState(free)
  const dups = list.filter(dup)
  // 같은 색인 분류들 중 첫 번째만 두고 나머지는 안 쓴 색으로
  const fixDups = () => {
    const taken = new Set(), u = new Set(used)
    for (const c of list) {
      const k = norm(c.color)
      if (!taken.has(k)) { taken.add(k); continue }
      if (!can(c)) continue
      const nc = PALETTE.find((x) => !u.has(norm(x)))
      if (!nc) break
      u.add(norm(nc)); onSave(c.id, { name: c.name, color: nc })
    }
  }
  const add = () => { if (!name.trim()) return; onSave(null, { name: name.trim(), color: newColor }); setName(''); used.add(norm(newColor)); setNewColor(PALETTE.find((x) => !used.has(norm(x))) || newColor) }
  const rename = (c) => { const v = (edit[c.id] ?? c.name).trim(); if (v && v !== c.name) onSave(c.id, { name: v, color: c.color }); setEdit((e) => { const n = { ...e }; delete n[c.id]; return n }) }
  const Swatches = ({ value, onPick }) => (
    <div className="swatches" role="radiogroup" aria-label="색">
      {PALETTE.map((x) => (
        <button type="button" key={x} role="radio" aria-checked={norm(value) === norm(x)} aria-label={x} title={used.has(norm(x)) && norm(value) !== norm(x) ? '다른 분류가 쓰는 색' : ''}
          className={`sw ${norm(value) === norm(x) ? 'on' : ''} ${used.has(norm(x)) && norm(value) !== norm(x) ? 'used' : ''}`} style={{ background: x }} onClick={() => onPick(x)} />
      ))}
    </div>
  )
  return (
    <Modal title="업무 분류 관리" ok="닫기" hideCancel onClose={onClose} onSubmit={() => true}>
      {dups.length > 0 && <div className="catdup">
        <span>같은 색을 쓰는 분류가 {dups.length}개 있어요.</span>
        <button type="button" className="btn small" onClick={fixDups}>색 겹치지 않게 정리</button>
      </div>}
      <div className="catlist">
        {!list.length && <p className="muted small">아직 분류가 없어요. 아래에서 추가해 보세요.</p>}
        {list.map((c) => (
          <div key={c.id} className="catrow">
            <div className="catline">
              <button type="button" className="catdot" style={{ background: c.color }} disabled={!can(c)} title={can(c) ? '눌러서 색 바꾸기' : ''} aria-label={`${c.name} 색 바꾸기`} onClick={() => setOpen(open === c.id ? null : c.id)} />
              <input className="f" maxLength={30} value={edit[c.id] ?? c.name} disabled={!can(c)} aria-label="분류 이름"
                onChange={(e) => setEdit({ ...edit, [c.id]: e.target.value })} onBlur={() => rename(c)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} />
              {dup(c) && <small className="catwarn">색 겹침</small>}
              {can(c) && (del === c.id
                ? <><button type="button" className="ta bad" onClick={() => { onDelete(c.id); setDel(null) }}>삭제</button><button type="button" className="ta" onClick={() => setDel(null)}>취소</button></>
                : <button type="button" className="ta" onClick={() => setDel(c.id)}>삭제</button>)}
            </div>
            {del === c.id && <small className="muted">이 분류의 일정은 남고, 분류만 비워져요.</small>}
            {open === c.id && <Swatches value={c.color} onPick={(x) => { onSave(c.id, { name: c.name, color: x }); setOpen(null) }} />}
          </div>
        ))}
      </div>
      {list.some((c) => !can(c)) && <small className="muted">회색으로 잠긴 분류는 만든 사람과 관리자만 바꿀 수 있어요.</small>}
      <div className="catadd">
        <span className="lbl">새 분류</span>
        <div className="catline">
          <button type="button" className="catdot" style={{ background: newColor }} aria-label="새 분류 색" onClick={() => setOpen(open === 'new' ? null : 'new')} />
          <input className="f" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 야간작업, 안전점검"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
          <button type="button" className="btn" onClick={add}>추가</button>
        </div>
        {open === 'new' && <Swatches value={newColor} onPick={(x) => { setNewColor(x); setOpen(null) }} />}
      </div>
    </Modal>
  )
}
