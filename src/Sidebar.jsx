import { supabase } from './supabase.js'
import { ChatIcon, CalIcon, HashIcon } from './Icons.jsx'
import Avatar from './Avatar.jsx'
import { fmt, today } from './util.js'
import { deptOf } from './config.js'
import mark from './qm-mark.png'

export default function Sidebar({ me, profiles, rooms, tasks, events, view, roomId, unread, go, onAddRoom, onAddTask, onToggleTask, onDelTask }) {
  const T = today()
  const upcoming = events.filter((e) => e.date >= T).length
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0)
  // 내가 맡은 업무 + 내가 남에게 시킨 업무
  const mine = tasks.filter((t) => t.assignee === me.id)
    .sort((a, b) => a.done - b.done || (a.due || '9').localeCompare(b.due || '9'))
  const given = tasks.filter((t) => t.created_by === me.id && t.assignee !== me.id && !t.done)
  const myProfile = profiles[me.id]

  const Task = ({ t, who }) => {
    const late = !t.done && t.due && t.due < T
    return (
      <label className={`task ${t.done ? 'done' : ''}`}>
        <input type="checkbox" checked={t.done} onChange={() => onToggleTask(t)} />
        <span>
          {t.title}
          <small style={late ? { color: 'var(--acc)' } : null}>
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
      <h2>앱</h2>
      <button className={`nav ${view === 'chat' ? 'on' : ''}`} onClick={() => go('chat')}><ChatIcon />채팅{totalUnread > 0 && <span className="n">{totalUnread}</span>}</button>
      <button className={`nav ${view === 'cal' ? 'on' : ''}`} onClick={() => go('cal')}><CalIcon />캘린더{upcoming > 0 && <span className="n soft">{upcoming}</span>}</button>

      <h2>채팅방 <button onClick={onAddRoom} aria-label="채팅방 추가">+</button></h2>
      {rooms.map((r) => (
        <button key={r.id} className={`nav ${view === 'chat' && roomId === r.id ? 'on' : ''}`} onClick={() => go('chat', r.id)}>
          <HashIcon />{r.name}{unread[r.id] > 0 && <span className="n">{unread[r.id]}</span>}
        </button>
      ))}

      <h2>내 업무 <button onClick={onAddTask} aria-label="업무 추가">+</button></h2>
      {mine.length ? mine.map((t) => <Task key={t.id} t={t} who={t.created_by !== me.id ? `${profiles[t.created_by]?.name ?? ''} 지시` : ''} />)
        : <p className="empty">맡은 업무가 없어요</p>}
      {given.length > 0 && <>
        <h2>내가 지시한 업무</h2>
        {given.map((t) => <Task key={t.id} t={t} who={`담당 ${profiles[t.assignee]?.name ?? ''}`} />)}
      </>}

      <div className="me">
        <Avatar p={myProfile} />
        <div>{myProfile?.name ?? ''}<br /><small>{deptOf(myProfile)?.name ?? ''}</small></div>
        <button className="link sp" onClick={() => supabase.auth.signOut()}>로그아웃</button>
      </div>
    </aside>
  )
}
