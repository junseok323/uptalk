// 휴대폰 화면 (안드로이드 앱, 폰 브라우저). 데이터와 쓰기 함수는 App.jsx 의 Workspace 에서 받는다.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { supabase } from '../supabase.js'
import Avatar from '../Avatar.jsx'
import { CalIcon, ChatIcon, SendIcon } from '../Icons.jsx'
import { EventDialog, TaskDialog, RoomDialog } from '../Dialogs.jsx'
import { WD, addDays, ds, fmt, hm, pd, today } from '../util.js'
import { deptOf } from '../config.js'
import { APK_URL, CapApp, appVersion, askNotifyPermission, isAndroid, latestVersion, newer, onNotifyTap, openUrl } from '../platform.js'
import { SystemBars, SystemBarsStyle } from '@capacitor/core'
import mark from '../qm-mark.png'
import './mobile.css'

const mq = typeof window !== 'undefined' ? window.matchMedia('(max-width: 640px)') : null
export function useMobile() {
  const narrow = useSyncExternalStore(
    (cb) => { mq?.addEventListener('change', cb); return () => mq?.removeEventListener('change', cb) },
    () => Boolean(mq?.matches)
  )
  return isAndroid || narrow
}

const TaskIcon = () => <svg fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 20 20" width="22" height="22"><rect x="3" y="3" width="14" height="14" rx="3" /><path d="M6.5 10l2.5 2.5 4.5-5" /></svg>
const MoreIcon = () => <svg fill="currentColor" viewBox="0 0 20 20" width="22" height="22"><circle cx="4.5" cy="10" r="1.8" /><circle cx="10" cy="10" r="1.8" /><circle cx="15.5" cy="10" r="1.8" /></svg>
const BackIcon = () => <svg fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 20 20" width="22" height="22"><path d="M12.5 4L6.5 10l6 6" /></svg>
const PlusIcon = () => <svg fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 20 20" width="22" height="22"><path d="M10 4v12M4 10h12" /></svg>

const when = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return ds(d) === today() ? hm(iso) : `${d.getMonth() + 1}/${d.getDate()}`
}

