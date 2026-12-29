// 내 업무 관리: 진행 중(내 업무·내가 지시한 업무)과 완료 기록(달별)을 한곳에서 본다. PC 화면과 휴대폰 업무 탭이 함께 쓴다
import { useState } from 'react'
import { parseTask, urgency, dueLabel, foldTeam, tone, apLabel } from './taskmeta.js'
import { SortBtn, sortTasks, useTaskSort } from './TaskSort.jsx'
import { byMonth } from './biz.js'
import { TagChip } from './TaskLog.jsx'
import { FLOW } from './tasklog.js'
import { TaskFiles } from './Attach.jsx'
import { deptOf } from './config.js'

const sortOpen = (a, b) => (parseTask(a).dueAt?.getTime() ?? Infinity) - (parseTask(b).dueAt?.getTime() ?? Infinity)
const doneAt = (t) => parseTask(t).completedAt || (t.due ? new Date(t.due) : t.created_at ? new Date(t.created_at) : null)

// 진행 중으로 보이는 업무: 안 끝났거나, 내가 지시했고 끝났는데 아직 [확인] 안 한 것
export const openOf = (all, me, tasks = all.filter((t) => !parseTask(t).approval)) => ({
  mine: tasks.filter((t) => t.assignee === me.id && !t.done).sort(sortOpen),
  given: foldTeam(tasks.filter((t) => t.created_by === me.id && t.assignee !== me.id && (!t.done || !parseTask(t).checked) && !isFail(t)).sort(sortOpen))
})
// 결재: 업무와 따로 본다. got 내가 결재할 것 · sent 내가 요청했고 아직 결과를 [확인] 안 한 것 · past 지난 결재(최근 것부터)
export const approvalsOf = (tasks, me) => {
  const list = tasks.filter((t) => parseTask(t).approval && (t.assignee === me.id || t.created_by === me.id))
  const got = list.filter((t) => t.assignee === me.id && parseTask(t).status === 'wait').sort(sortOpen)
  const sent = list.filter((t) => t.created_by === me.id && !(t.done && parseTask(t).checked)).sort(sortOpen)
  const at = (t) => { const p = parseTask(t); return (p.completedAt || p.rejectedAt || new Date(t.created_at)).getTime() }
  return { got, sent, past: list.filter((t) => !got.includes(t) && !sent.includes(t)).sort((a, b) => at(b) - at(a)) }
}
// 실패한 업무: 실패 처리됐거나 (z), 기한 하루가 지나도록 안 끝난 지시 업무. 지시한 업무 목록에서 빠지고 [실패] 칸으로 간다
const isFail = (t) => { const p = parseTask(t); return p.failMarked || p.failed }
export const failsOf = (tasks, me) => foldTeam(tasks.filter((t) => t.created_by === me.id && t.assignee !== me.id && isFail(t))
  .sort((a, b) => (parseTask(b).failedAt?.getTime() ?? parseTask(b).dueAt?.getTime() ?? 0) - (parseTask(a).failedAt?.getTime() ?? parseTask(a).dueAt?.getTime() ?? 0)))

// 우리 팀 업무: 같은 팀원이 맡은(수락한) 팀 업무는 끝날 때까지 팀원 모두가 진행 상황을 본다 (보기만, 버튼은 상황 기록 보기뿐)
export const teamOf = (tasks, me, profiles) => {
  const dept = deptOf(profiles?.[me.id] || me)?.name
  if (!dept) return []
  return tasks.filter((t) => { const p = parseTask(t); return p.group && p.team === dept && p.acceptedAt && !t.done && !p.cancelled && t.assignee !== me.id && t.created_by !== me.id }).sort(sortOpen)
}

