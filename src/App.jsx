import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, configured } from './supabase.js'
import { desktop, today } from './util.js'
import { deptOf } from './config.js'
import Login from './Login.jsx'
import Sidebar from './Sidebar.jsx'
import Chat from './Chat.jsx'
import Calendar from './Calendar.jsx'
import { EventDialog, TaskDialog, RoomDialog } from './Dialogs.jsx'
import UpdateBar from './UpdateBar.jsx'
import Mobile, { useMobile } from './mobile/Mobile.jsx'
import { notify, onScreen } from './platform.js'

export default function App() {
  const [session, setSession] = useState(undefined)

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configured) {
    return (
      <div className="center">
        <div className="card">
          <h1>설정이 필요해요</h1>
          <p>.env 파일에 VITE_SUPABASE_URL 과 VITE_SUPABASE_ANON_KEY 를 넣고 다시 빌드해 주세요.</p>
        </div>
      </div>
    )
  }
  if (session === undefined) return <div className="center muted">불러오는 중…</div>
  if (!session) return <Login />
  return <Workspace me={session.user} />
}

function Workspace({ me }) {
  const [profiles, setProfiles] = useState({})
  const [rooms, setRooms] = useState([])
  const [msgs, setMsgs] = useState({}) // roomId -> messages[]
  const [events, setEvents] = useState([])
  const [tasks, setTasks] = useState([])
  const [view, setView] = useState('chat')
  const [roomId, setRoomId] = useState(null)
  const [unread, setUnread] = useState({})
  const [calSel, setCalSel] = useState(null)
  const [dialog, setDialog] = useState(null) // {type:'event'|'task'|'room', date?}
  const [menuOpen, setMenuOpen] = useState(false)
  const [error, setError] = useState('')
  const mobile = useMobile()

  // 최신 값을 realtime 콜백에서 쓰기 위한 ref
  const live = useRef({})
  live.current = { view, roomId, profiles, rooms }

  const fail = (e) => { if (e) setError(e.message || String(e)) }

  const loadProfiles = useCallback(async () => {
    const { data, error } = await supabase.from('profiles').select('*')
    fail(error)
    if (data) setProfiles(Object.fromEntries(data.map((p) => [p.id, p])))
  }, [])
  const loadRooms = useCallback(async () => {
    const { data, error } = await supabase.from('rooms').select('*').order('created_at')
    fail(error)
    if (data) {
      setRooms(data)
      setRoomId((cur) => (cur && data.some((r) => r.id === cur) ? cur : data[0]?.id ?? null))
    }
  }, [])
  const loadEvents = useCallback(async () => {
    const { data, error } = await supabase.from('events').select('*').order('date').order('time')
    fail(error)
    if (data) setEvents(data)
  }, [])
  const loadTasks = useCallback(async () => {
    const { data, error } = await supabase.from('tasks').select('*').order('created_at', { ascending: false }).limit(500)
    fail(error)
    if (data) setTasks(data)
  }, [])
  const loadMsgs = useCallback(async (rid) => {
    const { data, error } = await supabase.from('messages').select('*')
      .eq('room_id', rid).order('created_at', { ascending: false }).limit(300)
    fail(error)
    if (data) setMsgs((m) => ({ ...m, [rid]: data.reverse() }))
  }, [])

  // 처음 불러오기 + 실시간 구독
  useEffect(() => {
    loadProfiles(); loadRooms(); loadEvents(); loadTasks()
    const ch = supabase.channel('uptalk')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: m }) => {
        setMsgs((all) => {
          if (!all[m.room_id]) return all
          if (all[m.room_id].some((x) => x.id === m.id)) return all
          return { ...all, [m.room_id]: [...all[m.room_id], m] }
        })
        if (m.user_id === me.id) return
        const { view, roomId, profiles, rooms } = live.current
        const looking = view === 'chat' && roomId === m.room_id && onScreen()
        if (!looking) {
          setUnread((u) => ({ ...u, [m.room_id]: (u[m.room_id] || 0) + 1 }))
          const who = profiles[m.user_id]?.name || '새 메시지'
          const room = rooms.find((r) => r.id === m.room_id)?.name || ''
          notify(`${who} · # ${room}`, m.event_id ? '일정을 공유했습니다' : m.body || '', { roomId: m.room_id })
        }
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, ({ old }) => {
        setMsgs((all) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.filter((x) => x.id !== old.id)])))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, loadEvents)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, (p) => {
        loadTasks()
        if (p.eventType === 'INSERT' && p.new.assignee === me.id && p.new.created_by !== me.id) {
          const who = live.current.profiles[p.new.created_by]?.name || '동료'
          notify(`${who}님이 업무를 배정했어요`, p.new.title, { view: 'tasks' })
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, loadRooms)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, loadProfiles)
      .subscribe((status) => {
        // 연결이 끊겼다 다시 붙으면 놓친 메시지를 다시 불러온다
        if (status === 'SUBSCRIBED') {
          const rid = live.current.roomId
          if (rid) loadMsgs(rid)
          loadEvents(); loadTasks()
        }
      })
    return () => { supabase.removeChannel(ch) }
  }, [me.id, loadProfiles, loadRooms, loadEvents, loadTasks, loadMsgs])

  useEffect(() => { if (roomId && !msgs[roomId]) loadMsgs(roomId) }, [roomId, msgs, loadMsgs])

  // 보고 있는 방은 읽음 처리
  useEffect(() => {
    const clear = () => {
      if (view === 'chat' && roomId && onScreen()) setUnread((u) => (u[roomId] ? { ...u, [roomId]: 0 } : u))
    }
    clear()
    window.addEventListener('focus', clear)
    document.addEventListener('visibilitychange', clear)
    return () => { window.removeEventListener('focus', clear); document.removeEventListener('visibilitychange', clear) }
  }, [view, roomId])

  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0)
  useEffect(() => { desktop?.badge(totalUnread) }, [totalUnread])

  // ---------- 쓰기 ----------
  const send = async (body) => {
    const { error } = await supabase.from('messages').insert({ room_id: roomId, body, user_id: me.id })
    fail(error)
  }
  const addEvent = async (ev, shareRoom) => {
    const { data, error } = await supabase.from('events').insert({ ...ev, created_by: me.id }).select().single()
    if (error) return fail(error)
    if (shareRoom) {
      const r = await supabase.from('messages').insert({ room_id: shareRoom, event_id: data.id, user_id: me.id })
      fail(r.error)
    }
    setCalSel(ev.date)
    loadEvents()
  }
  const delEvent = async (id) => { fail((await supabase.from('events').delete().eq('id', id)).error); loadEvents() }
  const addTask = async (t) => { fail((await supabase.from('tasks').insert({ ...t, created_by: me.id })).error); loadTasks() }
  const toggleTask = async (t) => {
    setTasks((all) => all.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))
    fail((await supabase.from('tasks').update({ done: !t.done }).eq('id', t.id)).error)
  }
  const delTask = async (id) => { fail((await supabase.from('tasks').delete().eq('id', id)).error); loadTasks() }
  const addRoom = async (name) => {
    const { data, error } = await supabase.from('rooms').insert({ name, created_by: me.id }).select().single()
    if (error) return fail(error)
    await loadRooms()
    setRoomId(data.id); setView('chat')
  }

  const room = rooms.find((r) => r.id === roomId)
  const go = (v, rid) => { setView(v); if (rid) setRoomId(rid); setMenuOpen(false) }

  if (mobile) {
    return (
      <Mobile
        me={me} profiles={profiles} rooms={rooms} msgs={msgs} events={events} tasks={tasks}
        roomId={roomId} setRoomId={setRoomId} view={view} setView={setView} unread={unread}
        calSel={calSel} setCalSel={setCalSel} dialog={dialog} setDialog={setDialog} error={error} setError={setError}
        actions={{ send, addEvent, delEvent, addTask, toggleTask, delTask, addRoom }}
      />
    )
  }

  return (
    <div className={`app ${menuOpen ? 'open' : ''}`}>
      <Sidebar
        me={me} profiles={profiles} rooms={rooms} tasks={tasks} events={events}
        view={view} roomId={roomId} unread={unread} go={go}
        onAddRoom={() => setDialog({ type: 'room' })}
        onAddTask={() => setDialog({ type: 'task' })}
        onToggleTask={toggleTask} onDelTask={delTask}
      />
      <div className="scrim" onClick={() => setMenuOpen(false)} />
      <main>
        <UpdateBar />
        <header>
          <button className="menu" aria-label="메뉴 열기" onClick={() => setMenuOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" /></svg>
          </button>
          <div>
            <h1>{view === 'chat' ? `# ${room?.name ?? ''}` : '캘린더'}</h1>
            <p>{view === 'chat' ? `${Object.values(profiles).filter(deptOf).length}명` : `다가오는 일정 ${events.filter((e) => e.date >= today()).length}건`}</p>
          </div>
          <button className="btn sp" onClick={() => setDialog({ type: 'event', date: view === 'cal' ? calSel : null })}>일정 등록</button>
        </header>
        {error && <div className="err" role="alert">{error}<button onClick={() => setError('')} aria-label="닫기">×</button></div>}
        {view === 'chat' && room && (
          <Chat
            me={me} room={room} msgs={msgs[roomId]} profiles={profiles} events={events}
            onSend={send}
            onEvent={() => setDialog({ type: 'event' })}
            onOpenEvent={(d) => { setCalSel(d); setView('cal') }}
          />
        )}
        {view === 'cal' && (
          <Calendar
            events={events} profiles={profiles} me={me} sel={calSel} setSel={setCalSel}
            onAdd={(d) => setDialog({ type: 'event', date: d })} onDel={delEvent}
          />
        )}
      </main>
      {dialog?.type === 'event' && <EventDialog date={dialog.date} rooms={rooms} roomId={roomId} onClose={() => setDialog(null)} onSave={addEvent} />}
      {dialog?.type === 'task' && <TaskDialog me={me} profiles={profiles} onClose={() => setDialog(null)} onSave={addTask} />}
      {dialog?.type === 'room' && <RoomDialog onClose={() => setDialog(null)} onSave={addRoom} />}
    </div>
  )
}