export default function Mobile(p) {
  const { me, rooms, msgs, roomId, setRoomId, setView, unread, dialog, setDialog, error, setError, actions } = p
  const [tab, setTab] = useState('chat') // chat | cal | tasks | more
  const [inRoom, setInRoom] = useState(false)
  const [update, setUpdate] = useState(null) // { cur, next, asked }
  const [last, setLast] = useState({}) // roomId -> 마지막 메시지

  // 채팅방 안에 있을 때만 '보고 있음' (읽음 처리, 알림 끄기)
  useEffect(() => { setView(tab === 'chat' && inRoom ? 'chat' : tab) }, [tab, inRoom, setView])

  useEffect(() => {
    if (!isAndroid) return
    SystemBars.setStyle({ style: SystemBarsStyle.Light }).catch(() => {})
    askNotifyPermission()
  }, [])

  // 채팅방 목록의 마지막 메시지 미리보기
  useEffect(() => {
    supabase.from('messages').select('id,room_id,body,event_id,user_id,created_at')
      .order('created_at', { ascending: false }).limit(300)
      .then(({ data }) => {
        if (!data) return
        const o = {}
        for (const m of data) o[m.room_id] ||= m
        setLast((l) => ({ ...o, ...l }))
      })
  }, [])
  useEffect(() => {
    setLast((l) => {
      let n = l
      for (const [rid, list] of Object.entries(msgs)) {
        const m = list[list.length - 1]
        if (m && (!l[rid] || l[rid].created_at < m.created_at)) n = { ...n, [rid]: m }
      }
      return n
    })
  }, [msgs])
  useEffect(() => {
    const ch = supabase.channel('uptalk-mobile-last')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: m }) => setLast((l) => ({ ...l, [m.room_id]: m })))
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [])

  // 새 버전 확인: 켤 때, 그리고 앱으로 돌아올 때마다
  useEffect(() => {
    const check = async () => {
      const [cur, next] = await Promise.all([appVersion(), latestVersion()])
      if (cur && next && newer(next, cur)) setUpdate((u) => (u?.next === next ? u : { cur, next, asked: false }))
    }
    check()
    if (!isAndroid) return
    const h = CapApp.addListener('appStateChange', (s) => { if (s.isActive) check() })
    return () => { h.then((x) => x.remove()) }
  }, [])

  // 알림을 누르면 그 채팅방이나 업무 화면으로
  useEffect(() => onNotifyTap((x) => {
    if (x.roomId) { setRoomId(x.roomId); setTab('chat'); setInRoom(true) } else if (x.view) { setTab(x.view); setInRoom(false) }
  }), [setRoomId])

  // 안드로이드 뒤로 가기 버튼
  const back = useRef(null)
  back.current = () => {
    if (dialog) return setDialog(null)
    if (inRoom) return setInRoom(false)
    if (tab !== 'chat') return setTab('chat')
    CapApp.minimizeApp()
  }
  useEffect(() => {
    if (!isAndroid) return
    const h = CapApp.addListener('backButton', () => back.current())
    return () => { h.then((x) => x.remove()) }
  }, [])

  const openRoom = (id) => { setRoomId(id); setInRoom(true) }
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0)
  const myOpen = p.tasks.filter((t) => t.assignee === me.id && !t.done).length
  const room = rooms.find((r) => r.id === roomId)

  let screen
  if (tab === 'chat' && inRoom && room) {
    screen = <Room {...p} room={room} onBack={() => setInRoom(false)} onEvent={() => setDialog({ type: 'event' })}
      onOpenEvent={(d) => { p.setCalSel(d); setInRoom(false); setTab('cal') }} />
  } else if (tab === 'chat') {
    screen = <RoomList {...p} last={last} onOpen={openRoom} />
  } else if (tab === 'cal') {
    screen = <Cal {...p} />
  } else if (tab === 'tasks') {
    screen = <Tasks {...p} />
  } else {
    screen = <More {...p} update={update} />
  }

  return (
    <div className="mob">
      {update && !update.asked && (
        <div className="upd" role="status">
          <span>새 버전 <b>{update.next}</b>이 나왔어요</span>
          <button className="btn small" onClick={() => openUrl(APK_URL)}>업데이트</button>
          <button className="x" aria-label="나중에" onClick={() => setUpdate({ ...update, asked: true })}>×</button>
        </div>
      )}
      {error && <div className="err" role="alert">{error}<button onClick={() => setError('')} aria-label="닫기">×</button></div>}
      {screen}
      {!(tab === 'chat' && inRoom) && (
        <nav className="tabs">
          <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}><ChatIcon />채팅{totalUnread > 0 && <i>{totalUnread > 99 ? '99+' : totalUnread}</i>}</button>
          <button className={tab === 'cal' ? 'on' : ''} onClick={() => setTab('cal')}><CalIcon />캘린더</button>
          <button className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}><TaskIcon />업무{myOpen > 0 && <i className="soft">{myOpen}</i>}</button>
          <button className={tab === 'more' ? 'on' : ''} onClick={() => setTab('more')}><MoreIcon />더보기</button>
        </nav>
      )}
      {dialog?.type === 'event' && <EventDialog date={dialog.date} rooms={rooms} roomId={inRoom ? roomId : null} onClose={() => setDialog(null)} onSave={actions.addEvent} />}
      {dialog?.type === 'task' && <TaskDialog me={me} profiles={p.profiles} onClose={() => setDialog(null)} onSave={actions.addTask} />}
      {dialog?.type === 'room' && <RoomDialog onClose={() => setDialog(null)} onSave={async (n) => { await actions.addRoom(n); setTab('chat'); setInRoom(true) }} />}
    </div>
  )
}

function Top({ title, sub, children, onBack }) {
  return (
    <header className="top">
      {onBack && <button className="ib" aria-label="뒤로" onClick={onBack}><BackIcon /></button>}
      <div className="tt"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children}
    </header>
  )
}

