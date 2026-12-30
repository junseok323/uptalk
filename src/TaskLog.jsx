// 업무 진행 기록 창: 태그(문제 발생·자재 대기 등) + 메모를 남기고, 지금까지의 이력을 본다. 태그는 여기서 추가·수정·삭제
import { plusWorkdays } from './holidays.js'
import { useEffect, useState } from 'react'
import { Modal } from './Dialogs.jsx'
import { parseTask } from './taskmeta.js'
import { FLOW, logFiles } from './tasklog.js'
import { AttachBox, MAX_FILES, TaskFiles, dropHandlers } from './Attach.jsx'
import { isPerson } from './config.js'

const TAG_COLORS = ['#e5534b', '#d9822b', '#c9a400', '#2e9e5b', '#3b82f6', '#8b5cf6', '#8b8b8b']
const when = (s) => { const d = new Date(s); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

// 메모 칸에 서류를 붙여넣거나 끌어다 놓기
const dropTo = (setFiles, setOver) => dropHandlers((fs) => setFiles((x) => [...x, ...fs].slice(0, MAX_FILES)), setOver)
const SAVE_ERR = '저장하지 못했어요. 잠시 뒤 다시 해 주세요.'
const FILE_ERR = '서류를 올리지 못했어요. 파일 크기(50MB까지)와 인터넷을 확인하고 다시 눌러 주세요.'

// 업무에 붙은 지금 태그
export function TagChip({ log, onClick }) {
  if (!log) return null
  return <em className="ttag" style={{ background: log.color || '#e5534b' }} title={log.note || ''} onClick={onClick}>{log.tag}</em>
}

export function TaskLogDialog({ me, task, profiles, tl, onClose, onFlow }) {
  const pt = parseTask(task)
  const list = tl.logs[task.id] || []
  const cur = tl.tagOf(task.id)
  const [tagId, setTagId] = useState(null)
  const [note, setNote] = useState('')
  const [files, setFiles] = useState([])
  const [over, setOver] = useState(false)
  const [manage, setManage] = useState(false)
  const [nt, setNt] = useState({ name: '', color: TAG_COLORS[0] })
  const [edit, setEdit] = useState(null) // {id, name, color}
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { setErr('') }, [tagId, note, files])
  const can = task.assignee === me.id || task.created_by === me.id
  const tag = tl.tags.find((x) => x.id === tagId) || null
  const send = async (resolved = false) => {
    if (!resolved && !tag && !note.trim() && !files.length) { setErr('태그를 고르거나, 메모를 적거나, 서류를 붙여 주세요.'); return }
    setBusy(true); setErr('')
    const ok = await tl.addLog(task.id, { tag: resolved ? null : tag, note, resolved, files })
    setBusy(false)
    if (ok) { setTagId(null); setNote(''); setFiles([]) } else setErr(files.length ? FILE_ERR : SAVE_ERR)
  }
  const other = task.assignee === me.id ? task.created_by : task.assignee
  return (
    <Modal title="업무 진행 기록" ok="닫기" hideCancel onClose={onClose} onSubmit={() => true} wide>
      <div className="tl-head">
        <b>{pt.title}</b>
        <small className="muted">{pt.approval ? '결재자' : '담당'} {profiles[task.assignee]?.name ?? ''}{task.created_by && task.created_by !== task.assignee ? ` · ${profiles[task.created_by]?.name ?? ''}${pt.approval ? '님이 결재요청' : ' 지시'}` : ''}</small>
        {cur ? <span className="tl-cur">지금: <TagChip log={cur} />{cur.note && <small> {cur.note}</small>}</span> : <span className="tl-cur muted small">지금 붙은 태그 없음</span>}
      </div>

      {onFlow && !task.done && <FlowBox me={me} task={task} profiles={profiles} ask={tl.askOf(task)} onFlow={onFlow} />}

      {can && !task.done && <div className={`tl-form tdrop ${over ? 'over' : ''}`} {...dropTo(setFiles, setOver)}>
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
        <AttachBox label="서류·사진" files={files} setFiles={setFiles} />
        {err && <small style={{ color: '#e5534b' }}>{err}</small>}
        <div className="tl-acts">
          {cur && <button type="button" className="btn ghost" disabled={busy} onClick={() => send(true)}>문제 해결됨</button>}
          <button type="button" className="btn" disabled={busy} onClick={() => send(false)}>{busy && files.length ? '올리는 중' : tag ? `[${tag.name}] 달기` : '기록 남기기'}</button>
        </div>
        <small className="muted">{profiles[other]?.name ? `${profiles[other].name}님에게 알림이 가요.` : ''}</small>
      </div>}

      <div className="tl-hist">
        <h4>주고받은 기록 {list.length ? `${list.length}건` : ''}</h4>
        {!list.length && <p className="muted small">아직 기록이 없어요.</p>}
        {[...list].reverse().map((l) => (
          <div key={l.id} className={`tl-row ${l.resolved ? 'ok' : ''}`}>
            <span className="tl-when">{when(l.created_at)}</span>
            <span className="tl-who">{profiles[l.user_id]?.name ?? ''}</span>
            {FLOW[l.kind] ? <em className="ttag" style={{ background: FLOW[l.kind].color }}>{FLOW[l.kind].label}</em>
              : l.resolved ? <em className="ttag" style={{ background: '#2e9e5b' }}>해결</em> : l.tag ? <em className="ttag" style={{ background: l.color || '#e5534b' }}>{l.tag}</em> : null}
            <span className="tl-note">{l.meta?.due ? `→ ${when(l.meta.due)} ` : ''}{l.meta?.to ? `→ ${profiles[l.meta.to]?.name ?? ''} ` : ''}{l.note}</span>
            {l.user_id === me.id && <button type="button" className="x" aria-label="기록 지우기" title="지우기" onClick={() => tl.delLog(l)}>×</button>}
            <TaskFiles files={logFiles(l)} />
          </div>
        ))}
      </div>
    </Modal>
  )
}

