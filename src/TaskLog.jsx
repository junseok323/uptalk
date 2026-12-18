// 업무 진행 기록 창: 태그(문제 발생·자재 대기 등) + 메모를 남기고, 지금까지의 이력을 본다. 태그는 여기서 추가·수정·삭제
import { useState } from 'react'
import { Modal } from './Dialogs.jsx'
import { parseTask } from './taskmeta.js'

const TAG_COLORS = ['#e5534b', '#d9822b', '#c9a400', '#2e9e5b', '#3b82f6', '#8b5cf6', '#8b8b8b']
const when = (s) => { const d = new Date(s); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

// 업무에 붙은 지금 태그
export function TagChip({ log, onClick }) {
  if (!log) return null
  return <em className="ttag" style={{ background: log.color || '#e5534b' }} title={log.note || ''} onClick={onClick}>{log.tag}</em>
}

export function TaskLogDialog({ me, task, profiles, tl, onClose }) {
  const pt = parseTask(task)
  const list = tl.logs[task.id] || []
  const cur = tl.tagOf(task.id)
  const [tagId, setTagId] = useState(null)
  const [note, setNote] = useState('')
  const [manage, setManage] = useState(false)
  const [nt, setNt] = useState({ name: '', color: TAG_COLORS[0] })
  const [edit, setEdit] = useState(null) // {id, name, color}
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const can = task.assignee === me.id || task.created_by === me.id
  const tag = tl.tags.find((x) => x.id === tagId) || null
  const send = async (resolved = false) => {
    if (!resolved && !tag && !note.trim()) { setErr('태그를 고르거나 메모를 적어 주세요.'); return }
    setBusy(true); setErr('')
    const ok = await tl.addLog(task.id, { tag: resolved ? null : tag, note, resolved })
    setBusy(false)
    if (ok) { setTagId(null); setNote('') } else setErr('저장하지 못했어요. 잠시 뒤 다시 해 주세요.')
  }
  const other = task.assignee === me.id ? task.created_by : task.assignee
  return (
    <Modal title="업무 진행 기록" ok="닫기" hideCancel onClose={onClose} onSubmit={() => true} wide>
      <div className="tl-head">
        <b>{pt.title}</b>
        <small className="muted">담당 {profiles[task.assignee]?.name ?? ''}{task.created_by && task.created_by !== task.assignee ? ` · ${profiles[task.created_by]?.name ?? ''} 지시` : ''}</small>
        {cur ? <span className="tl-cur">지금: <TagChip log={cur} />{cur.note && <small> {cur.note}</small>}</span> : <span className="tl-cur muted small">지금 붙은 태그 없음</span>}
      </div>

      {can && !task.done && <div className="tl-form">
        <div className="tl-tags">
          {tl.tags.map((t) => (
            <button type="button" key={t.id} className={`tl-tag ${tagId === t.id ? 'on' : ''}`} style={{ '--c': t.color }} onClick={() => setTagId(tagId === t.id ? null : t.id)}>{t.name}</button>
          ))}
          <button type="button" className="tl-tag manage" onClick={() => setManage(!manage)}>{manage ? '태그 관리 닫기' : '태그 관리'}</button>
        </div>
        {manage && <div className="tl-manage">
          {tl.tags.map((t) => (
            <div key={t.id} className="vrow">
              {edit?.id === t.id ? <>
                <input className="f" maxLength={20} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                <span className="tl-colors">{TAG_COLORS.map((c) => <button type="button" key={c} className={edit.color === c ? 'on' : ''} style={{ background: c }} aria-label={c} onClick={() => setEdit({ ...edit, color: c })} />)}</span>
                <button type="button" className="ta pri" onClick={() => { edit.name.trim() && tl.editTag(t.id, { name: edit.name.trim(), color: edit.color }); setEdit(null) }}>저장</button>
              </> : <>
                <span className="vn"><em className="ttag" style={{ background: t.color }}>{t.name}</em></span>
                <button type="button" className="ta" onClick={() => setEdit({ id: t.id, name: t.name, color: t.color })}>수정</button>
                <button type="button" className="ta" onClick={() => tl.delTag(t.id)}>삭제</button>
              </>}
            </div>
          ))}
          <div className="vadd">
            <input className="f" maxLength={20} value={nt.name} placeholder="새 태그 (예: 장비 고장)" onChange={(e) => setNt({ ...nt, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); nt.name.trim() && tl.addTag(nt.name, nt.color).then((ok) => ok && setNt({ ...nt, name: '' })) } }} />
            <span className="tl-colors">{TAG_COLORS.map((c) => <button type="button" key={c} className={nt.color === c ? 'on' : ''} style={{ background: c }} aria-label={c} onClick={() => setNt({ ...nt, color: c })} />)}</span>
            <button type="button" className="btn" onClick={() => nt.name.trim() && tl.addTag(nt.name, nt.color).then((ok) => ok && setNt({ ...nt, name: '' }))}>추가</button>
          </div>
          <small className="muted">태그를 지워도 지난 기록에는 그대로 남아요.</small>
        </div>}
        <textarea className="f" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="무슨 일인지 짧게 적어 주세요 (예: 센서 2개 불량, 내일 재입고)" />
        {err && <small style={{ color: '#e5534b' }}>{err}</small>}
        <div className="tl-acts">
          {cur && <button type="button" className="btn ghost" disabled={busy} onClick={() => send(true)}>문제 해결됨</button>}
          <button type="button" className="btn" disabled={busy} onClick={() => send(false)}>{tag ? `[${tag.name}] 달기` : '기록 남기기'}</button>
        </div>
        <small className="muted">{profiles[other]?.name ? `${profiles[other].name}님에게 알림이 가요.` : ''}</small>
      </div>}

      <div className="tl-hist">
        <h4>이력 {list.length ? `${list.length}건` : ''}</h4>
        {!list.length && <p className="muted small">아직 기록이 없어요.</p>}
        {[...list].reverse().map((l) => (
          <div key={l.id} className={`tl-row ${l.resolved ? 'ok' : ''}`}>
            <span className="tl-when">{when(l.created_at)}</span>
            <span className="tl-who">{profiles[l.user_id]?.name ?? ''}</span>
            {l.resolved ? <em className="ttag" style={{ background: '#2e9e5b' }}>해결</em> : l.tag ? <em className="ttag" style={{ background: l.color || '#e5534b' }}>{l.tag}</em> : null}
            <span className="tl-note">{l.note}</span>
            {l.user_id === me.id && <button type="button" className="x" aria-label="기록 지우기" title="지우기" onClick={() => tl.delLog(l)}>×</button>}
          </div>
        ))}
      </div>
    </Modal>
  )
}
