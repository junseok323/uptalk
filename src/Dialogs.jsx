import { autoType, openModal } from './keypad.js'
import TimePicker, { timeText } from './TimePicker.jsx'
import { useEffect, useRef, useState } from 'react'
import { COLORS, today } from './util.js'
import { isWorkday, plusWorkdays } from './holidays.js'
import { END_HOUR, buildTitle, parseTask, rebuildTitle } from './taskmeta.js'
import { DEPTS, isPerson } from './config.js'
import PeoplePicker from './PeoplePicker.jsx'
import { AttachBox, dropHandlers } from './Attach.jsx'

// 파일 고르기 창에서 취소해도 cancel 이 여기까지 올라온다. 그때는 창을 닫지 않는다
export function Modal({ title, onClose, onSubmit, children, ok = '등록', wide = false, hideCancel = false, extra = null, busy = false }) {
  const ref = useRef(null)
  useEffect(() => { openModal(ref.current) }, [])
  return (
    <dialog ref={ref} onClose={onClose} onCancel={(e) => e.target === e.currentTarget && onClose()} className={wide ? 'wide' : ''}>
      <form onSubmit={(e) => { e.preventDefault(); if (onSubmit() !== false) ref.current?.close() }}>
        <h3>{title}</h3>
        {children}
        <div className="acts">
          {!hideCancel && <button type="button" className="btn ghost" onClick={() => ref.current?.close()}>취소</button>}
          <button className="btn" disabled={busy}>{ok}</button>
          {extra}
        </div>
      </form>
    </dialog>
  )
}

export function EventDialog({ date, rooms, roomId, roomName, onClose, onSave }) {
  const [f, setF] = useState({ title: '', date: date || today(), time: '09:00', color: COLORS[0][0], memo: '' })
  const [share, setShare] = useState(roomId || '')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <Modal title="일정 등록" onClose={onClose} onSubmit={() => f.title.trim() && onSave({ ...f, title: f.title.trim(), time: f.time || null, memo: f.memo.trim() || null }, share || null)}>
      <label>제목<input id="ev-title" className="f" required autoFocus={autoType} value={f.title} onChange={set('title')} placeholder="예: 현장 점검" /></label>
      <div className="row">
        <label>날짜<input id="ev-date" className="f" type="date" required value={f.date} onChange={set('date')} /></label>
        <label>시간 (비우면 종일)<TimePicker id="ev-time" value={f.time} onChange={set('time')} /></label>
      </div>
      <div className="row">
        <label>분류<select id="ev-color" className="f" value={f.color} onChange={set('color')}>{COLORS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
        <label>채팅방에 공유<select id="ev-room" className="f" value={share} onChange={(e) => setShare(e.target.value)}>
          <option value="">공유 안 함</option>
          {rooms.map((r) => <option key={r.id} value={r.id}>{roomName(r)}</option>)}
        </select></label>
      </div>
      <label>메모<input id="ev-memo" className="f" value={f.memo} onChange={set('memo')} placeholder="장소, 참석자 등" /></label>
    </Modal>
  )
}