// 업무 흐름: 담당자 = 못 함·기한 연장 요청·질문 / 지시한 사람 = 연장 승인·거절, 답변, 다른 사람에게 다시 지시, 취소
const pad = (n) => String(n).padStart(2, '0')
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
function FlowBox({ me, task, profiles, ask, onFlow }) {
  const pt = parseTask(task)
  const mine = task.assignee === me.id, gave = task.created_by === me.id && task.assignee !== me.id
  const [mode, setMode] = useState(null)
  const [note, setNote] = useState('')
  const base = pt.dueAt || new Date()
  const [d, setD] = useState(plusWorkdays(1, base))
  const [tm, setTm] = useState(`${pad(base.getHours())}:${pad(base.getMinutes())}`)
  const [to, setTo] = useState('')
  const [files, setFiles] = useState([])
  const [over, setOver] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (!mine && !gave) return null
  const go = async (kind, data = {}) => { setBusy(true); setErr(''); const ok = await onFlow(kind, task, { note, files, ...data }); setBusy(false); if (ok === false) return setErr(files.length ? FILE_ERR : SAVE_ERR); reset() }
  const reset = () => { setMode(null); setNote(''); setFiles([]); setErr('') }
  const people = Object.values(profiles).filter((p) => isPerson(p) && p.id !== task.assignee).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const need = { decline: '못 하는 이유', extend: '연장이 필요한 이유', question: '궁금한 점', answer: '답변', extend_no: '연장이 어려운 이유 (선택)', reassign: '넘기는 이유 (선택)', cancel: '취소 이유 (선택)' }
  const ok = (k) => (k === 'answer' ? note.trim() || files.length : ['decline', 'extend', 'question'].includes(k) ? note.trim() : true) && (k !== 'reassign' || to)
  const who = (id) => profiles[id]?.name ?? ''
  return (
    <div className="flowbox">
      {ask && <div className="flowask" style={{ '--c': FLOW[ask.kind].color }}>
        <b>{who(ask.user_id)}님: {FLOW[ask.kind].label}{ask.user_id !== me.id ? ' (답 필요)' : ' (답 기다리는 중)'}</b>
        <span>{ask.meta?.due ? `새 마감 ${ask.meta.due.slice(5, 10).replace('-', '/')} ${ask.meta.due.slice(11, 16)} · ` : ''}{ask.note}</span>
        {gave && ask.kind === 'extend' && <span className="flowacts">
          <button type="button" className="ta pri" disabled={busy} onClick={() => go('extend_ok', { meta: { due: ask.meta?.due } })}>연장 승인</button>
          <button type="button" className="ta" onClick={() => setMode('extend_no')}>연장 거절</button>
        </span>}
        {ask.user_id !== me.id && ask.kind !== 'extend' && <span className="flowacts"><button type="button" className="ta pri" onClick={() => setMode('answer')}>답변하기</button></span>}
      </div>}
      {!mode && <div className="flowbtns">
        {mine && <>
          {!pt.approval && <button type="button" className="ta" onClick={() => setMode('extend')}>기한 연장 요청</button>}
          <button type="button" className="ta" onClick={() => setMode('question')}>질문하기</button>
          {!pt.approval && <button type="button" className="ta bad" onClick={() => setMode('decline')}>못 하게 됐어요</button>}
        </>}
        {gave && <>
          <button type="button" className="ta" onClick={() => setMode('answer')}>{pt.approval ? '답변하기' : '답변·추가 지시'}</button>
          {!pt.approval && <button type="button" className="ta" onClick={() => setMode('reassign')}>다른 사람에게 다시 지시</button>}
          <button type="button" className="ta bad" onClick={() => setMode('cancel')}>{pt.approval ? '결재 요청 취소' : '업무 취소'}</button>
        </>}
      </div>}
      {mode && <div className={`flowform tdrop ${over ? 'over' : ''}`} {...dropTo(setFiles, setOver)}>
        <b className="small">{FLOW[mode]?.label || '답변'}</b>
        {mode === 'extend' && <div className="row">
          <label>새 마감일<input className="f" type="date" value={d} min={dstr(new Date())} onChange={(e) => setD(e.target.value)} /></label>
          <label>시각<input className="f" type="time" value={tm} onChange={(e) => setTm(e.target.value)} /></label>
        </div>}
        {mode === 'reassign' && <label>새 담당자<select className="f" value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">고르세요</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? `${p.name} (나)` : p.name}</option>)}
        </select></label>}
        <textarea className="f" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={need[mode]} />
        <AttachBox label="서류·사진" files={files} setFiles={setFiles} />
        {err && <small style={{ color: '#e5534b' }}>{err}</small>}
        <div className="tl-acts">
          <button type="button" className="btn ghost" disabled={busy} onClick={reset}>취소</button>
          <button type="button" className={`btn ${mode === 'cancel' || mode === 'decline' ? 'danger' : ''}`} disabled={busy || !ok(mode)}
            onClick={() => go(mode, mode === 'extend' ? { meta: { due: `${d}T${tm}:00` } } : mode === 'reassign' ? { meta: { from: task.assignee, to } } : {})}>
            {busy && files.length ? '올리는 중' : { decline: '못 한다고 알리기', extend: '연장 요청 보내기', question: '질문 보내기', answer: '보내기', extend_no: '연장 거절', reassign: '다시 지시하기', cancel: pt.approval ? '요청 취소하기' : '업무 취소하기' }[mode]}
          </button>
        </div>
        <small className="muted">{mine ? `${who(task.created_by)}님에게 알림이 가요.` : mode === 'reassign' ? '새 담당자에게 업무가 가고, 수락부터 다시 시작해요.' : `${who(task.assignee)}님에게 알림이 가요.`}</small>
      </div>}
    </div>
  )
}