export default function TaskBook({ me, isAdmin, tasks, profiles, onTask, onEdit, onDel, seg: seg0 = 'mine', mobile, tl, onLog, onWeekly }) {
  const [seg, setSeg] = useState(seg0)
  const [mon, setMon] = useState(null)
  const sort = useTaskSort()
  const open = openOf(tasks, me)
  const mine = sortTasks(open.mine, sort), given = sortTasks(open.given, sort)
  const ap = approvalsOf(tasks, me), apGot = sortTasks(ap.got, sort), apSent = sortTasks(ap.sent, sort)
  const team = sortTasks(teamOf(tasks, me, profiles), sort)
  const fails = failsOf(tasks, me)
  const failIds = new Set(fails.map((t) => t.id))
  const done = tasks.filter((t) => t.done && (t.assignee === me.id || t.created_by === me.id) && !failIds.has(t.id) && !parseTask(t).approval) // 지시했는데 실패한 건 [실패] 칸에만
  const months = byMonth(done, doneAt)
  const row = (t, kind) => {
    const pt = parseTask(t)
    const tn = tone(t)
    const soon = tn === 'soon' ? (urgency(t) === 'over' ? ' · 기한 지남' : ' · 마감 임박') : ''
    const who = kind === 'team' ? `${profiles[t.assignee]?.name ?? ''}님이 맡음 · ${profiles[t.created_by]?.name ?? ''} 지시` : (t.assignee === me.id ? (t.created_by && t.created_by !== me.id ? `${profiles[t.created_by]?.name ?? ''}${pt.approval ? '님이 결재요청' : ' 지시'}` : '내 일') : t._team ? `${pt.team} 팀 ${t._team}명 · 아직 아무도 안 맡음` : `${pt.approval ? '결재자' : '담당'} ${profiles[t.assignee]?.name ?? ''}`)
      + (pt.team && !t._team && kind !== 'team' ? ` · ${pt.team} 팀 업무` : '')
    const st = kind === 'fail' ? <b>{t.done ? '실패 · 늦게 완료' : pt.failMarked ? '실패' : '실패 예정 (기한 하루 지남)'}{pt.failMarked ? (pt.failAcked ? ' · 인정함' : ' · 인정 안 함') : ''}</b>
      : <><b className="tchip">{pt.approval ? apLabel(pt, t.created_by === me.id) : pt.status === 'rejected' ? (kind === 'mine' ? '거절함' : '거절')
      : pt.status === 'wait' ? '수락 대기' : pt.status === 'done' ? (pt.cancelled ? '취소됨' : pt.checked ? '확인됨' : '완료') : pt.rework ? '보완 요청' : '진행 중'}{soon}</b>{!pt.approval && pt.status === 'rejected' && pt.rejectReason ? ` ${pt.rejectReason}` : ''}</>
    return (
      <div key={t.id} className={`bk ${t.done ? 'done' : ''} t-${tn}`}>
        <div className="bt">{pt.approval && <em className="tag-ap">결재</em>}{pt.failed && <em className="urg fail" title={pt.failMarked ? '실패 처리된 업무' : '기한이 하루 넘게 지났어요'}>실패</em>}{pt.urgent && !t.done && <em className="urg">긴급</em>}{!t.done && <TagChip log={tl?.tagOf(t.id)} onClick={() => onLog?.(t)} />}{!t.done && (() => { const q = tl?.askOf?.(t); return q && <TagChip log={{ tag: FLOW[q.kind].label + (q.user_id !== me.id ? ' · 답 필요' : ''), color: FLOW[q.kind].color, note: q.note }} onClick={() => onLog?.(t)} /> })()}{pt.title}</div>
        {pt.memo && <small className="desc">{pt.memo}</small>}
        <TaskFiles files={t.files} />
        {kind !== 'team' && tl?.reworkOf?.(t) && <div className="rwk"><b>보완할 점</b>{tl.reworkOf(t)}</div>}
        {pt.approval && pt.status === 'rejected' && (tl?.rejectOf?.(t) || pt.rejectReason) && <div className="rwk"><b>반려 이유</b>{tl?.rejectOf?.(t) || pt.rejectReason}</div>}
        <small className={soon ? 'late' : ''}>
          {st} · {who}{kind === 'done'
            ? pt.completedAt && ` · ${pt.approval ? '승인' : '완료'} ${pt.completedAt.getMonth() + 1}/${pt.completedAt.getDate()}`
            : ` · ${dueLabel(t)}`}
        </small>
        <span className="tacts">
          {kind === 'mine' && pt.approval && <>
            <button className="ta pri" onClick={() => onTask('done', t)}>{pt.status === 'rejected' ? '승인으로 바꾸기' : '승인'}</button>
            {pt.status === 'wait' && <button className="ta" onClick={() => onTask('reject', t)}>반려</button>}
          </>}
          {kind === 'mine' && !pt.approval && pt.status === 'wait' && <button className="ta pri" onClick={() => onTask('accept', t)}>수락</button>}
          {kind === 'mine' && !pt.approval && pt.status === 'rejected' && <button className="ta" onClick={() => onTask('accept', t)}>다시 수락</button>}
          {kind === 'mine' && pt.status === 'doing' && <button className="ta pri" onClick={() => onTask('done', t)}>완료</button>}
          {kind === 'given' && pt.status === 'rejected' && <button className="ta pri" onClick={() => onTask('reassign', t)}>{pt.approval ? '다시 요청' : '다시 지시'}</button>}
          {kind === 'given' && pt.status === 'done' && !pt.checked && <>
            <button className="ta pri" onClick={() => onTask('check', t)}>확인</button>
            {!pt.approval && <button className="ta" onClick={() => onTask('rework', t)}>보완 요청</button>}
          </>}
          {kind === 'done' && t.assignee === me.id && <button className="ta" onClick={() => onTask('undo', t)}>{pt.approval ? '승인 취소' : '되돌리기'}</button>}
          {tl?.ready && onLog && (!t.done || (tl.logs[t.id] || []).length > 0) && <button className="ta" onClick={() => onLog(t)}>{t.done ? '기록 보기' : '상황 기록'}{(tl.logs[t.id] || []).length ? ` ${(tl.logs[t.id] || []).length}` : ''}</button>}
          {t.created_by === me.id && !t.done && onEdit && <button className="ta" onClick={() => onEdit(t)}>수정</button>}
          {kind !== 'team' && onDel && (t.created_by === me.id || t.assignee === me.id) && (!pt.failMarked || isAdmin) && <button className="ta" onClick={() => onDel(t.id)}>삭제</button>}
          {((kind === 'given' && !t.done) || kind === 'fail') && !pt.approval && !pt.cancelled && pt.status !== 'rejected' && (pt.failMarked
            ? isAdmin && <button className="ta failbtn" onClick={() => onTask('unfail', t)}>실패 취소</button>
            : <button className="ta failbtn" title="지금 바로 실패로 처리하고 담당자에게 알려요" onClick={() => onTask('fail', t)}>실패</button>)}
        </span>
      </div>
    )
  }
  const cur = months.find((m) => m.key === mon) || null
  return (
    <div className={`tbook ${mobile ? 'm' : ''}`}>
      <div className="seg" role="tablist">
        <button role="tab" aria-selected={seg === 'mine'} className={seg === 'mine' ? 'on' : ''} onClick={() => setSeg('mine')}>내 업무 {mine.length}</button>
        <button role="tab" aria-selected={seg === 'given'} className={seg === 'given' ? 'on' : ''} onClick={() => setSeg('given')}>지시한 업무 {given.length}</button>
        <button role="tab" aria-selected={seg === 'ap'} className={seg === 'ap' ? 'on' : ''} onClick={() => setSeg('ap')}>결재 {apGot.length + apSent.length}</button>
        <button role="tab" aria-selected={seg === 'done'} className={seg === 'done' ? 'on' : ''} onClick={() => setSeg('done')}>완료 기록</button>
        <button role="tab" aria-selected={seg === 'fail'} className={seg === 'fail' ? 'on' : ''} onClick={() => setSeg('fail')}>실패 {fails.length}</button>
        {onWeekly && <button className="wkbtn" onClick={onWeekly} title="지난주 업무 완료율·기한 지난 업무·출장 횟수">주간 리포트</button>}
      </div>
      <div className="tblist">
        {(seg === 'mine' ? mine.length + team.length : seg === 'given' ? given.length : seg === 'ap' ? Math.max(apGot.length, apSent.length) : 0) > 1 && <SortBtn />}
        {seg === 'mine' && (mine.length ? mine.map((t) => row(t, 'mine')) : <p className="empty pad">진행 중인 내 업무가 없어요</p>)}
        {seg === 'mine' && team.length > 0 && <>
          <h4 className="tteam">우리 팀 업무 {team.length} <small>팀원이 맡아서 하는 중 · 끝날 때까지 보여요</small></h4>
          {team.map((t) => row(t, 'team'))}
        </>}
        {seg === 'given' && (given.length ? given.map((t) => row(t, 'given')) : <p className="empty pad">지시하고 진행 중인 업무가 없어요</p>)}
        {seg === 'ap' && <>
          <h4 className="tteam">받은 결재 {apGot.length} <small>내가 승인하거나 반려할 것</small></h4>
          {apGot.length ? apGot.map((t) => row(t, 'mine')) : <p className="empty pad">결재할 것이 없어요</p>}
          <h4 className="tteam">보낸 결재 {apSent.length} <small>내가 결재를 요청한 것</small></h4>
          {apSent.length ? apSent.map((t) => row(t, 'given')) : <p className="empty pad">결재를 기다리는 요청이 없어요</p>}
          {ap.past.length > 0 && <>
            <h4 className="tteam">지난 결재 {ap.past.length}</h4>
            {ap.past.map((t) => row(t, t.done ? 'done' : 'mine'))}
          </>}
        </>}
        {seg === 'fail' && (fails.length ? fails.map((t) => row(t, 'fail')) : <p className="empty pad">실패한 지시 업무가 없어요</p>)}
        {seg === 'done' && (months.length ? <>
          <div className="months">
            <button className={!cur ? 'on' : ''} onClick={() => setMon(null)}>전체</button>
            {months.map((m) => <button key={m.key} className={cur?.key === m.key ? 'on' : ''} onClick={() => setMon(m.key)}>{m.label.replace(/^\d+년 /, (y) => (m.key.startsWith(String(new Date().getFullYear())) ? '' : y))} <small>{m.items.length}</small></button>)}
          </div>
          {(cur ? [cur] : months).map((m) => (
            <section key={m.key} className="tmon">
              <h3>{m.label} <small>완료 {m.items.length}건 · 내 업무 {m.items.filter((t) => t.assignee === me.id).length} · 지시 {m.items.filter((t) => t.assignee !== me.id).length}</small></h3>
              {m.items.map((t) => row(t, 'done'))}
            </section>
          ))}
        </> : <p className="empty pad">완료된 업무가 아직 없어요</p>)}
      </div>
    </div>
  )
}