function RoomList({ rooms, unread, profiles, last, onOpen, setDialog }) {
  const sorted = [...rooms].sort((a, b) => (last[b.id]?.created_at || b.created_at).localeCompare(last[a.id]?.created_at || a.created_at))
  return (
    <>
      <Top title="채팅"><button className="ib" aria-label="채팅방 만들기" onClick={() => setDialog({ type: 'room' })}><PlusIcon /></button></Top>
      <div className="scroll">
        {!rooms.length && <p className="empty pad">채팅방이 없어요. 오른쪽 위 +로 만들어 보세요.</p>}
        {sorted.map((r) => {
          const m = last[r.id]
          const who = m ? profiles[m.user_id]?.name : ''
          return (
            <button key={r.id} className="row-room" onClick={() => onOpen(r.id)}>
              <span className="rav">{r.name[0]}</span>
              <span className="rt">
                <b>{r.name}</b>
                <small>{m ? `${who ? who + ': ' : ''}${m.event_id ? '📅 일정을 공유했습니다' : m.body || ''}` : '아직 메시지가 없어요'}</small>
              </span>
              <span className="rm">
                <time>{when(m?.created_at)}</time>
                {unread[r.id] > 0 && <i>{unread[r.id] > 99 ? '99+' : unread[r.id]}</i>}
              </span>
            </button>
          )
        })}
      </div>
    </>
  )
}

