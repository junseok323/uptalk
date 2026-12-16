import { supabase } from './supabase.js'
import { ChatIcon, CalIcon, HashIcon, MegaIcon, UserIcon, SunIcon, MoonIcon, DesktopIcon } from './Icons.jsx'
import Avatar from './Avatar.jsx'
import { fmt, today } from './util.js'
import { deptOf } from './config.js'
import { useTheme } from './theme.js'
import { useEffect, useState } from 'react'
import { desktop } from './util.js'
import mark from './qm-mark.png'

export default function Sidebar({ me, profiles, rooms, members, tasks, events, view, roomId, unread, go, roomName, isManager, onNewRoom, onNewDm, onAddTask, onToggleTask, onDelTask, online, onDmWith, onProfile, onAssign }) {
  const T = today()
  const [theme, toggleTheme] = useTheme()
  const [toast, setToast] = useState('')
  const [menu, setMenu] = useState(null) // {id, x, y} 접속 중 사람 오른쪽 클릭 메뉴
  useEffect(() => {
    if (!menu) return
    const off = () => setMenu(null)
    window.addEventListener('click', off); window.addEventListener('keydown', off)
    return () => { window.removeEventListener('click', off); window.removeEventListener('keydown', off) }
  }, [menu])
  const makeShortcut = async () => {
    const r = await desktop.createShortcut()
    setToast(r.message); setTimeout(() => setToast(''), 3000)
  }
  const upcoming = events.filter((e) => e.date >= T).length
  const totalUnread = rooms.reduce((a, r) => a + (unread[r.id] || 0), 0)
  const mine = tasks.filter((t) => t.assignee === me.id)
    .sort((a, b) => a.done - b.done || (a.due || '9').localeCompare(b.due || '9'))
  const given = tasks.filter((t) => t.created_by === me.id && t.assignee !== me.id && !t.done)
  const myProfile = profiles[me.id]

  const onlineList = Object.values(profiles).filter((p) => online.has(p.id) && deptOf(p))
    .sort((a, b) => (a.id === me.id) - (b.id === me.id) || a.name.localeCompare(b.name, 'ko'))
  const notice = rooms.filter((r) => r.type === 'notice')
  const project = rooms.filter((r) => r.type === 'project' || r.type === 'open')
  const dms = rooms.filter((r) => r.type === 'dm')

  const RoomBtn = ({ r, icon }) => {
    let ic = icon
    if (r.type === 'dm') {
      const other = (members[r.id] || []).find((m) => m.user_id !== me.id)
      ic = <Avatar p={profiles[other?.user_id]} small online={online.has(other?.user_id)} />
    }
    return (
      <button className={`nav ${view === 'chat' && roomId === r.id ? 'on' : ''}`} onClick={() => go('chat', r.id)} title={r.description || ''}>
        {ic}<span className="nm">{roomName(r)}</span>{unread[r.id] > 0 && <span className="n">{unread[r.id] > 99 ? '99+' : unread[r.id]}</span>}
      </button>
    )
  }

  const Task = ({ t, who }) => {
    const late = !t.done && t.due && t.due < T
    return (
      <label className={`task ${t.done ? 'done' : ''}`}>
        <input type="checkbox" checked={t.done} onChange={() => onToggleTask(t)} />
        <span>
          {t.title.split('\n')[0]}
          {t.title.includes('\n') && <small>{t.title.split('\n').slice(1).join(' ')}</small>}
          <small className={late ? 'late' : ''}>
            {[who, t.due && fmt(t.due) + (late ? ' · 지남' : t.due === T ? ' · 오늘' : '')].filter(Boolean).join(' · ')}
          </small>
        </span>
        <button className="x" aria-label="업무 삭제" onClick={(e) => { e.preventDefault(); onDelTask(t.id) }}>×</button>
      </label>
    )
  }

  return (
    <aside>
      <div className="brand"><span className="logo"><img src={mark} alt="QM" /></span><span>업무톡<small>Qualified Measurement</small></span></div>
      <button className={`nav ${view === 'chat' ? 'on-soft' : ''}`} onClick={() => go('chat')}><ChatIcon />채팅{totalUnread > 0 && <span className="n">{totalUnread > 99 ? '99+' : totalUnread}</span>}</button>
      <button className={`nav ${view === 'cal' ? 'on' : ''}`} onClick={() => go('cal')}><CalIcon />캘린더{upcoming > 0 && <span className="n soft">{upcoming}</span>}</button>

      <h2>공지 {isManager && <button onClick={() => onNewRoom('notice')} aria-label="공지방 만들기">+</button>}</h2>
      {notice.map((r) => <RoomBtn key={r.id} r={r} icon={<MegaIcon />} />)}
      {!notice.length && <p className="empty">공지방이 없어요</p>}

      <h2>프로젝트 · 현장 <button onClick={() => onNewRoom('project')} aria-label="채팅방 만들기">+</button></h2>
      {project.map((r) => <RoomBtn key={r.id} r={r} icon={<HashIcon />} />)}
      {!project.length && <p className="empty">+ 를 눌러 방을 만들어 보세요</p>}

      <h2>1:1 대화 <button onClick={onNewDm} aria-label="1:1 대화 시작">+</button></h2>
      {dms.map((r) => <RoomBtn key={r.id} r={r} icon={<UserIcon />} />)}
      {!dms.length && <p className="empty">+ 를 눌러 대화를 시작하세요</p>}

      <h2>접속 중 {onlineList.length}명</h2>
      <div className="online">
        {onlineList.map((p) => (
          <button key={p.id} className="nav person"
            onClick={(e) => { e.stopPropagation(); setMenu({ id: p.id, x: e.clientX, y: e.clientY }) }}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ id: p.id, x: e.clientX, y: e.clientY }) }}
            title="누르거나 오른쪽 클릭: 업무 지시, 1:1 대화">
            <Avatar p={p} small online /><span className="nm">{p.name}{p.id === me.id ? ' (나)' : ''}</span><small>{deptOf(p)?.name}</small>
          </button>
        ))}
      </div>

      <h2>내 업무 <button onClick={onAddTask} aria-label="업무 추가">+</button></h2>
      {mine.length ? mine.map((t) => <Task key={t.id} t={t} who={t.created_by !== me.id ? `${profiles[t.created_by]?.name ?? ''} 지시` : ''} />)
        : <p className="empty">맡은 업무가 없어요</p>}
      {given.length > 0 && <>
        <h2>내가 지시한 업무</h2>
        {given.map((t) => <Task key={t.id} t={t} who={`담당 ${profiles[t.assignee]?.name ?? ''}`} />)}
      </>}

      {desktop?.createShortcut && (
        <button className="nav shortcut" onClick={makeShortcut}><DesktopIcon />바탕화면 바로가기 만들기</button>
      )}
      {toast && <p className="toast" role="status">{toast}</p>}
      {menu && (
        <div className="ctx" role="menu" style={{ left: Math.min(menu.x, window.innerWidth - 200), top: Math.min(menu.y, window.innerHeight - 110) }} onClick={(e) => e.stopPropagation()}>
          <div className="ctxh">{profiles[menu.id]?.name}{menu.id === me.id ? ' (나)' : ''}</div>
          <button role="menuitem" onClick={() => { onAssign(menu.id); setMenu(null) }}>{menu.id === me.id ? '내 업무 추가' : '업무 지시하기'}</button>
          {menu.id !== me.id && <button role="menuitem" onClick={() => { onDmWith(menu.id); setMenu(null) }}>1:1 대화</button>}
        </div>
      )}
      <div className="me">
        <button className="mebtn" onClick={onProfile} title="내 프로필, 사진 바꾸기"><Avatar p={myProfile} online /></button>
        <div className="who">{myProfile?.name ?? ''}<small>{deptOf(myProfile)?.name ?? ''}</small></div>
        <button className="ib side" onClick={toggleTheme} aria-label={theme === 'dark' ? '밝은 화면' : '어두운 화면'} title={theme === 'dark' ? '밝은 화면' : '어두운 화면'}>
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
        <button className="link" onClick={() => supabase.auth.signOut()}>로그아웃</button>
      </div>
    </aside>
  )
}