// 업무 추가·지시. 마감은 긴급(몇 시간 안), 기본 1일, 긴 업무 3일, 또는 날짜 직접 선택. 1일·3일은 쉬는 날(토·일·공휴일)을 빼고 센다
const DUE = [['urgent', '긴급', null], ['1', '기본 (1일)', 1], ['3', '긴 업무 (3일)', 3], ['custom', '날짜 선택', null]]
const RUSH = [[1, '1시간 안'], [2, '2시간 안'], [4, '4시간 안'], ['eod', '오늘 6시까지']]
const rushAt = (h) => {
  const d = new Date()
  if (h === 'eod') { d.setHours(END_HOUR, 0, 0, 0); if (d - Date.now() < 30 * 60000) d.setTime(Date.now() + 60 * 60000) }
  else d.setTime(Date.now() + h * 3600000)
  d.setSeconds(0, 0)
  return d
}
const fmtDay = (v) => { if (!v) return ''; const d = new Date(v + 'T00:00:00'); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})` }
const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

// task 를 주면 수정 화면 (할 일·설명·마감일. 긴급 업무의 마감 시각은 그대로)
export function TaskDialog({ me, profiles, assignee: preset, task, onClose, onSave }) {
  const pt = task ? parseTask(task) : null
  const [title, setTitle] = useState(pt?.title || '')
  const [memo, setMemo] = useState(pt?.memo || '')
  const [kind, setKind] = useState(task ? 'custom' : '1')
  const [due, setDue] = useState(task ? task.due || '' : plusWorkdays(1))
  const [rush, setRush] = useState(2)
  // 마감 시각 (기본 오후 6시). 6시가 아니면 제목 끝 ⏱ 줄에 시각을 저장한다
  const [time, setTime] = useState(pt?.dueAt && !pt.urgent ? hhmm(pt.dueAt) : `${END_HOUR}:00`)
  const [assignee, setAssignee] = useState(preset || me.id)
  const [files, setFiles] = useState([]) // 새로 붙인 사진·캡처·파일 (저장할 때 올린다)
  const [kept, setKept] = useState(Array.isArray(task?.files) ? task.files : [])
  const [over, setOver] = useState(false)
  const drops = dropHandlers((fs) => setFiles((x) => [...x, ...fs].slice(0, 5 - kept.length)), setOver)
  const people = Object.values(profiles).filter(isPerson).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const inDept = (d) => people.filter((p) => p.color === d.color)
  const pickKind = (k, n) => { setKind(k); if (n) setDue(plusWorkdays(n)) }
  const other = assignee !== me.id
  const teamOf = assignee.startsWith('team:') ? DEPTS.find((d) => d.color === assignee.slice(5)) : null
  const urgent = kind === 'urgent'
  // 결재요청: 담당자로 고른 한 사람이 결재자가 된다. 파일까지 다 올라가야 보내고, 실패하면 쓴 내용이 남게 창을 닫지 않는다
  const [apPick, setApPick] = useState(false) // 결재자를 골라야 할 때 (나·팀으로 연 창에서도 고를 수 있게)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const who = useRef(null)
  const askApproval = async (e) => {
    const form = e.currentTarget.form
    if (busy || !form.reportValidity()) return
    if (!other || teamOf) {
      setApPick(true); setErr('결재받을 사람 한 명을 골라 주세요.')
      return setTimeout(() => who.current?.focus(), 0)
    }
    setBusy(true); setErr('')
    const ok = await save(true)
    if (ok) return form.closest('dialog').close()
    setBusy(false)
    if (ok === false) setErr('결재 요청을 보내지 못했어요. 파일 크기(50MB까지)와 인터넷을 확인하고 다시 눌러 주세요.')
  }
  const save = (ap = false) => {
    if (!title.trim()) return ap ? null : false
    const mark = ap ? { _ap: true } : {}
    const att = files.length || kept.length !== (Array.isArray(task?.files) ? task.files.length : 0) ? { _files: files, _kept: kept } : {}
    const atOf = (d) => (d && time && time !== `${END_HOUR}:00` ? new Date(`${d}T${time}:00`) : null)
    if (task) return onSave(pt.urgent
      ? { title: rebuildTitle(task, title.trim(), memo.trim(), pt.dueAt, true), ...att }
      : { title: rebuildTitle(task, title.trim(), memo.trim(), atOf(due), false), due: due || null, ...att })
    if (urgent) {
      const at = rushAt(rush)
      const d = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
      return onSave({ title: buildTitle(title.trim(), memo.trim(), at, true), due: d, assignee, ...att, ...mark })
    }
    return onSave({ title: buildTitle(title.trim(), memo.trim(), atOf(due), false), due: due || null, assignee, ...att, ...mark })
  }
  return (
    <Modal title={task ? (pt.approval ? '결재 요청 수정' : '업무 수정') : teamOf ? `${teamOf.name} 전체에게` : other ? `${profiles[assignee]?.name ?? ''}님에게` : '업무 추가 · 지시'} ok={task ? '저장' : other ? (urgent ? '긴급 지시하기' : '지시하기') : '추가'} onClose={onClose}
      busy={busy} extra={!task && <button type="button" className="btn ap" disabled={busy} onClick={askApproval}>{busy ? '보내는 중' : '결재요청'}</button>}
      onSubmit={() => save()}>
      <div className={`tdrop ${over ? 'over' : ''}`} {...drops}>
      <label>할 일<input id="task-title" className="f" required autoFocus={autoType} maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: ○○교 계측 보고서 작성" /></label>
      <label>설명 (선택)<input id="task-memo" className="f" maxLength={40} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="참고 사항" /></label>
      <AttachBox files={files} setFiles={setFiles} kept={kept} setKept={setKept} />
      {task && (pt.urgent
        ? <p className="muted small" style={{ margin: 0 }}>긴급 업무 · 마감 {hhmm(pt.dueAt)} (마감 시각은 그대로예요)</p>
        : <div className="row">
            <label>마감일<input id="task-due" className="f" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            <label>마감 시각<TimePicker id="task-time" value={time} onChange={(e) => setTime(e.target.value)} clearable={false} /></label>
          </div>)}
      {!task && (!preset || apPick) && (
        <label>{apPick ? '결재받을 사람' : '담당자'}<select ref={who} id="task-assignee" className="f" value={assignee} onChange={(e) => { setAssignee(e.target.value); setErr('') }}>
          <optgroup label="팀 전체 (한 명이 수락해서 맡아요)">
            {DEPTS.map((d) => inDept(d).some((p) => p.id !== me.id) && <option key={'t' + d.color} value={`team:${d.color}`}>{d.name} 전체 ({inDept(d).filter((p) => p.id !== me.id).length}명)</option>)}
          </optgroup>
          {DEPTS.map((d) => inDept(d).length > 0 && (
            <optgroup key={d.name} label={d.name}>
              {inDept(d).map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? `${p.name} (나)` : p.name}</option>)}
            </optgroup>
          ))}
        </select></label>
      )}
      {teamOf && <p className="muted small" style={{ margin: 0 }}>{teamOf.name} 팀원 모두에게 가고, 먼저 수락한 한 명이 맡아서 끝내요. 아무도 수락하지 않고 기한이 근무일로 하루 지나면 팀원 모두 실패예요.</p>}
      {!task && <><div>
        <span className="lbl">마감</span>
        <div className="chips">
          {DUE.map(([k, n, d]) => (
            <button type="button" key={k} className={`chip ${kind === k ? 'on' : ''} ${k === 'urgent' ? 'urgent' : ''}`} onClick={() => pickKind(k, d)}>{n}</button>
          ))}
        </div>
      </div>
      {urgent && (
        <div className="chips">
          {RUSH.map(([h, n]) => (
            <button type="button" key={h} className={`chip ${rush === h ? 'on' : ''}`} onClick={() => setRush(h)}>{n}</button>
          ))}
        </div>
      )}
      {!urgent && (
        <div className="row">
          {kind === 'custom'
            ? <label>마감일<input id="task-due" className="f" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            : <label>마감일<input className="f" value={fmtDay(due)} readOnly tabIndex={-1} /></label>}
          <label>마감 시각<TimePicker id="task-time" value={time} onChange={(e) => setTime(e.target.value)} clearable={false} /></label>
        </div>
      )}
      <p className="muted small" style={{ margin: 0 }}>
        {urgent ? `오늘 ${hhmm(rushAt(rush))}까지 · 마감이 다가오면 1시간, 30분, 10분 전에 알려요` : `마감: ${fmtDay(due)} ${timeText(time)}${due && !isWorkday(due) ? ' · 쉬는 날이에요' : ''} · 하루 전과 2시간 전에 알려요 (토·일·공휴일은 빼고 세요)`}
      </p>
      <p className="muted small" style={{ margin: 0 }}>[결재요청]은 담당자에게 결재를 받는 거예요. 붙인 파일을 보고 승인하거나 반려해요.</p>
      {err && <small role="alert" style={{ color: '#e5534b' }}>{err}</small>}</>}
      </div>
    </Modal>
  )
}

// 발주 등록: 발주를 받은 사람이 현장·품목·수량을 적고 담당자를 정하면, 담당자의 업무(수락 → 완료)로 들어간다
export const ORDER_TAG = '📦 발주'
export function OrderDialog({ me, profiles, onClose, onSave }) {
  const [site, setSite] = useState('')
  const [item, setItem] = useState('')
  const [qty, setQty] = useState('1')
  const [memo, setMemo] = useState('')
  const [assignee, setAssignee] = useState('')
  const [due, setDue] = useState(plusWorkdays(3))
  const people = Object.values(profiles).filter((p) => isPerson(p) && DEPTS.some((d) => d.color === p.color)).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const inDept = (d) => people.filter((p) => p.color === d.color)
  return (
    <Modal title="발주 등록" ok="담당자에게 보내기" onClose={onClose} onSubmit={() => {
      if (!site.trim() || !item.trim() || !assignee) return false
      const n = Math.max(1, parseInt(qty, 10) || 1)
      return onSave({ title: buildTitle(`${ORDER_TAG} · ${site.trim()} · ${item.trim()} ${n}개`, memo.trim()), due: due || null, assignee })
    }}>
      <label>현장<input id="ord-site" className="f" required autoFocus={autoType} maxLength={40} value={site} onChange={(e) => setSite(e.target.value)} placeholder="예: 합천 ○○교" /></label>
      <div className="row">
        <label>품목·센서<input id="ord-item" className="f" required maxLength={40} value={item} onChange={(e) => setItem(e.target.value)} placeholder="예: 변위계" /></label>
        <label>수량<input id="ord-qty" className="f" type="number" min="1" max="9999" required value={qty} onChange={(e) => setQty(e.target.value)} /></label>
      </div>
      <label>메모 (선택)<input id="ord-memo" className="f" maxLength={40} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="납품처, 연락처 등" /></label>
      <label>담당자<select id="ord-assignee" className="f" required value={assignee} onChange={(e) => setAssignee(e.target.value)}>
        <option value="">고르세요</option>
        {DEPTS.map((d) => inDept(d).length > 0 && (
          <optgroup key={d.name} label={d.name}>
            {inDept(d).map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? `${p.name} (나)` : p.name}</option>)}
          </optgroup>
        ))}
      </select></label>
      <label>처리 기한<input id="ord-due" className="f" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
      <p className="muted small" style={{ margin: 0 }}>담당자는 [수락] → 물건 처리 후 [완료]를 누르고, 등록한 사람이 [확인]하면 끝나요.</p>
    </Modal>
  )
}

// 팀 채팅방은 DB 에서는 project 방이고, 설명이 "팀 채팅방 · <부서>" 로 시작한다 (부서원 자동 참여)
export const TEAM_PREFIX = '팀 채팅방 · '
export const teamOf = (r) => (r?.type === 'project' && r.description?.startsWith(TEAM_PREFIX) ? r.description.slice(TEAM_PREFIX.length).split('\n')[0] : null)
const TYPES = [
  ['project', '프로젝트·현장방', '초대한 사람만 보고 대화해요'],
  ['team', '팀 채팅방', '부서원이 모두 자동으로 들어와요 (나중에 들어온 사람도)'],
  ['open', '전체 대화방', '모든 직원이 보고 대화해요'],
  ['notice', '공지방', '모두 보지만 경영지원부와 만든 사람만 글을 써요']
]

export function NewRoomDialog({ me, profiles, isManager, initialType = 'project', onClose, onSave }) {
  const [type, setType] = useState(initialType)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [members, setMembers] = useState([])
  const myDept = DEPTS.find((d) => d.color === profiles[me.id]?.color)
  const [dept, setDept] = useState(myDept?.name || DEPTS[0].name)
  const types = TYPES.filter(([t]) => t !== 'notice' || isManager)
  const save = () => {
    if (type === 'team') {
      const d = DEPTS.find((x) => x.name === dept)
      const ids = Object.values(profiles).filter((p) => p.color === d.color && p.id !== me.id).map((p) => p.id)
      return onSave({ type: 'project', name: name.trim() || `${dept} 팀방`, description: TEAM_PREFIX + dept }, ids)
    }
    return name.trim() ? onSave({ type, name: name.trim(), description: desc.trim() || null }, type === 'project' ? members : []) : false
  }
  return (
    <Modal wide title="채팅방 만들기" ok="만들기" onClose={onClose} onSubmit={save}>
      <div className="types" role="radiogroup" aria-label="방 종류">
        {types.map(([t, n, d]) => (
          <button type="button" key={t} role="radio" aria-checked={type === t} className={`type ${type === t ? 'on' : ''}`} onClick={() => setType(t)}>
            <b>{n}</b><small>{d}</small>
          </button>
        ))}
      </div>
      {type === 'team' ? <>
        <div>
          <span className="lbl">부서</span>
          <div className="chips">
            {DEPTS.map((d) => <button type="button" key={d.name} className={`chip ${dept === d.name ? 'on' : ''}`} onClick={() => setDept(d.name)}>{d.name}</button>)}
          </div>
        </div>
        <label>방 이름 (선택)<input id="room-name" className="f" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder={`${dept} 팀방`} /></label>
        <p className="muted small" style={{ margin: 0 }}>
          {dept} {Object.values(profiles).filter((p) => p.color === DEPTS.find((x) => x.name === dept)?.color).length}명이 바로 들어오고, 나중에 {dept}로 가입한 사람도 자동으로 들어와요.
        </p>
      </> : <>
        <label>{type === 'project' ? '프로젝트명 또는 현장명' : '방 이름'}
          <input id="room-name" className="f" required autoFocus={autoType} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'project' ? '예: 부산 신항 교량 계측' : '예: 전사 공지'} />
        </label>
        <label>설명 (선택)<input id="room-desc" className="f" maxLength={200} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="기간, 위치, 발주처 등" /></label>
      </>}
      {type === 'project' && <>
        <span className="lbl">초대할 사람</span>
        <PeoplePicker profiles={profiles} exclude={[me.id]} value={members} onChange={setMembers} />
      </>}
    </Modal>
  )
}

export function DmDialog({ me, profiles, onClose, onSave }) {
  const [pick, setPick] = useState([])
  return (
    <Modal wide title="1:1 대화 시작" ok="대화하기" onClose={onClose} onSubmit={() => (pick[0] ? onSave(pick[0]) : false)}>
      <PeoplePicker profiles={profiles} exclude={[me.id]} value={pick} onChange={setPick} multiple={false} />
    </Modal>
  )
}

export function InviteDialog({ profiles, exclude, onClose, onSave }) {
  const [pick, setPick] = useState([])
  return (
    <Modal wide title="초대하기" ok="초대" onClose={onClose} onSubmit={() => (pick.length ? onSave(pick) : false)}>
      <PeoplePicker profiles={profiles} exclude={exclude} value={pick} onChange={setPick} />
    </Modal>
  )
}

export function EditRoomDialog({ room, onClose, onSave }) {
  const [name, setName] = useState(room.name)
  const [desc, setDesc] = useState(room.description || '')
  return (
    <Modal title="방 정보 바꾸기" ok="저장" onClose={onClose} onSubmit={() => (name.trim() ? onSave({ name: name.trim(), description: desc.trim() || null }) : false)}>
      <label>방 이름<input id="er-name" className="f" required autoFocus={autoType} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>설명<input id="er-desc" className="f" maxLength={200} value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
    </Modal>
  )
}

// 보완 요청: 무엇을 고쳐야 하는지 이유를 꼭 적는다. 저장에 실패하면 적은 글이 남도록 창을 닫지 않는다
// 결재 반려(ap)도 같은 창을 쓴다
export function ReworkDialog({ task, who, ap = false, onClose, onSend }) {
  const word = ap ? '반려' : '보완 요청'
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = () => {
    if (busy) return false
    if (!note.trim()) { setErr(ap ? '반려하는 이유를 적어 주세요.' : '보완이 필요한 이유를 적어 주세요.'); return false }
    setBusy(true); setErr('')
    onSend(note.trim()).then((ok) => { if (ok) return onClose(); setBusy(false); setErr('보내지 못했어요. 잠시 뒤 다시 해 주세요.') })
    return false
  }
  return (
    <Modal title={ap ? '결재 반려' : word} ok={busy ? '보내는 중' : word} onClose={onClose} onSubmit={submit}>
      <p style={{ margin: 0 }}>"{parseTask(task).title}" {ap ? '결재를' : '업무를'} {who}님에게 {ap ? '반려해요' : '다시 돌려보내요'}.</p>
      <label>{ap ? '반려하는 이유' : '보완이 필요한 이유'} ({who}님에게 보여요)
        <textarea id="rw-note" className="f" rows={3} autoFocus={autoType} maxLength={500} value={note} onChange={(e) => { setNote(e.target.value); setErr('') }} placeholder={ap ? '예: 견적 금액을 다시 확인해 주세요' : '예: 사진이 흐려요. 배전반 안쪽을 다시 찍어 올려 주세요'} />
      </label>
      {err && <small role="alert" style={{ color: '#e5534b' }}>{err}</small>}
    </Modal>
  )
}

export function ConfirmDialog({ title, text, ok = '확인', onClose, onOk }) {
  return (
    <Modal title={title} ok={ok} onClose={onClose} onSubmit={onOk}>
      <p style={{ margin: 0 }}>{text}</p>
    </Modal>
  )
}