function Room({ me, room, msgs, profiles, events, actions, onBack, onEvent, onOpenEvent }) {
  const list = msgs[room.id]
  const [text, setText] = useState('')
  const box = useRef(null)
  const ta = useRef(null)
  const stick = useRef(true)

  const toEnd = () => { if (box.current) box.current.scrollTop = box.current.scrollHeight }
  useEffect(() => { stick.current = true; toEnd() }, [room.id])
  useEffect(() => { if (stick.current) toEnd() }, [list?.length])
  // 키보드가 올라와 화면이 줄어도 맨 아래 대화가 보이게
  useEffect(() => {
    const ro = new ResizeObserver(() => { if (stick.current) toEnd() })
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [])

  const submit = (e) => {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    actions.send(v)
    setText('')
    stick.current = true
    if (ta.current) { ta.current.style.height = ''; ta.current.focus() }
  }

  let lastDay = ''
  const T = today()
  const people = Object.values(profiles).filter(deptOf).length
  return (
    <>
      <Top title={room.name} sub={`${people}명`} onBack={onBack}>
        <button className="ib" aria-label="일정 등록" onClick={onEvent}><CalIcon /></button>
      </Top>
      <div className="scroll talk" ref={box} onScroll={(e) => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80 }}>
        {!list && <p className="empty pad">불러오는 중…</p>}
        {list && !list.length && <p className="empty pad">첫 메시지를 보내보세요.</p>}
        {list?.map((m, i) => {
          const dk = ds(new Date(m.created_at))
          const sep = dk !== lastDay ? <div className="day"><span>{dk === T ? '오늘' : fmt(dk)}</span></div> : null
          lastDay = dk
          const prev = list[i - 1]
          const mine = m.user_id === me.id
          const cont = !sep && prev && prev.user_id === m.user_id && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60e3
          const pr = profiles[m.user_id]
          const ev = m.event_id && events.find((e) => e.id === m.event_id)
          return (
            <div key={m.id}>
              {sep}
              <div className={`bub ${mine ? 'mine' : ''} ${cont ? 'cont' : ''}`}>
                {!mine && (cont ? <span className="avsp" /> : <Avatar p={pr} />)}
                <div className="bw">
                  {!mine && !cont && <b className="nm">{pr?.name ?? '알 수 없음'}{deptOf(pr) && <small>{deptOf(pr).name}</small>}</b>}
                  <div className="bl">
                    {m.body && <p>{m.body}</p>}
                    {m.event_id && (ev ? (
                      <button className="evc" onClick={() => onOpenEvent(ev.date)}>
                        <span className="d" style={{ background: ev.color }}>{pd(ev.date).getMonth() + 1}월<big>{pd(ev.date).getDate()}</big></span>
                        <span><b>{ev.title}</b><small>{fmt(ev.date)} {ev.time || '종일'}{ev.memo ? ` · ${ev.memo}` : ''}</small></span>
                      </button>
                    ) : <p className="muted">삭제된 일정입니다</p>)}
                    <time>{hm(m.created_at)}</time>
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      <form className="comp-m" onSubmit={submit}>
        <textarea
          ref={ta} rows={1} value={text} placeholder="메시지 입력"
          onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px' }}
          onFocus={() => setTimeout(() => { stick.current = true; toEnd() }, 250)}
        />
        <button className="send" aria-label="보내기" disabled={!text.trim()}><SendIcon /></button>
      </form>
    </>
  )
}

function Cal({ events, profiles, me, calSel, setCalSel, setDialog, actions }) {
  const T = today()
  const S = calSel || T
  const [month, setMonth] = useState(() => { const d = pd(S); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const shift = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  const byDay = {}
  for (const e of events) (byDay[e.date] ||= []).push(e)
  for (const k in byDay) byDay[k].sort((a, b) => (a.time || '').localeCompare(b.time || ''))
  const start = addDays(month, -month.getDay())
  const cells = []
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i)
    if (i === 35 && d.getMonth() !== month.getMonth()) break
    cells.push(d)
  }
  const pick = (k) => {
    setCalSel(k)
    const d = pd(k)
    if (d.getMonth() !== month.getMonth()) setMonth(new Date(d.getFullYear(), d.getMonth(), 1))
  }
  const list = byDay[S] || []
  // 스와이프로 달 넘기기
  const sx = useRef(null)
  return (
    <>
      <Top title={`${month.getFullYear()}년 ${month.getMonth() + 1}월`}>
        <button className="ib" aria-label="이전 달" onClick={() => shift(-1)}>‹</button>
        <button className="today-b" onClick={() => { const n = new Date(); setMonth(new Date(n.getFullYear(), n.getMonth(), 1)); setCalSel(T) }}>오늘</button>
        <button className="ib" aria-label="다음 달" onClick={() => shift(1)}>›</button>
      </Top>
      <div className="scroll">
        <div className="mgrid"
          onTouchStart={(e) => { sx.current = e.touches[0].clientX }}
          onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - (sx.current ?? 0); if (Math.abs(dx) > 60) shift(dx < 0 ? 1 : -1); sx.current = null }}>
          {WD.map((w, i) => <span key={w} className={`w ${i === 0 ? 'sun' : ''}`}>{w}</span>)}
          {cells.map((d) => {
            const k = ds(d), es = byDay[k] || []
            return (
              <button key={k} className={`c ${d.getMonth() !== month.getMonth() ? 'out' : ''} ${k === T ? 'today' : ''} ${k === S ? 'sel' : ''} ${d.getDay() === 0 ? 'sun' : ''}`}
                onClick={() => pick(k)} aria-label={`${fmt(k)} 일정 ${es.length}건`}>
                <span className="num">{d.getDate()}</span>
                <span className="dots">{es.slice(0, 3).map((e) => <i key={e.id} style={{ background: e.color }} />)}</span>
              </button>
            )
          })}
        </div>
        <div className="dayl">
          <h3>{fmt(S)}{S === T ? ' · 오늘' : ''}</h3>
          {list.length ? list.map((e) => (
            <div className="li" key={e.id}>
              <i style={{ background: e.color }} />
              <div>
                <b>{e.title}</b>
                <small>{e.time || '종일'}{e.memo ? ` · ${e.memo}` : ''} · {profiles[e.created_by]?.name ?? ''}</small>
              </div>
              {e.created_by === me.id && <button className="x" aria-label="일정 삭제" onClick={() => actions.delEvent(e.id)}>×</button>}
            </div>
          )) : <p className="empty">등록된 일정이 없어요.</p>}
        </div>
      </div>
      <button className="fab" aria-label="일정 등록" onClick={() => setDialog({ type: 'event', date: S })}><PlusIcon /></button>
    </>
  )
}

function Tasks({ me, tasks, profiles, actions, setDialog }) {
  const T = today()
  const [seg, setSeg] = useState('mine')
  const mine = tasks.filter((t) => t.assignee === me.id)
    .sort((a, b) => a.done - b.done || (a.due || '9').localeCompare(b.due || '9'))
  const given = tasks.filter((t) => t.created_by === me.id && t.assignee !== me.id)
    .sort((a, b) => a.done - b.done || (a.due || '9').localeCompare(b.due || '9'))
  const list = seg === 'mine' ? mine : given
  return (
    <>
      <Top title="업무" />
      <div className="seg" role="tablist">
        <button role="tab" aria-selected={seg === 'mine'} className={seg === 'mine' ? 'on' : ''} onClick={() => setSeg('mine')}>내 업무 {mine.filter((t) => !t.done).length}</button>
        <button role="tab" aria-selected={seg === 'given'} className={seg === 'given' ? 'on' : ''} onClick={() => setSeg('given')}>내가 지시한 업무 {given.filter((t) => !t.done).length}</button>
      </div>
      <div className="scroll">
        {!list.length && <p className="empty pad">{seg === 'mine' ? '맡은 업무가 없어요' : '지시한 업무가 없어요'}</p>}
        {list.map((t) => {
          const late = !t.done && t.due && t.due < T
          const who = seg === 'mine' ? (t.created_by !== me.id ? `${profiles[t.created_by]?.name ?? ''} 지시` : '') : `담당 ${profiles[t.assignee]?.name ?? ''}`
          return (
            <label key={t.id} className={`mtask ${t.done ? 'done' : ''}`}>
              <input type="checkbox" checked={t.done} onChange={() => actions.toggleTask(t)} />
              <span>
                {t.title}
                <small className={late ? 'late' : ''}>{[who, t.due && fmt(t.due) + (late ? ' · 지남' : t.due === T ? ' · 오늘' : '')].filter(Boolean).join(' · ')}</small>
              </span>
              <button className="x" aria-label="업무 삭제" onClick={(e) => { e.preventDefault(); actions.delTask(t.id) }}>×</button>
            </label>
          )
        })}
      </div>
      <button className="fab" aria-label="업무 추가" onClick={() => setDialog({ type: 'task' })}><PlusIcon /></button>
    </>
  )
}

function More({ me, profiles, update }) {
  const [ver, setVer] = useState('')
  const [checking, setChecking] = useState('')
  const [notif, setNotif] = useState(null)
  useEffect(() => { appVersion().then(setVer); if (isAndroid) askNotifyPermission().then(setNotif) }, [])
  const my = profiles[me.id]
  const check = async () => {
    setChecking('확인 중…')
    const next = await latestVersion()
    if (!next) return setChecking('확인하지 못했어요. 인터넷 연결을 확인해 주세요.')
    if (newer(next, ver)) { setChecking(''); openUrl(APK_URL) } else setChecking('최신 버전이에요.')
  }
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: '업무톡 설치', url: APK_URL })
      else { await navigator.clipboard.writeText(APK_URL); setChecking('설치 링크를 복사했어요.') }
    } catch {}
  }
  return (
    <>
      <Top title="더보기" />
      <div className="scroll">
        <div className="prof">
          <Avatar p={my} />
          <div><b>{my?.name ?? ''}</b><small>{deptOf(my)?.name ?? ''}</small></div>
          <img src={mark} alt="QM" />
        </div>
        <div className="menu-l">
          {update && <button className="hl" onClick={() => openUrl(APK_URL)}>새 버전 {update.next} 설치하기<small>지금 {update.cur}</small></button>}
          <button onClick={check}>업데이트 확인<small>버전 {ver}{checking && ` · ${checking}`}</small></button>
          {isAndroid && <div className="it">알림<small>{notif == null ? '' : notif ? '켜짐 · 앱이 켜져 있거나 최근에 쓴 동안 새 메시지를 알려줘요' : '꺼짐 · 휴대폰 설정 > 앱 > 업무톡 > 알림에서 켜 주세요'}</small></div>}
          <button onClick={share}>동료에게 설치 링크 보내기<small>{APK_URL.replace('https://', '')}</small></button>
          <button className="out" onClick={() => supabase.auth.signOut()}>로그아웃</button>
        </div>
      </div>
    </>
  )
}
