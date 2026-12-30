import { supabase } from './supabase.js'
import { unregisterPush } from './platform.js'
import { ChatIcon, SearchIcon, CalIcon, HashIcon, MegaIcon, UserIcon, UsersIcon } from './Icons.jsx'
import { teamOf } from './Dialogs.jsx'
import { REQUEST_ROOM } from './TopBar.jsx'
import Avatar from './Avatar.jsx'
import { today } from './util.js'
import { parseTask, urgency, dueLabel, foldTeam, tone, apLabel } from './taskmeta.js'
import { SortBtn, sortTasks, useTaskSort } from './TaskSort.jsx'
import { deptOf, isPerson, DEPTS } from './config.js'
import { AdminTag } from './AdminDialog.jsx'
import { TagChip } from './TaskLog.jsx'
import { FLOW } from './tasklog.js'
import { approvalsOf } from './TaskBook.jsx'
import { TaskFiles } from './Attach.jsx'
import { useEffect, useRef, useState } from 'react'
import mark from './qm-mark-white.png'
import { useRoomPrefs, toggleRoomPref } from './roomprefs.js'
import { dutyOn } from './duty.js'
import { useAbsent } from './attendance.js'

export default function Sidebar({ me, profiles, rooms, members, tasks, events, view, roomId, unread, go, roomName, isManager, isAdmin, pwReqs, signups = 0, onAdmin, commute, onCommute, onNewRoom, onNewDm, onSearch, onAddTask, onTask, onDelTask, online, onDmWith, onProfile, onAssign, onCall, onPopout, onlineDev, duties, onDuty, onEditTask, onOrder, lastFrom = {}, myOrders = 0, bizReady = false, tl, onLog, cats, onLeave }) {
  const T = today()
  // 남은 시간 표시가 계속 줄어들도록 30초마다 다시 그린다
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(i) }, [])
  const absent = useAbsent(events, cats, profiles)
  const [menu, setMenu] = useState(null) // {id, x, y} 접속 중 사람 오른쪽 클릭 메뉴
  useEffect(() => {
    if (!menu) return
    const off = () => setMenu(null)
    window.addEventListener('click', off); window.addEventListener('keydown', off)
    return () => { window.removeEventListener('click', off); window.removeEventListener('keydown', off) }
  }, [menu])
  // 오늘 당번 칸 접기 (이 PC에 기억). 접어도 내가 당번인 줄은 보인다
  const [dutyFold, setDutyFold] = useState(() => localStorage.getItem('qm-duty-fold') !== '0')
  // 구역 제목을 눌러 접고 편다 (접어도 안 읽은 방은 보인다). 기억해 둔다
  const [folds, setFolds] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('qm-folds') || '[]')) } catch { return new Set() } })
  const toggleFold = (k) => setFolds((x) => { const n = new Set(x); n.has(k) ? n.delete(k) : n.add(k); localStorage.setItem('qm-folds', JSON.stringify([...n])); return n })
  const shown = (k, list) => (folds.has(k) ? list.filter((r) => unread[r?.id] > 0) : list)
  const FoldH = ({ k, children, n }) => (
    <button className="fold" onClick={() => toggleFold(k)} aria-expanded={!folds.has(k)} title={folds.has(k) ? '펼치기' : '접기'}>
      <span className={`chev ${folds.has(k) ? '' : 'open'}`}>›</span>{children}{folds.has(k) && n > 0 && <span className="n fn">{n}</span>}
    </button>
  )
  const unreadIn = (list) => list.reduce((a, r) => a + (unread[r?.id] || 0), 0)
  const toggleDutyFold = () => setDutyFold((x) => { localStorage.setItem('qm-duty-fold', x ? '0' : '1'); return !x })
  const upcoming = events.filter((e) => e.date >= T).length
  const totalUnread = rooms.reduce((a, r) => a + (unread[r.id] || 0), 0)
  const unreadRooms = rooms.filter((r) => unread[r.id] > 0 && r.name !== REQUEST_ROOM).sort((a, b) => unread[b.id] - unread[a.id]).slice(0, 10)
  // 단체방은 마지막으로 보낸 사람 얼굴을 보여 준다 (켜기 전에 온 메시지는 서버에서 한 번 읽어 온다)
  const [lastSeen, setLastSeen] = useState({})
  const needLast = unreadRooms.filter((r) => r.type !== 'dm' && !lastFrom[r.id] && !(r.id in lastSeen)).map((r) => r.id).join(',')
  useEffect(() => {
    if (!needLast) return
    for (const rid of needLast.split(',')) {
      supabase.from('messages').select('user_id').eq('room_id', rid).neq('user_id', me.id).order('created_at', { ascending: false }).limit(1)
        .then(({ data }) => setLastSeen((x) => ({ ...x, [rid]: data?.[0]?.user_id || null })))
    }
  }, [needLast, me.id])
  const sort = useTaskSort()
  const mine = sortTasks(tasks.filter((t) => t.assignee === me.id && !t.done && !parseTask(t).approval), sort) // 끝난 업무는 [내 업무 관리]에서
  const given = sortTasks(foldTeam(tasks.filter((t) => t.created_by === me.id && t.assignee !== me.id && !(t.done && parseTask(t).checked) && !parseTask(t).approval)), sort)
  const ap = approvalsOf(tasks, me), apGot = sortTasks(ap.got, sort), apSent = sortTasks(ap.sent, sort) // 결재는 업무와 따로
  const myProfile = profiles[me.id]

  const onlineList = Object.values(profiles).filter((p) => online.has(p.id) && deptOf(p) && isPerson(p))
    .sort((a, b) => (a.id === me.id) - (b.id === me.id) || a.name.localeCompare(b.name, 'ko'))
  // 방 고정(맨 위로)·알림 끄기. 방 이름을 오른쪽 클릭해서 바꾼다
  const { pins, mutes } = useRoomPrefs()
  const [rmenu, setRmenu] = useState(null) // {id, x, y}
  useEffect(() => {
    if (!rmenu) return
    const off = () => setRmenu(null)
    window.addEventListener('click', off); window.addEventListener('keydown', off)
    return () => { window.removeEventListener('click', off); window.removeEventListener('keydown', off) }
  }, [rmenu])
  rooms = [...rooms].sort((a, b) => pins.has(b.id) - pins.has(a.id))
  const notice = rooms.filter((r) => r.type === 'notice')
  const teams = rooms.filter((r) => teamOf(r))
  // 전체 대화방(open)은 공지 바로 아래에 둔다
  const openRooms = rooms.filter((r) => r.type === 'open' && !teamOf(r) && r.name !== REQUEST_ROOM)
  const project = rooms.filter((r) => r.type === 'project' && !teamOf(r)) // 업데이트 요청은 맨 위 버튼으로만
  const dmRooms = rooms.filter((r) => r.type === 'dm')
  // 1:1 대화: 가입한 직원 모두를 보여 주고, 자주(최근에 많이) 대화한 사람부터 놓는다
  const dmKey = dmRooms.map((r) => r.id).join(',')
  const [dmScore, setDmScore] = useState({}) // roomId -> 최근 메시지 수
  useEffect(() => {
    if (!dmKey) return
    let dead = false
    const load = async () => {
      const { data } = await supabase.from('messages').select('room_id,created_at').in('room_id', dmKey.split(',')).order('created_at', { ascending: false }).limit(2000)
      if (dead || !data) return
      const sc = {}
      for (const m of data) { const x = (sc[m.room_id] ||= { n: 0, last: m.created_at }); x.n++ }
      setDmScore(sc)
    }
    load()
    const i = setInterval(load, 5 * 60000)
    return () => { dead = true; clearInterval(i) }
  }, [dmKey])
  const otherOf = (r) => (members[r.id] || []).find((m) => m.user_id !== me.id)?.user_id
  const dmWith = {}
  for (const r of dmRooms) { const o = otherOf(r); if (o && !dmWith[o]) dmWith[o] = r }
  const score = (r) => { const x = r && dmScore[r.id]; return x ? x.n + (Date.now() - new Date(x.last) < 3 * 86400000 ? 20 : 0) : 0 }
  const dmPeople = Object.values(profiles).filter((p) => p.id !== me.id && deptOf(p) && isPerson(p))
    .sort((a, b) => pins.has(dmWith[b.id]?.id) - pins.has(dmWith[a.id]?.id) || (unread[dmWith[b.id]?.id] || 0) - (unread[dmWith[a.id]?.id] || 0) || score(dmWith[b.id]) - score(dmWith[a.id]) || !!dmWith[b.id] - !!dmWith[a.id] || a.name.localeCompare(b.name, 'ko'))

  const RoomBtn = ({ r, icon }) => {
    let ic = icon
    if (r.type === 'dm') {
      const other = (members[r.id] || []).find((m) => m.user_id !== me.id)
      ic = <Avatar p={profiles[other?.user_id]} small online={online.has(other?.user_id)} />
    }
    return (
      <button className={`nav ${view === 'chat' && roomId === r.id ? 'on' : ''} ${mutes.has(r.id) ? 'muted' : ''}`} onClick={() => go('chat', r.id)}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setRmenu({ id: r.id, x: e.clientX, y: e.clientY }) }}
        onDoubleClick={() => onPopout?.(r.id)} title={(r.description ? r.description + ' · ' : '') + (onPopout ? '더블클릭하면 따로 띄워요' : '')}>
        {ic}<span className="nm">{roomName(r)}</span>
        {pins.has(r.id) && <span className="rflag" title="맨 위에 고정한 방">📌</span>}
        {mutes.has(r.id) && <span className="rflag" title="알림 끈 방">🔕</span>}
        {unread[r.id] > 0 && <span className={`n ${mutes.has(r.id) ? 'soft' : ''}`}>{unread[r.id] > 99 ? '99+' : unread[r.id]}</span>}
      </button>
    )
  }

  // 업무 한 줄. 체크박스 대신 상태에 맞는 버튼 (수락 → 완료). 지시한 사람은 수락·완료 여부를 본다
  const hm2 = (d) => d && `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const Task = ({ t, who, gave }) => {
    const pt = parseTask(t)
    const lv = urgency(t, now)
    const late = lv === 'over'
    const tn = tone(t, now)
    const label = pt.approval ? apLabel(pt, gave) : pt.status === 'wait' ? (gave ? '수락 전' : '수락 대기')
      : pt.status === 'rejected' ? (gave ? '거절' : '거절함')
      : pt.status === 'done' ? (pt.cancelled ? '취소됨' : `완료 ${gave ? hm2(pt.completedAt) || '' : ''}`)
      : pt.rework ? '보완 요청' : gave && pt.acceptedAt ? `진행 중 · ${hm2(pt.acceptedAt)} 수락` : '진행 중'
    const state = <><b className="tchip">{label}</b>{!pt.approval && pt.status === 'rejected' && pt.rejectReason ? `${pt.rejectReason} · ` : ''}</>
    return (
      <div className={`task ${t.done ? 'done' : ''} t-${tn} ${tn === 'soon' ? 'lv-' + lv : ''}`} onDoubleClick={() => t.created_by === me.id && !t.done && onEditTask?.(t)}>
        <span className="tbody">
          <span className="tt">{pt.approval && <em className="tag-ap">결재</em>}{pt.failed ? <em className="tag-over fail">실패</em> : late && <em className="tag-over">기한 지남</em>}{pt.urgent && !t.done && <em className="tag-urgent">긴급</em>}{!t.done && <TagChip log={tl?.tagOf(t.id)} onClick={() => onLog?.(t)} />}{!t.done && (() => { const q = tl?.askOf?.(t); return q && <TagChip log={{ tag: FLOW[q.kind].label + (q.user_id !== me.id ? ' · 답 필요' : ''), color: FLOW[q.kind].color, note: q.note }} onClick={() => onLog?.(t)} /> })()}{pt.title}</span>
          {pt.memo && <small>{pt.memo}</small>}
          <TaskFiles files={t.files} />
          {tl?.reworkOf?.(t) && <span className="rwk"><b>보완할 점</b>{tl.reworkOf(t)}</span>}
          {pt.approval && pt.status === 'rejected' && (tl?.rejectOf?.(t) || pt.rejectReason) && <span className="rwk"><b>반려 이유</b>{tl?.rejectOf?.(t) || pt.rejectReason}</span>}
          <small>{state}{who && <>{who} · </>}<b className="cd">{dueLabel(t, now)}</b></small>
          <span className="tacts">
            {!gave && pt.approval && !t.done && <>
              <button className="ta pri" onClick={() => onTask('done', t)}>{pt.status === 'rejected' ? '승인으로 바꾸기' : '승인'}</button>
              {pt.status === 'wait' && <button className="ta" onClick={() => onTask('reject', t)}>반려</button>}
            </>}
            {!gave && !pt.approval && pt.status === 'wait' && <button className="ta pri" onClick={() => onTask('accept', t)}>수락</button>}
            {!gave && pt.status === 'doing' && <button className="ta" onClick={() => onTask('done', t)}>완료</button>}
            {!gave && pt.status === 'done' && <button className="ta ghost" onClick={() => onTask('undo', t)}>되돌리기</button>}
            {!gave && !pt.approval && pt.status === 'rejected' && <button className="ta" onClick={() => onTask('accept', t)}>다시 수락</button>}
            {gave && pt.status === 'rejected' && <button className="ta pri" title={pt.approval ? '고친 뒤 결재를 다시 요청해요' : '담당자에게 다시 수락을 받아요'} onClick={() => onTask('reassign', t)}>{pt.approval ? '다시 요청' : '다시 지시'}</button>}
            {gave && pt.status === 'done' && <>
              <button className="ta pri" onClick={() => onTask('check', t)}>확인</button>
              {!pt.approval && <button className="ta ghost" onClick={() => onTask('rework', t)}>보완 요청</button>}
            </>}
            {tl?.ready && onLog && (pt.approval || pt.status !== 'wait') && <button className="ta ghost" title="문제·진행 상황을 태그와 메모로 남겨요" onClick={() => onLog(t)}>상황{(tl.logs[t.id] || []).length ? ` ${(tl.logs[t.id] || []).length}` : ''}</button>}
            {gave && !t.done && !pt.approval && !pt.cancelled && pt.status !== 'rejected' && (pt.failMarked
              ? isAdmin && <button className="ta ghost failbtn" onClick={() => onTask('unfail', t)}>실패 취소</button>
              : late && <button className="ta ghost failbtn" title="지금 바로 실패로 처리하고 담당자에게 알려요" onClick={() => onTask('fail', t)}>실패</button>)}
          </span>
        </span>
        {t.created_by === me.id && !t.done && onEditTask && <button className="x ed" aria-label="업무 수정" title="수정" onClick={() => onEditTask(t)}>✎</button>}
        {(t.created_by === me.id) && (!pt.failMarked || isAdmin) && <button className="x" aria-label="업무 삭제" onClick={() => onDelTask(t.id)}>×</button>}
      </div>
    )
  }

  // 왼쪽 목록에서 방을 누른 뒤 ↑/↓ 키로 위·아래 방으로 옮겨 간다 (목록에 보이는 순서대로, 아직 대화방이 없는 사람은 건너뛴다)
  const navOrder = [
    ...shown('notice', notice), ...shown('notice', openRooms), ...shown('team', teams), ...shown('project', project),
    ...dmPeople.filter((p) => !folds.has('dm') || unread[dmWith[p.id]?.id] > 0).map((p) => dmWith[p.id]).filter(Boolean),
    ...shown('dm', dmRooms).filter((r) => !dmPeople.some((p) => dmWith[p.id] === r)),
  ].map((r) => r.id)
  const asideRef = useRef(null)
  const navRef = useRef({})
  navRef.current = { order: navOrder, view, roomId, go }
  useEffect(() => {
    let inSide = false // 마지막으로 누른 곳이 왼쪽 목록일 때만 화살표를 쓴다 (채팅 화면 스크롤은 그대로)
    const down = (e) => { inSide = !!asideRef.current?.contains(e.target) }
    const key = (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      if (!inSide || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return
      const a = document.activeElement
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return
      if (document.querySelector('dialog[open], [role="dialog"], [role="menu"]')) return
      const { order, view, roomId, go } = navRef.current
      if (view !== 'chat') return
      const i = order.indexOf(roomId)
      if (i < 0) return
      const j = i + (e.key === 'ArrowDown' ? 1 : -1)
      if (j < 0 || j >= order.length) return
      e.preventDefault()
      go('chat', order[j])
      setTimeout(() => asideRef.current?.querySelector('.nav.on')?.scrollIntoView({ block: 'nearest' }), 0)
    }
    window.addEventListener('mousedown', down, true); window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key) }
  }, [])

  return (
    <aside ref={asideRef}>
      <div className="brand"><span className="logo"><img src={mark} alt="QM" /></span><span className="bt">큐엠톡<small>QUALIFIED MEASUREMENT</small></span></div>
      <button className={`nav ${view === 'chat' ? 'on-soft' : ''}`} onClick={() => go('chat')}><ChatIcon />채팅{totalUnread > 0 && <span className="n">{totalUnread > 99 ? '99+' : totalUnread}</span>}</button>
      {/* 안 읽은 대화: 보낸 사람(1:1 은 상대, 단체방은 마지막으로 보낸 사람) 동그라미에 안 읽은 수. 누르면 그 방으로 */}
      {unreadRooms.length > 0 && (
        <div className="unreadbar">
          {unreadRooms.map((r) => {
            const who = r.type === 'dm' ? profiles[otherOf(r)] : profiles[lastFrom[r.id] || lastSeen[r.id]]
            const n = unread[r.id]
            return (
              <button key={r.id} type="button" className="ub" onClick={() => go('chat', r.id)} title={`${roomName(r)} · 안 읽은 메시지 ${n}개`}>
                {who ? <Avatar p={who} /> : <span className="av ubroom">{r.type === 'notice' ? '공' : (roomName(r) || '#')[0]}</span>}
                <b>{n > 99 ? '99+' : n}</b>
                <small>{r.type === 'dm' ? who?.name : roomName(r)}</small>
              </button>
            )
          })}
        </div>
      )}
      <button className="nav" onClick={onSearch} title="내가 들어가 있는 모든 방에서 글과 파일 이름을 찾아요"><SearchIcon />전체 검색</button>
      <button className={`nav ${view === 'cal' ? 'on' : ''}`} onClick={() => go('cal')}><CalIcon />캘린더{upcoming > 0 && <span className="n soft">{upcoming}</span>}</button>
      {bizReady && <button className={`nav ${view === 'orders' ? 'on' : ''}`} onClick={() => go('orders')} title="업체 - 현장 - 발주내용, 담당자·납품날짜"><span className="navic" aria-hidden>📦</span>큐엠 발주 현황{myOrders > 0 && <span className="n">{myOrders}</span>}</button>}
      <button className={`nav ${view === 'tasks' ? 'on' : ''}`} onClick={() => go('tasks')} title="진행 중·완료 업무를 달별로"><span className="navic" aria-hidden>✅</span>내 업무 관리</button>

      {commute?.ready && <button className="nav" onClick={onCommute} title="출근·퇴근 기록과 회사·현장 관리"><span className="navic" aria-hidden>🕘</span>출퇴근</button>}

      {duties && <>
        <h2>
          <button className="fold" onClick={toggleDutyFold} aria-expanded={!dutyFold} title={dutyFold ? '펼치기' : '접기'}>
            <span className={`chev ${dutyFold ? '' : 'open'}`}>›</span>오늘 당번
          </button>
          <button onClick={onDuty} aria-label="당번 관리">⋯</button>
        </h2>
        {duties.filter((t) => !dutyFold || dutyOn(t, T) === me.id).map((t) => {
          const id = dutyOn(t, T)
          return (
            <button key={t.id} className={`nav duty-nav ${id === me.id ? 'mine' : ''}`} onClick={onDuty} title="눌러서 당번 명단 보기">
              <span className="demo">{t.emoji}</span><span className="nm">{dutyFold ? `오늘 ${t.name} 당번이에요` : t.name}</span>
              {!dutyFold && <small>{id ? (id === me.id ? '나' : profiles[id]?.name ?? '') : '-'}</small>}
            </button>
          )
        })}
        {!dutyFold && !duties.length && <p className="empty">⋯ 를 눌러 당번을 정해 보세요</p>}
      </>}

      <h2><FoldH k="notice" n={unreadIn([...notice, ...openRooms])}>공지</FoldH> {isManager && <button onClick={() => onNewRoom('notice')} aria-label="공지방 만들기">+</button>}</h2>
      {shown('notice', notice).map((r) => <RoomBtn key={r.id} r={r} icon={<MegaIcon />} />)}
      {shown('notice', openRooms).map((r) => <RoomBtn key={r.id} r={r} icon={<HashIcon />} />)}
      {!notice.length && !folds.has('notice') && <p className="empty">공지방이 없어요</p>}

      <h2><FoldH k="team" n={unreadIn(teams)}>팀</FoldH> <button onClick={() => onNewRoom('team')} aria-label="팀 채팅방 만들기">+</button></h2>
      {shown('team', teams).map((r) => <RoomBtn key={r.id} r={r} icon={<UsersIcon />} />)}
      {!teams.length && !folds.has('team') && <p className="empty">+ 를 눌러 팀 채팅방을 만들어 보세요</p>}

      <h2><FoldH k="project" n={unreadIn(project)}>프로젝트 · 현장</FoldH> <button onClick={() => onNewRoom('project')} aria-label="채팅방 만들기">+</button></h2>
      {shown('project', project).map((r) => <RoomBtn key={r.id} r={r} icon={<HashIcon />} />)}
      {!project.length && !folds.has('project') && <p className="empty">+ 를 눌러 방을 만들어 보세요</p>}

      <h2><FoldH k="dm" n={unreadIn(dmRooms)}>1:1 대화</FoldH> <button onClick={onNewDm} aria-label="1:1 대화 시작">+</button></h2>
      {dmPeople.filter((p) => !folds.has('dm') || unread[dmWith[p.id]?.id] > 0).map((p) => dmWith[p.id]
        ? <RoomBtn key={p.id} r={dmWith[p.id]} icon={<UserIcon />} />
        : <button key={p.id} className="nav dmnew" onClick={() => onDmWith?.(p.id)} title={`${p.name}님과 1:1 대화 시작 · 오른쪽 클릭: 부르기, 업무 지시`}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ id: p.id, x: e.clientX, y: e.clientY }) }}>
            <Avatar p={p} small online={online.has(p.id)} /><span className="nm">{p.name}</span><small>{deptOf(p)?.name}</small>
          </button>)}
      {shown('dm', dmRooms).filter((r) => !dmPeople.some((p) => dmWith[p.id] === r)).map((r) => <RoomBtn key={r.id} r={r} icon={<UserIcon />} />)}
      {!dmPeople.length && !dmRooms.length && !folds.has('dm') && <p className="empty">+ 를 눌러 대화를 시작하세요</p>}

      <h2><FoldH k="mine" n={mine.length}>내 업무</FoldH> <span className="h2b">{mine.length > 1 && !folds.has('mine') && <SortBtn />}{onOrder && <button className="ord" onClick={onOrder} title="발주 등록: 현장·품목·수량을 적고 담당자에게 업무로 줘요">발주</button>}<button onClick={onAddTask} aria-label="업무 추가">+</button></span></h2>
      {folds.has('mine') ? null : mine.length ? mine.map((t) => <Task key={t.id} t={t} who={t.created_by !== me.id ? `${profiles[t.created_by]?.name ?? ''} 지시` : ''} />)
        : <p className="empty">맡은 업무가 없어요</p>}
      {given.length > 0 && <>
        <h2><FoldH k="given" n={given.length}>내가 지시한 업무</FoldH>{given.length > 1 && !folds.has('given') && <SortBtn />}</h2>
        {!folds.has('given') && given.map((t) => <Task key={t.id} t={t} gave who={t._team ? `${parseTask(t).team} 팀 ${t._team}명 · 아무도 안 맡음` : `담당 ${profiles[t.assignee]?.name ?? ''}`} />)}
      </>}
      {apGot.length + apSent.length > 0 && <>
        <h2><FoldH k="ap" n={apGot.length + apSent.length}>결재</FoldH></h2>
        {!folds.has('ap') && apGot.map((t) => <Task key={t.id} t={t} who={`${profiles[t.created_by]?.name ?? ''}님이 결재요청`} />)}
        {!folds.has('ap') && apSent.map((t) => <Task key={t.id} t={t} gave who={`결재자 ${profiles[t.assignee]?.name ?? ''}`} />)}
      </>}

      <h2><FoldH k="absent">출근 안 함 {absent.now.length}명</FoldH> <button onClick={onLeave} aria-label="월차·반차 등록" title="월차·반차, 야간 후 출근 등록">+</button></h2>
      {!folds.has('absent') && (absent.now.length + absent.later.length > 0 ? <div className="online compact absent">
        {[...absent.now, ...absent.later].map((x) => (
          <button key={x.id} className={`ochip ${x.id === me.id ? 'me' : ''} ${absent.later.includes(x) ? 'later' : ''}`}
            onClick={(e) => { e.stopPropagation(); setMenu({ id: x.id, x: e.clientX, y: e.clientY }) }}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ id: x.id, x: e.clientX, y: e.clientY }) }}
            title={`${x.p.name} · ${x.label}${absent.later.includes(x) ? ` (${Math.floor(x.from)}시${x.from % 1 ? ` ${Math.round(x.from % 1 * 60)}분` : ''}부터)` : ''}`}>
            <i className="odot" style={{ background: deptOf(x.p)?.color || '#888' }} /><span className="nm">{x.p.name}</span><small>{x.label}</small>
          </button>
        ))}
      </div> : <p className="empty">오늘 등록된 사람이 없어요</p>)}

      <h2><FoldH k="online">접속 중 {onlineList.length}명</FoldH></h2>
      {!folds.has('online') && <div className="online compact">
        {onlineList.map((p) => (
          <button key={p.id} className={`ochip ${p.id === me.id ? 'me' : ''}`}
            onClick={(e) => { e.stopPropagation(); setMenu({ id: p.id, x: e.clientX, y: e.clientY }) }}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ id: p.id, x: e.clientX, y: e.clientY }) }}
            title={`${p.name}${p.id === me.id ? ' (나)' : ''} · ${deptOf(p)?.name || ''} · 누르거나 오른쪽 클릭: 부르기, 업무 지시, 1:1 대화`}>
            <i className="odot" style={{ background: deptOf(p)?.color || p.color || '#888' }} /><span className="nm">{p.name}</span>{(() => { const d = onlineDev?.[p.id]; return d && <i className={`dv ${d.has('m') && !d.has('pc') ? 'm' : ''}`} title={d.has('m') && d.has('pc') ? 'PC·모바일' : d.has('m') ? '모바일' : 'PC'}>{d.has('pc') && d.has('m') ? 'PM' : d.has('m') ? 'M' : 'P'}</i> })()}
          </button>
        ))}
      </div>}

      {menu && (
        <div className="ctx" role="menu" style={{ left: Math.min(menu.x, window.innerWidth - 200), top: Math.min(menu.y, window.innerHeight - 200) }} onClick={(e) => e.stopPropagation()}>
          <div className="ctxh">{profiles[menu.id]?.name}{menu.id === me.id ? ' (나)' : ''}</div>
          {menu.id !== me.id && <button role="menuitem" onClick={() => { onCall(menu.id); setMenu(null) }}>부르기</button>}
          <button role="menuitem" onClick={() => { onAssign(menu.id); setMenu(null) }}>{menu.id === me.id ? '내 업무 추가' : '업무 지시하기'}</button>
          {menu.id !== me.id && <button role="menuitem" onClick={() => { onDmWith(menu.id); setMenu(null) }}>1:1 대화</button>}
        </div>
      )}
      {rmenu && (
        <div className="ctx" role="menu" style={{ left: Math.min(rmenu.x, window.innerWidth - 200), top: Math.min(rmenu.y, window.innerHeight - 150) }} onClick={(e) => e.stopPropagation()}>
          <div className="ctxh">{(() => { const r = rooms.find((x) => x.id === rmenu.id); return r ? roomName(r) : '' })()}</div>
          <button role="menuitem" onClick={() => { toggleRoomPref('pin', rmenu.id); setRmenu(null) }}>{pins.has(rmenu.id) ? '고정 풀기' : '맨 위에 고정'}</button>
          {(() => {
            const r = rooms.find((x) => x.id === rmenu.id)
            const ids = r && r.type !== 'dm' ? (members[r.id] || []).map((m) => m.user_id).filter((id) => id !== me.id && isPerson(profiles[id])) : []
            const d = teamOf(r) && DEPTS.find((x) => x.name === teamOf(r))
            const mates = d ? Object.values(profiles).filter((p) => isPerson(p) && p.color === d.color && p.id !== me.id).length : 0
            const teamBtn = mates > 0 && <button role="menuitem" onClick={() => { onAssign(`team:${d.color}`); setRmenu(null) }}>{d.name} 업무 지시하기</button>
            if (ids.length) return <><button role="menuitem" onClick={() => { onCall(ids, roomName(r)); setRmenu(null) }}>전원 부르기 ({ids.length}명)</button>{teamBtn}</>
            if (teamBtn) return teamBtn
            // 1:1 대화: 그 사람 부르기·업무 지시
            const o = r?.type === 'dm' ? (members[r.id] || []).find((m) => m.user_id !== me.id)?.user_id : null
            return o && <>
              <button role="menuitem" onClick={() => { onCall(o); setRmenu(null) }}>부르기</button>
              <button role="menuitem" onClick={() => { onAssign(o); setRmenu(null) }}>업무 지시하기</button>
            </>
          })()}
          <button role="menuitem" onClick={() => { toggleRoomPref('mute', rmenu.id); setRmenu(null) }}>{mutes.has(rmenu.id) ? '알림 켜기' : '알림 끄기'}</button>
          {onPopout && <button role="menuitem" onClick={() => { onPopout(rmenu.id); setRmenu(null) }}>따로 띄우기</button>}
        </div>
      )}
      <div className="me">
        <button className="mebtn" onClick={onProfile} title="내 프로필, 사진 바꾸기"><Avatar p={myProfile} online /></button>
        <div className="who">{myProfile?.name ?? ''}{isAdmin && <AdminTag />}<small>{deptOf(myProfile)?.name ?? ''}</small></div>
        {isAdmin && <button className="link" onClick={onAdmin} title="가입자 목록 보고 관리하기">가입자 관리{pwReqs + signups > 0 && ` (${pwReqs + signups})`}</button>}
        <button className="link" onClick={() => unregisterPush(supabase).finally(() => supabase.auth.signOut())}>로그아웃</button>
      </div>
    </aside>
  )
}

// 접속 기기 표시: PC / 모바일 / PC·모바일
export function DevTag({ d, me }) {
  if (!d || me) return null
  const t = d.has('m') && d.has('pc') ? 'PC·모바일' : d.has('m') ? '모바일' : 'PC'
  return <span className={`devtag ${d.has('m') ? 'm' : ''}`}>{t}</span>
}
