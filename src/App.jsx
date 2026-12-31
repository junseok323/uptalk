import { isPhoto } from './filetype.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, configured } from './supabase.js'
import { desktop, today, SOLO } from './util.js'
import { fillTime } from './attendance.js'
import { deptOf, DEPTS, isPerson } from './config.js'
import Login from './Login.jsx'
import TempPassword, { isTempPassword, freshLogin } from './NewPassword.jsx'
import Sidebar from './Sidebar.jsx'
import Chat from './Chat.jsx'
import Calendar from './Calendar.jsx'
import RoomPanel from './RoomPanel.jsx'
import MiniCal from './MiniCal.jsx'
import { teamOf, TaskDialog, OrderDialog, NewRoomDialog, DmDialog, InviteDialog, EditRoomDialog, ConfirmDialog, ReworkDialog } from './Dialogs.jsx'
import UpdateBar from './UpdateBar.jsx'
import Mobile, { useMobile } from './mobile/Mobile.jsx'
import { useNotifyOff } from './useNotifyOff.js'
import { notify, onScreen, isAndroid, isIOS, clearRoomNotify, clearReadNotify, clearKeyNotify, clearViewNotify, onNotifyAction, registerPush, setAppBadge } from './platform.js'
import TopBar, { WindowButton } from './TopBar.jsx'
import WhatsNew from './WhatsNew.jsx'
import { useCamOpen } from './mobile/sitecam.jsx'
import TipTicker, { PC_TIPS, recentNotices } from './Tips.jsx'
import { TipHistoryDialog } from './TipHistory.jsx'
import { UI_VERSION } from './changelog.js'
import ProfileDialog, { PhoneAsk } from './ProfileDialog.jsx'
import AdminDialog from './AdminDialog.jsx'
import CommuteDialog from './Commute.jsx'
import { useCommute } from './commute.js'
import { EventDialog, CategoryDialog, CategoryManager } from './EventDialog.jsx'
import GcalDialog from './GcalDialog.jsx'
import { useGcal } from './gcal.js'
import { useTaskLogs } from './tasklog.js'
import { uploadFile } from './files.js'
import SplitView, { useSplitOn } from './SplitView.jsx'
import { REQUEST_ROOM } from './TopBar.jsx'
import { TaskLogDialog } from './TaskLog.jsx'
import { useOrderAlarms } from './orderalarm.js'
import { useLang, startUiTranslation, stopUiTranslation } from './translate.js'
import { WeeklyDialog, useWeeklyPrompt } from './Weekly.jsx'
import NoticeBoard, { ACK, pendingNotices, rememberAck, ackedHere, parseNotice, noticeTime, NoticePopup, repeatText } from './Notice.jsx'
import { useTaskAlarms, AlarmBar, AcceptBar, TaskAsk, FailAck, useCalls, CallDialog, CallOverlay, CallStatus, NudgeBar, PwReqBar, SignupBar } from './Alerts.jsx'
import { usePwRequests } from './pwreq.js'
import { useApproval, useSignups, Waiting } from './approval.jsx'
import { parseTask, dueLabel, withState, rebuildTitle, END_HOUR, failPoints, AP } from './taskmeta.js'
import { isMuted, toggleRoomPref, useRoomPrefs } from './roomprefs.js'
import { flushSched } from './sched.js'
import { useEventReminders } from './reminders.js'
import { useDuties, useDutyAlarms } from './duty.js'
import DutyDialog from './DutyDialog.jsx'
import { useHistory, FIRST } from './history.js'
import ForwardDialog from './Forward.jsx'
import { useBiz } from './biz.js'
import { usePhotoReceiver } from './photos.js'
import { useMeasWorker } from './meas.js'
import { MeasButton, GearTestButton } from './Meas.jsx'
import { VendorDialog, OrderForm, OrderBook } from './Biz.jsx'
import TaskBook from './TaskBook.jsx'

export default function App() {
  const [session, setSession] = useState(undefined)
  const [temp, setTemp] = useState({}) // { uid, on }. 관리자가 정해 준 임시 비밀번호로 로그인했으면 새 비밀번호부터 정한다
  const uid = session?.user?.id
  const [approval, checkApproval] = useApproval(uid) // 가입 승인 (030)

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    setTemp({})
    if (!uid || SOLO) return
    let dead = false
    isTempPassword().then((t) => { if (!dead) setTemp({ uid, on: t }) })
    return () => { dead = true }
  }, [uid])

  if (!configured) {
    return <div className="center"><div className="card"><h1>설정이 필요해요</h1><p>.env 파일에 Supabase 값을 넣고 다시 빌드해 주세요.</p></div></div>
  }
  if (session === undefined) return <div className="center muted">불러오는 중…</div>
  if (!session) return <Login />
  if (!approval) return <div className="center muted">불러오는 중…</div>
  if (approval !== 'ok') return <Waiting gone={approval === 'none'} name={session.user.user_metadata?.name} onCheck={checkApproval} />
  if (freshLogin() && temp.uid !== uid) return <div className="center muted">불러오는 중…</div> // 방금 로그인: 임시 비밀번호인지 보고 연다
  if (temp.on) return <TempPassword onDone={() => setTemp({ uid, on: false })} />
  return <Workspace me={session.user} />
}

// 서버에서 온 글 m 을 목록에 넣는다. 같은 글의 '보내는 중' 임시 글이 있으면 그 자리를 대신한다
function withReal(list, m) {
  if (list.some((x) => x.id === m.id)) return list.filter((x) => !(x._pending && same(x, m)) || x.id === m.id)
  let done = false
  const out = list.filter((x) => { if (!done && x._pending && same(x, m)) { done = true; return false } return true })
  return [...out, m]
}
const same = (a, b) => a.user_id === b.user_id && (a.body ?? null) === (b.body ?? null) && (a.file_url ?? null) === (b.file_url ?? null)

// 휴대폰·PC에 방마다 최근 글 60개를 저장해 두고, 방을 열면 먼저 보여준 뒤 서버 것으로 바꾼다
const CACHE = 'qm-msgcache:'
// 다른 사람이 이 기기로 로그인하면 앞사람이 저장해 둔 대화를 지운다
function cacheOwner(uid) {
  try {
    if (localStorage.getItem('qm-msgcache-uid') === uid) return
    for (const k of Object.keys(localStorage)) if (k.startsWith(CACHE)) localStorage.removeItem(k)
    localStorage.setItem('qm-msgcache-uid', uid)
  } catch { /* 무시 */ }
}
const cacheGet = (rid) => { try { return JSON.parse(localStorage.getItem(CACHE + rid) || 'null') } catch { return null } }
function cachePut(rid, list) {
  try { localStorage.setItem(CACHE + rid, JSON.stringify(list.filter((x) => !x._pending && !x._failed).slice(-60))) } catch {
    // 저장 공간이 꽉 차면 오래된 방 캐시부터 비운다
    try { for (const k of Object.keys(localStorage)) if (k.startsWith(CACHE)) localStorage.removeItem(k) } catch { /* 무시 */ }
  }
}

function Workspace({ me }) {
  // 화면 언어: 중국어면 화면 글자를 자동 번역 (translate.js)
  const lang = useLang()
  useState(() => cacheOwner(me.id)) // 첫 화면을 그리기 전에 한 번
  // 앱을 닫아도 새 메시지 알림이 오도록 이 휴대폰의 푸시 주소를 서버에 올린다
  useEffect(() => { registerPush(supabase, me.id) }, [me.id])
  useEffect(() => { if (lang === 'zh') startUiTranslation(); else stopUiTranslation() }, [lang])
  const [profiles, setProfiles] = useState({})
  const [rooms, setRooms] = useState([])
  const [members, setMembers] = useState({}) // roomId -> [{user_id, role, last_read_at}]
  const [msgs, setMsgs] = useState({}) // roomId -> messages[]
  const [reactions, setReactions] = useState({}) // messageId -> [{user_id, emoji}]
  const [events, setEvents] = useState([])
  const [cats, setCats] = useState(null) // null = 서버에 분류 표가 아직 없음
  const [tasks, setTasks] = useState([])
  const [admins, setAdmins] = useState(new Set()) // 관리자 user_id (서버에 007 이 없으면 비어 있음)
  const [view, setView] = useState('chat')
  const [roomId, setRoomId] = useState(SOLO)
  // 휴대폰: 채팅 탭이어도 방 목록만 보고 있으면 false (그때는 roomId 방을 읽음 처리하지 않는다)
  const [mReading, setReading] = useState(false)
  const [unread, setUnread] = useState({})
  const [lastFrom, setLastFrom] = useState({}) // roomId -> 마지막으로 보낸 사람 (안 읽은 대화 동그라미에 쓴다)
  const [calSel, setCalSel] = useState(null)
  const [dialog, setDialog] = useState(null)
  const reworkSeen = useRef(null) // useTaskLogs 의 reworkSeen (아래에서 만들어진다)
  const [panel, setPanel] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [error, setError] = useState('')
  const mobile = useMobile() && !desktop // PC 프로그램은 창을 좁혀도(따로 띄운 방 포함) PC 화면을 쓴다: 창 끌기·크기 조절 막대가 있어야 해서
  const reading = !mobile || mReading
  const [online, setOnline] = useState(new Set())
  const [onlineDev, setOnlineDev] = useState({}) // userId -> Set('pc'|'m')
  const [version, setVersion] = useState('')
  useEffect(() => { setVersion(UI_VERSION) }, [])

  const live = useRef({})
  // PC 2분할: 왼쪽은 늘 전체 채팅방, 오른쪽은 고른 방. 켜기/끄기·나눈 크기는 기억한다. 좁은 창(1000px 미만)에서는 나누지 않는다
  const [split, toggleSplit] = useSplitOn()
  const [wide, setWide] = useState(() => window.matchMedia?.('(min-width: 1000px)').matches ?? true)
  useEffect(() => { const q = window.matchMedia?.('(min-width: 1000px)'); if (!q) return; const h = () => setWide(q.matches); q.addEventListener('change', h); return () => q.removeEventListener('change', h) }, [])
  const allRoom = rooms.find((r) => r.type === 'open' && !teamOf(r) && r.name !== REQUEST_ROOM)
  const splitId = !mobile && !SOLO && split && wide && view === 'chat' && allRoom && roomId && roomId !== allRoom.id && rooms.find((r) => r.id === roomId)?.type !== 'notice' ? allRoom.id : null
  live.current = { view, roomId, profiles, rooms, msgs, tasks, splitId, reading }
  const fail = (e) => { if (e) setError(e.message || String(e)) }
  // 이모지 반응을 받아 넣는다 (공지 [읽음] 포함). 불러오는 사이에 누른 반응(투표 등)은 지우지 않는다
  const addReactions = useCallback(async (ids) => {
    if (!ids.length) return
    const t0 = Date.now()
    let rx = []
    for (let from = 0; ; from += 1000) { // 한 번에 1000줄까지만 오므로 나눠 받는다
      // 나눠 받을 때 순서가 확실해야 줄이 빠지거나 겹치지 않는다 (message_id 만으로 정렬하면 페이지 사이에서 읽음 기록이 빠졌다)
      const r = await supabase.from('message_reactions').select('message_id,user_id,emoji').in('message_id', ids).order('message_id').order('user_id').order('emoji').range(from, from + 999)
      if (r.error) { rx = rx.length ? rx : null; break } // 003 이전 서버면 조용히 건너뜀
      rx.push(...(r.data || []))
      if ((r.data || []).length < 1000) break
    }
    if (!rx) return
    return () => setReactions((all) => {
      const n = { ...all }
      const fresh = ids.flatMap((id) => (all[id] || []).filter((x) => x._t > t0))
      for (const id of ids) delete n[id]
      for (const x of rx) (n[x.message_id] ||= []).push(x)
      for (const x of fresh) if (!n[x.message_id]?.some((y) => y.user_id === x.user_id && y.emoji === x.emoji)) (n[x.message_id] ||= []).push(x)
      return n
    })
  }, [])
  const msgsRef = useRef(msgs)
  msgsRef.current = msgs
  const hist = useHistory({ msgsRef, setMsgs, fail, addReactions: useCallback(async (ids) => { (await addReactions(ids))?.() }, [addReactions]) })
  const histRef = useRef(hist)
  histRef.current = hist

  const myProfile = profiles[me.id]
  // 전화번호가 비어 있는 직원에게 한 번 묻는다 (서버에 phone 칸이 있을 때만, [나중에]는 3일 동안 안 물음)
  const [phoneAsked, setPhoneAsked] = useState(false)
  const askPhone = !SOLO && !phoneAsked && myProfile && 'phone' in myProfile && !myProfile.phone && deptOf(myProfile)
    && Date.now() - Number((() => { try { return localStorage.getItem('qm-phone-later') } catch { return 0 } })() || 0) > 3 * 86400000
  const isAdmin = admins.has(me.id)
  const isManager = deptOf(myProfile)?.name === '경영지원부' || isAdmin
  const commute = useCommute(me) // 출퇴근 기록 (028)
  const [pwReqs, loadPwReqs] = usePwRequests(isAdmin, profiles) // 비밀번호 찾기 요청 (관리자만)
  const [signups, loadSignups] = useSignups(isAdmin) // 가입 승인을 기다리는 사람 (관리자만)

  // 1:1 방 이름은 상대방 이름
  const roomName = useCallback((r) => {
    if (!r) return ''
    if (r.type !== 'dm') return r.name
    const other = (members[r.id] || []).find((m) => m.user_id !== me.id)
    return other ? profiles[other.user_id]?.name ?? '알 수 없음' : '(나간 대화)'
  }, [members, profiles, me.id])

  const loadProfiles = useCallback(async () => {
    const { data, error } = await supabase.from('profiles').select('*')
    fail(error)
    if (data) setProfiles(Object.fromEntries(data.map((p) => [p.id, p])))
  }, [])
  const loadAdmins = useCallback(async () => {
    const { data } = await supabase.from('admins').select('user_id')
    setAdmins(new Set((data || []).map((x) => x.user_id)))
  }, [])
  const loadRooms = useCallback(async () => {
    // 방 참여자는 1:1 방이 늘면 1000줄을 넘는다. 서버는 한 번에 1000줄만 주므로 나눠서 모두 받는다
    // (안 그러면 뒤쪽 팀방의 참여자가 빠져서 [전원 부르기]가 사라진다)
    const allMembers = async () => {
      const out = []
      for (let from = 0; ; from += 1000) {
        const q = await supabase.from('room_members').select('room_id,user_id,role,last_read_at').order('room_id').order('user_id').range(from, from + 999)
        if (q.error) return { error: q.error }
        out.push(...q.data)
        if (q.data.length < 1000) return { data: out }
      }
    }
    const [r, m] = await Promise.all([
      supabase.from('rooms').select('*').order('created_at'),
      allMembers()
    ])
    fail(r.error || m.error)
    if (m.data) {
      const g = {}
      for (const x of m.data) (g[x.room_id] ||= []).push(x)
      setMembers(g)
    }
    if (r.data) {
      // 처음에 기본으로 만들어졌던 '잡담' 방은 쓰지 않는다 (사용자 요청)
      r.data = r.data.filter((x) => !(x.name === '잡담' && !x.created_by))
      setRooms(r.data)
      setRoomId((cur) => (cur && r.data.some((x) => x.id === cur) ? cur : r.data[0]?.id ?? null))
      // 공지·전체방은 자동으로 멤버가 된다 (안 읽은 수 계산용)
      const mine = new Set((m.data || []).filter((x) => x.user_id === me.id).map((x) => x.room_id))
      const join = r.data.filter((x) => ['notice', 'open'].includes(x.type) && !mine.has(x.id))
        .map((x) => ({ room_id: x.id, user_id: me.id }))
      if (join.length) await supabase.from('room_members').upsert(join, { onConflict: 'room_id,user_id', ignoreDuplicates: true })
    }
  }, [me.id])
  const loadUnread = useCallback(async () => {
    const [{ data }, mine] = await Promise.all([
      supabase.rpc('unread_counts'),
      desktop?.clearNotify ? supabase.from('room_members').select('room_id,last_read_at').eq('user_id', me.id) : null
    ])
    // PC: 휴대폰 등 다른 기기에서 이미 읽은 메시지의 알림은 Windows 알림 센터에서 지운다
    if (mine?.data) clearReadNotify(Object.fromEntries(mine.data.map((x) => [x.room_id, x.last_read_at])))
    if (!data) return null
    const now = Object.fromEntries(data.map((x) => [x.room_id, Number(x.n)]))
    setUnread(now)
    return now
  }, [me.id])
  const loadEvents = useCallback(async () => {
    const { data, error } = await supabase.from('events').select('*').order('date').order('time')
    fail(error)
    if (data) setEvents(data.map(fillTime))
  }, [])
  const loadCats = useCallback(async () => {
    const { data, error } = await supabase.from('event_categories').select('*').order('created_at')
    setCats(error ? null : data)
  }, [])
  const loadTasks = useCallback(async () => {
    const { data, error } = await supabase.from('tasks').select('*').order('created_at', { ascending: false }).limit(500)
    fail(error)
    if (data) setTasks(data)
  }, [])
  const loadMsgs = useCallback(async (rid) => {
    // 저장해 둔 최근 글을 먼저 보여준다 (서버에서 받는 동안 빈 화면 대신)
    const cached = cacheGet(rid)
    if (cached?.length) setMsgs((m) => (m[rid] ? m : { ...m, [rid]: cached.map((x) => ({ ...x, _c: true })) }))
    const { data, error } = await supabase.from('messages').select('*')
      .eq('room_id', rid).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(FIRST)
    fail(error)
    // 이모지 반응(공지 [읽음] 포함)을 먼저 다 받은 뒤 글과 함께 넣는다.
    // 글만 먼저 들어가면 읽은 공지도 잠깐 '안 읽음'으로 보여 확인 창이 다시 떴다 (업데이트·재시작 때마다)
    const putRx = await addReactions((data || []).map((x) => x.id))
    if (data) {
      data.reverse()
      // 위로 올려 더 받아 둔 지난 대화가 새 목록과 이어지면 남긴다 (다시 연결될 때 보던 자리를 잃지 않게)
      const keepOlder = (list) => {
        if (!data.length || !list?.length || list.some((x) => x._c)) return []
        const i = list.findIndex((x) => x.id === data[0].id)
        return i > 0 ? list.slice(0, i) : []
      }
      if (!keepOlder(msgsRef.current[rid]).length) histRef.current.setTop((t) => ({ ...t, [rid]: data.length < FIRST }))
      // 서버 목록으로 바꾸되, 아직 보내는 중·실패한 내 글은 남긴다
      setMsgs((m) => ({ ...m, [rid]: [...keepOlder(m[rid]), ...data, ...(m[rid] || []).filter((x) => (x._pending || x._failed) && !data.some((y) => y.id === x.id))] }))
    }
    putRx?.()
  }, [addReactions])

  // 서버의 읽음 시각 기준으로 안 읽음 수를 다시 가져온다 (여러 번 불려도 0.6초에 한 번)
  const syncTimer = useRef(null)
  const syncUnread = useCallback((rid) => {
    if (rid) clearRoomNotify(rid)
    clearTimeout(syncTimer.current)
    syncTimer.current = setTimeout(() => loadUnread(), 600)
  }, [loadUnread])
  useEffect(() => {
    const onFocus = () => syncUnread()
    window.addEventListener('focus', onFocus)
    const i = setInterval(() => syncUnread(), 120000) // 실시간 연결이 잠깐 끊겨 놓친 경우 대비
    return () => { window.removeEventListener('focus', onFocus); clearInterval(i) }
  }, [syncUnread])

  // 읽음 처리 (서버에 저장 → 다른 PC, 휴대폰에서도 유지)
  const markRead = useCallback(async (rid) => {
    if (!rid) return
    setUnread((u) => (u[rid] ? { ...u, [rid]: 0 } : u))
    clearRoomNotify(rid)
    // 휴대폰 시계가 서버보다 늦으면 '지금'이 마지막 메시지보다 앞서서 서버가 계속 안 읽음으로 센다.
    // 그래서 이 방에서 받은 가장 늦은 메시지 시각보다 뒤로 저장한다
    let at = Date.now()
    for (const x of live.current.msgs?.[rid] || []) { const t = Date.parse(x.created_at); if (t >= at) at = t + 1 }
    clearReadNotify({ [rid]: at })
    await supabase.from('room_members').update({ last_read_at: new Date(at).toISOString() })
      .eq('room_id', rid).eq('user_id', me.id)
  }, [me.id])

  // 실시간 연결: 폰이 잠들거나 네트워크가 바뀌면 끊긴 채로 남을 수 있어서, 끊기면 다시 만든다
  const [rtKey, setRtKey] = useState(0)
  const rtCh = useRef(null)
  useEffect(() => {
    if (rtKey === 0) { loadProfiles(); loadAdmins(); loadRooms().then(loadUnread); loadEvents(); loadTasks(); loadCats() }
    let dead = false
    const ch = rtCh.current = supabase.channel('uptalk' + (rtKey ? '-' + rtKey : ''))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: m }) => {
        setMsgs((all) => (all[m.room_id] ? { ...all, [m.room_id]: withReal(all[m.room_id], m) } : all))
        if (m.user_id === me.id) return
        const { view, roomId, profiles, rooms } = live.current
        const looking = view === 'chat' && live.current.reading && (roomId === m.room_id || live.current.splitId === m.room_id) && onScreen()
        if (looking) { markRead(m.room_id); return }
        setUnread((u) => ({ ...u, [m.room_id]: (u[m.room_id] || 0) + 1 }))
        setLastFrom((x) => ({ ...x, [m.room_id]: m.user_id }))
        // 나와 관련된 톡만 우측 하단 팝업: 1:1, 내가 속한 프로젝트방, 공지, 나를 @언급, 내 글에 답장
        const room = rooms.find((r) => r.id === m.room_id)
        const myName = profiles[me.id]?.name
        const mentioned = myName && m.body?.includes('@' + myName)
        const repliedToMe = m.reply_to && Object.values(live.current.msgs || {}).flat().some((x) => x.id === m.reply_to && x.user_id === me.id)
        // 휴대폰 앱은 카톡처럼 모든 방의 새 메시지를 알린다. PC 는 1:1·프로젝트·공지와 나를 부른 메시지만
        if (!isAndroid && !isIOS && !(room && ['dm', 'project', 'notice'].includes(room.type)) && !mentioned && !repliedToMe) return
        if (room?.type === 'notice' && desktop?.showNotice) return // 공지는 [읽음] 창으로 따로 띄운다
        if (isMuted(m.room_id) && !mentioned && room?.type !== 'notice') return // 알림 끈 방 (나를 부른 메시지는 알린다)
        const p = profiles[m.user_id]
        const d = deptOf(p)
        const where = room?.type === 'dm' ? '' : room?.type === 'notice' ? ` · [공지] ${room.name}` : ` · ${room?.name ?? ''}`
        const what = m.body || (isPhoto(m.file_type, m.file_name) ? '사진을 보냈어요' : m.file_name ? `파일: ${m.file_name}` : m.event_id ? '일정을 공유했어요' : '')
        notify({
          title: room?.type === 'dm' ? `${p?.name || ''} (1:1)` : room?.type === 'notice' ? `[공지] ${room.name}` : room?.name || '큐엠톡',
          body: `${p?.name || ''}: ` + (mentioned ? '(나를 언급) ' : repliedToMe ? '(답장) ' : '') + what,
          msgId: m.id, at: m.created_at, roomId: m.room_id, initial: (p?.name || 'Q')[0], color: d?.color, ink: d?.ink,
          sender: p?.name || '', text: (mentioned ? '(나를 언급) ' : repliedToMe ? '(답장) ' : '') + what
        })
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, ({ new: m }) => {
        setMsgs((all) => all[m.room_id] ? { ...all, [m.room_id]: all[m.room_id].map((x) => (x.id === m.id ? m : x)) } : all)
        histRef.current.patch((l) => l.map((x) => (x.id === m.id ? m : x)))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions' }, ({ new: r }) => {
        setReactions((all) => {
          const l = all[r.message_id] || []
          if (l.some((x) => x.user_id === r.user_id && x.emoji === r.emoji)) return all
          return { ...all, [r.message_id]: [...l, r] }
        })
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions' }, ({ old: r }) => {
        if (!r?.message_id) return
        setReactions((all) => ({ ...all, [r.message_id]: (all[r.message_id] || []).filter((x) => !(x.user_id === r.user_id && x.emoji === r.emoji)) }))
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, ({ old }) => {
        desktop?.closeNotice?.(old.id) // 지운 공지의 확인 창도 닫는다
        setMsgs((all) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.filter((x) => x.id !== old.id)])))
        histRef.current.patch((l) => l.filter((x) => x.id !== old.id))
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_members' }, (p) => {
        // 읽음 시각만 바뀐 경우는 그 줄만 고친다
        if (p.eventType === 'UPDATE') {
          // 내가 다른 기기(휴대폰·다른 PC)에서 읽었으면 이 기기의 안 읽음 수도 서버 기준으로 다시 맞춘다
          if (p.new.user_id === me.id) syncUnread(p.new.room_id)
          setMembers((g) => {
            const list = g[p.new.room_id]
            if (!list) return g
            return { ...g, [p.new.room_id]: list.map((x) => (x.user_id === p.new.user_id ? { ...x, ...p.new } : x)) }
          })
          return
        }
        loadRooms()
        if (p.eventType === 'INSERT' && p.new.user_id === me.id) setTimeout(() => loadMsgs(p.new.room_id), 300)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, loadRooms)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, loadEvents)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_categories' }, loadCats)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, (p) => {
        loadTasks()
        if (p.eventType === 'INSERT' && p.new.assignee === me.id && p.new.created_by !== me.id) {
          const who = live.current.profiles[p.new.created_by]?.name || '동료'
          const p2 = live.current.profiles[p.new.created_by], d2 = deptOf(p2)
          const pt = parseTask(p.new)
          notify({ title: `${who}님이 ${pt.urgent ? '긴급 ' : ''}${pt.approval ? '결재를 요청' : '업무를 지시'}했어요`, body: pt.title + (pt.dueAt ? ` (${dueLabel(p.new)})` : ''), initial: pt.urgent ? '!' : (who || 'Q')[0], color: pt.urgent ? '#d93025' : d2?.color, ink: pt.urgent ? '#fff' : d2?.ink, view: 'tasks', key: `ask:${p.new.id}` })
        }
        // 업무 상태 변화 알림: 수락·완료(지시한 사람에게), 보완 요청(담당자에게)
        if (p.eventType === 'UPDATE') {
          const old = live.current.tasks.find((x) => x.id === p.new.id)
          if (!old) return
          const a = parseTask(old), b = parseTask(p.new)
          const name = (id) => live.current.profiles[id]?.name || '동료'
          if (b.approval) { // 결재: 승인은 여기서, 반려는 이유와 함께 tasklog.js 가 알린다
            if (p.new.created_by === me.id && !old.done && p.new.done && !b.cancelled) notify({ title: `${name(p.new.assignee)}님이 결재를 승인했어요`, body: b.title, initial: '✓', view: 'tasks' })
            if (p.new.assignee === me.id && a.status === 'rejected' && b.status === 'wait') notify({ title: `${name(p.new.created_by)}님이 결재를 다시 요청했어요`, body: b.title, initial: '!', view: 'tasks', key: `ask:${p.new.id}` })
            return
          }
          if (p.new.created_by === me.id && p.new.assignee !== me.id) {
            if (a.status !== 'rejected' && b.status === 'rejected') notify({ title: `${name(p.new.assignee)}님이 업무를 거절했어요`, body: b.title + (b.rejectReason ? ` · ${b.rejectReason}` : ''), initial: '!', color: '#d93025', ink: '#fff', view: 'tasks' })
            if ((a.status === 'wait' || a.status === 'rejected') && b.status === 'doing') notify({ title: `${name(p.new.assignee)}님이 업무를 수락했어요`, body: b.title, initial: '✓', view: 'tasks' })
            if (!old.done && p.new.done) notify({ title: `${name(p.new.assignee)}님이 업무를 끝냈어요`, body: `${b.title} · 확인해 주세요`, initial: '✓', view: 'tasks' })
          }
          if (p.new.assignee === me.id && old.assignee !== me.id && p.new.created_by !== me.id) {
            notify({ title: `${name(p.new.created_by)}님이 업무를 다시 지시했어요`, body: b.title, initial: '!', view: 'tasks', key: `ask:${p.new.id}` })
          }
          if (p.new.assignee === me.id && p.new.created_by !== me.id && !a.rework && b.rework) {
            // 이유가 담긴 알림은 tasklog.js 가 띄운다. 이유 없이 온 요청(예전 버전에서 보냄)만 여기서 알린다
            setTimeout(() => {
              if (Date.now() - (reworkSeen.current?.current[p.new.id] || 0) < 60e3) return
              notify({ title: `${name(p.new.created_by)}님이 보완을 요청했어요`, body: b.title, initial: '!', color: '#d93025', ink: '#fff', view: 'tasks', key: `task:${p.new.id}` })
            }, 2000)
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, loadProfiles)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'admins' }, loadAdmins)
      .subscribe((status) => {
        if (dead) return
        if (status === 'SUBSCRIBED') {
          // 끊긴 사이에 온 메시지: 보고 있는 방은 다시 받고, 다른 방은 열 때 새로 받게 비운다
          const rid = live.current.roomId
          setMsgs((m) => (rid && m[rid] ? { [rid]: m[rid] } : {}))
          if (rid) loadMsgs(rid)
          loadRooms().then(loadUnread); loadEvents(); loadTasks()
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          dead = true
          setTimeout(() => setRtKey((k) => k + 1), 3000)
        }
      })
    return () => { dead = true; supabase.removeChannel(ch) }
  }, [me.id, rtKey, loadProfiles, loadAdmins, loadRooms, loadUnread, loadEvents, loadTasks, loadMsgs, markRead, loadCats, syncUnread])

  // 앱으로 돌아오면: 연결이 살아 있는지 보고, 끊겼으면 다시 잇는다 (다시 이어지면 위에서 메시지를 새로 받는다)
  useEffect(() => {
    let last = Date.now()
    const back = () => {
      if (document.visibilityState !== 'visible') return
      const st = rtCh.current?.state
      if (st !== 'joined' && st !== 'joining') return setRtKey((k) => k + 1)
      // 연결은 살아 있어 보여도 오래 떠나 있었으면 보고 있는 방을 한 번 새로 받는다
      if (Date.now() - last > 60000) {
        const rid = live.current.roomId
        setMsgs((m) => (rid && m[rid] ? { [rid]: m[rid] } : {}))
        if (rid) loadMsgs(rid)
        loadRooms().then(loadUnread)
      }
      last = Date.now()
    }
    const away = () => { if (document.visibilityState === 'hidden') last = Date.now() }
    document.addEventListener('visibilitychange', back); document.addEventListener('visibilitychange', away)
    window.addEventListener('online', back)
    return () => { document.removeEventListener('visibilitychange', back); document.removeEventListener('visibilitychange', away); window.removeEventListener('online', back) }
  }, [loadMsgs, loadRooms, loadUnread])

  useEffect(() => { if (roomId && !msgs[roomId]) loadMsgs(roomId) }, [roomId, msgs, loadMsgs])
  useEffect(() => { if (splitId && !msgs[splitId]) loadMsgs(splitId) }, [splitId, msgs, loadMsgs])

  // 접속 중인 사람 (Realtime Presence, 휴대폰 앱과 같은 채널)
  useEffect(() => {
    // 접속 중 표시. 연결이 끊기면(절전·네트워크) 다시 들어간다. 나는 항상 접속 중으로 보인다
    let ch, dead = false, retry
    const join = () => {
      if (dead) return
      const old = ch
      ch = null
      if (old) supabase.removeChannel(old)
      const c = ch = supabase.channel('online', { config: { presence: { key: me.id } } })
      const sync = () => {
        const all = Object.values(c.presenceState()).flat()
        setOnline(new Set([me.id, ...all.map((x) => x.user_id)]))
        // 사람별 접속 기기: 'pc' | 'm' (둘 다면 둘 다)
        const dev = {}
        for (const x of all) (dev[x.user_id] ||= new Set()).add(x.dev || 'pc')
        setOnlineDev(dev)
      }
      c.on('presence', { event: 'sync' }, sync)
        .subscribe((s) => {
          if (c !== ch) return // 예전 연결의 알림은 무시
          if (s === 'SUBSCRIBED') c.track({ user_id: me.id, at: new Date().toISOString(), dev: isAndroid || isIOS ? 'm' : 'pc' })
          if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') { clearTimeout(retry); retry = setTimeout(join, 5000) }
        })
    }
    setOnline((o) => new Set([...o, me.id]))
    join()
    const wake = () => { if (ch?.state !== 'joined') join() }
    const vis = () => { if (document.visibilityState === 'visible') wake() }
    window.addEventListener('focus', wake); window.addEventListener('online', wake); document.addEventListener('visibilitychange', vis)
    const i = setInterval(wake, isAndroid ? 20000 : 60000)
    return () => { dead = true; clearTimeout(retry); clearInterval(i); window.removeEventListener('focus', wake); window.removeEventListener('online', wake); document.removeEventListener('visibilitychange', vis); if (ch) supabase.removeChannel(ch) }
  }, [me.id])

  // 휴대폰 알림의 답장/읽음 버튼
  useEffect(() => onNotifyAction(async (type, d) => {
    if (!d?.roomId) return
    if (type === 'reply' && d.text) await supabase.from('messages').insert({ room_id: d.roomId, user_id: me.id, body: d.text })
    markRead(d.roomId)
  }), [me.id, markRead])

  // 보고 있는 방은 읽음 처리
  useEffect(() => {
    const check = () => { if (view === 'chat' && reading && roomId && onScreen()) { markRead(roomId); if (splitId) markRead(splitId) } }
    check()
    window.addEventListener('focus', check)
    window.addEventListener('qm-active', check)
    document.addEventListener('visibilitychange', check)
    return () => { window.removeEventListener('focus', check); window.removeEventListener('qm-active', check); document.removeEventListener('visibilitychange', check) }
    // 보고 있는 방의 안 읽음이 다시 생기면(서버에서 다시 받아 오거나 실시간을 놓친 경우) 바로 읽음 처리
  }, [view, reading, roomId, splitId, markRead, (unread[roomId] || 0) + (splitId ? unread[splitId] || 0 : 0)])

  const totalUnread = Object.entries(unread).filter(([k]) => rooms.some((r) => r.id === k)).reduce((a, [, b]) => a + b, 0)
  useEffect(() => { desktop?.badge(totalUnread); setAppBadge(totalUnread) }, [totalUnread])
  // 작업표시줄 큐엠 아이콘 오른쪽 클릭 목록: 안 읽은 방 먼저, 그다음 최근에 대화한 방
  const lastAt = (r) => { const a = msgs[r.id]; if (!a?.length) return 0; return Math.max(Date.parse(a[0].created_at) || 0, Date.parse(a[a.length - 1].created_at) || 0) }
  const jumpRooms = rooms
    .filter((r) => r.type !== 'notice' && r.name !== REQUEST_ROOM)
    .map((r) => ({ id: r.id, title: roomName(r), unread: unread[r.id] || 0, at: lastAt(r) }))
    .filter((r) => r.unread > 0 || r.at > 0)
    .sort((a, b) => (b.unread > 0) - (a.unread > 0) || b.at - a.at)
    .slice(0, 10)
  const jumpKey = JSON.stringify(jumpRooms.map((r) => [r.id, r.title, r.unread]))
  useEffect(() => { desktop?.jumpList?.(jumpRooms.map(({ id, title, unread }) => ({ id, title, unread }))) }, [jumpKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // 따로 띄운 방 창은 작업표시줄 미리보기에 방 이름이 보이게
  useEffect(() => { if (SOLO) { const r = rooms.find((x) => x.id === SOLO); if (r) document.title = roomName(r) } }, [rooms, roomName])
  useEffect(() => {
    if (view !== 'tasks' && view !== 'cal') return
    clearViewNotify(view)
    if (!desktop) return
    const h = () => clearViewNotify(view) // PC: 그 화면을 켜 둔 채 창으로 돌아왔을 때도
    window.addEventListener('focus', h)
    return () => window.removeEventListener('focus', h)
  }, [view])
  // 휴대폰에서 수락·거절했거나 끝낸 업무의 알림은 PC 알림 센터에서도 지운다
  useEffect(() => {
    if (!desktop?.clearNotify) return
    clearKeyNotify(tasks.flatMap((t) => {
      const p = parseTask(t)
      if (t.done || p.failed || p.status === 'rejected') return [`ask:${t.id}`, `task:${t.id}`]
      return p.status === 'wait' ? [] : [`ask:${t.id}`]
    }))
  }, [tasks])

  // 공지·1:1 메시지를 10분 넘게 안 읽고 있으면 한 번 더 알린다 (방마다 한 번)
  const unreadSince = useRef({})
  const liveUnread = useRef({})
  liveUnread.current = { unread, rooms, roomName }
  useEffect(() => {
    const late = (s) => s && !s.done && Date.now() - s.at > 10 * 60000
    const i = setInterval(async () => {
      let { unread, rooms } = liveUnread.current
      const seen = unreadSince.current
      // 알리기 직전에 서버에 다시 물어본다: PC 가 절전에서 깨어난 직후에는 휴대폰에서 이미 읽은 것도 안 읽음으로 남아 있다
      if (rooms.some((r) => unread[r.id] && late(seen[r.id]))) {
        unread = await loadUnread().catch(() => null)
        if (!unread) return // 아직 연결이 안 됐으면 다음 차례에
      }
      const now = Date.now()
      for (const r of rooms) {
        const n = unread[r.id] || 0
        if (!n || !['notice', 'dm'].includes(r.type)) { delete seen[r.id]; continue }
        const s = (seen[r.id] ||= { at: now, done: false })
        if (late(s)) {
          s.done = true
          notify({ title: `안 읽은 ${r.type === 'notice' ? '공지' : '메시지'} ${n}개가 있어요`, body: `${liveUnread.current.roomName(r)} · 눌러서 확인해 주세요`, roomId: r.id, initial: '!' })
        }
      }
    }, 60000)
    return () => clearInterval(i)
  }, [loadUnread])

  // ---------- 쓰기 ----------
  // 예약 메시지: 시간이 되면 보낸다 (따로 띄운 창은 빼고 메인 창에서만)
  useEffect(() => {
    if (SOLO || mobile) return // 휴대폰 화면은 mobile/extras.jsx 의 useScheduler 가 같은 목록을 보낸다
    const run = () => flushSched(me.id, async (it) => !(await supabase.from('messages').insert({ room_id: it.room_id, user_id: me.id, body: it.body })).error)
    run()
    const i = setInterval(run, 15000)
    return () => clearInterval(i)
  }, [me.id, mobile])
  const roomPrefs = useRoomPrefs()
  // 보내기: 누르는 즉시 '보내는 중'으로 화면에 보이고, 서버가 저장한 글을 받으면 바로 바꿔 끼운다.
  // 실시간 연결이 잠깐 멈춰 있어도(휴대폰에서 잠깐 다른 앱을 봤을 때 등) 보낸 글이 바로 보인다.
  // 15초 안에 답이 없거나 실패하면 '전송 실패'로 표시하고 [다시 보내기]를 띄운다
  const sendTo = async (rid, fields, tmpId) => {
    const tmp = tmpId || 'tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)
    const row = { id: tmp, room_id: rid, user_id: me.id, created_at: new Date().toISOString(), ...fields, _pending: true, _send: fields }
    hist.close(rid) // 지난 대화를 보다가 보내면 최근 대화로 돌아온다
    setMsgs((all) => ({ ...all, [rid]: [...(all[rid] || []).filter((x) => x.id !== tmp), row] }))
    let res
    try {
      res = await supabase.from('messages').insert({ room_id: rid, user_id: me.id, ...fields }).select().abortSignal(AbortSignal.timeout ? AbortSignal.timeout(15000) : new AbortController().signal).single()
    } catch (e) { res = { error: e } }
    if (res.error || !res.data) {
      setMsgs((all) => ({ ...all, [rid]: (all[rid] || []).map((x) => (x.id === tmp ? { ...x, _pending: false, _failed: true } : x)) }))
      fail(res.error && { ...res.error, message: '메시지를 보내지 못했어요. 글 옆 [다시 보내기]를 눌러 주세요. (' + (res.error.message || res.error) + ')' })
      return
    }
    setMsgs((all) => ({ ...all, [rid]: withReal((all[rid] || []).filter((x) => x.id !== tmp), res.data) }))
  }
  const resend = (m) => sendTo(m.room_id, m._send, m.id)
  const dropFailed = (m) => setMsgs((all) => ({ ...all, [m.room_id]: (all[m.room_id] || []).filter((x) => x.id !== m.id) }))
  const send = (fields) => sendTo(roomId, fields)
  const editMsg = async (id, body) => fail((await supabase.from('messages').update({ body, edited_at: new Date().toISOString() }).eq('id', id)).error)
  const react = async (mid, emoji) => {
    const has = (reactions[mid] || []).some((x) => x.user_id === me.id && x.emoji === emoji)
    setReactions((all) => ({ ...all, [mid]: has ? (all[mid] || []).filter((x) => !(x.user_id === me.id && x.emoji === emoji)) : [...(all[mid] || []), { message_id: mid, user_id: me.id, emoji, _t: Date.now() }] }))
    const r = has
      ? await supabase.from('message_reactions').delete().eq('message_id', mid).eq('user_id', me.id).eq('emoji', emoji)
      : await supabase.from('message_reactions').insert({ message_id: mid, user_id: me.id, emoji })
    fail(r.error)
  }

  // 경영지원부가 접속하면 기본 '잡담' 방을 서버에서도 지운다 (한 번만 실행됨)
  useEffect(() => {
    if (!isManager) return
    supabase.from('rooms').delete().eq('name', '잡담').is('created_by', null).then(() => {})
  }, [isManager])

  // 알림 팝업을 누르면 그 방을 연다
  // 알림의 [읽음] 버튼
  useEffect(() => desktop?.onMarkRead?.((rid) => markRead(rid)), [markRead])
  useEffect(() => desktop?.onOpenRoom?.((rid) => { setView('chat'); setRoomId(rid); calls.dropNudge(rid) }), [])
  const delMsg = async (id) => {
    const { data, error } = await supabase.from('messages').delete().eq('id', id).select('id')
    if (error) return fail(error)
    if (!data?.length) return setError('남의 글은 관리자만 지울 수 있어요.')
    setMsgs((all) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.filter((x) => x.id !== id)])))
    hist.patch((l) => l.filter((x) => x.id !== id))
    desktop?.closeNotice?.(id)
  }

  const createRoom = async (fields, invite) => {
    const { data, error } = await supabase.from('rooms').insert({ ...fields, created_by: me.id }).select().single()
    if (error) return fail(error)
    const rows = [{ room_id: data.id, user_id: me.id, role: 'owner' }, ...invite.map((u) => ({ room_id: data.id, user_id: u }))]
    fail((await supabase.from('room_members').insert(rows)).error)
    if (teamOf(data)) await supabase.from('messages').insert({ room_id: data.id, user_id: me.id, body: `${teamOf(data)} 팀 채팅방을 만들었어요. 부서원은 자동으로 들어와요.` })
    else if (invite.length) await supabase.from('messages').insert({ room_id: data.id, user_id: me.id, body: `${invite.map((u) => profiles[u]?.name).join(', ')}님을 초대했어요.` })
    await loadRooms()
    setRoomId(data.id); setView('chat')
  }
  const openDm = async (other) => {
    const mine = new Set((Object.entries(members)).filter(([, l]) => l.some((x) => x.user_id === me.id)).map(([k]) => k))
    const existing = rooms.find((r) => r.type === 'dm' && mine.has(r.id) && (members[r.id] || []).some((x) => x.user_id === other))
    if (existing) { setRoomId(existing.id); setView('chat'); return }
    const { data, error } = await supabase.from('rooms').insert({ type: 'dm', name: '1:1', created_by: me.id }).select().single()
    if (error) return fail(error)
    fail((await supabase.from('room_members').insert([
      { room_id: data.id, user_id: me.id, role: 'owner' }, { room_id: data.id, user_id: other, role: 'owner' }
    ])).error)
    await loadRooms()
    setRoomId(data.id); setView('chat')
  }
  const invite = async (ids) => {
    fail((await supabase.from('room_members').insert(ids.map((u) => ({ room_id: roomId, user_id: u })))).error)
    await supabase.from('messages').insert({ room_id: roomId, user_id: me.id, body: `${ids.map((u) => profiles[u]?.name).join(', ')}님을 초대했어요.` })
    loadRooms()
  }
  const kick = async (uid) => {
    fail((await supabase.from('room_members').delete().eq('room_id', roomId).eq('user_id', uid)).error)
    await supabase.from('messages').insert({ room_id: roomId, user_id: me.id, body: `${profiles[uid]?.name}님을 내보냈어요.` })
    loadRooms()
  }
  const leave = async () => {
    const r = rooms.find((x) => x.id === roomId)
    if (r && r.type !== 'dm') await supabase.from('messages').insert({ room_id: roomId, user_id: me.id, body: '방에서 나갔어요.' })
    fail((await supabase.from('room_members').delete().eq('room_id', roomId).eq('user_id', me.id)).error)
    setPanel(false); setRoomId(null); loadRooms()
  }
  const deleteRoom = async () => {
    fail((await supabase.from('rooms').delete().eq('id', roomId)).error)
    setPanel(false); setRoomId(null); loadRooms()
  }
  const editRoom = async (f) => { fail((await supabase.from('rooms').update(f).eq('id', roomId)).error); loadRooms() }
  const pinIn = async (rid, msgId) => { fail((await supabase.from('rooms').update({ pinned_message_id: msgId }).eq('id', rid)).error); loadRooms() }
  const pin = (msgId) => pinIn(roomId, msgId)

  const addEvent = async (ev, shareRoom) => {
    const { data, error } = await supabase.from('events').insert({ ...ev, created_by: me.id }).select().single()
    if (error) return fail(error)
    if (shareRoom) fail((await supabase.from('messages').insert({ room_id: shareRoom, event_id: data.id, user_id: me.id })).error)
    setCalSel(ev.date)
    loadEvents()
  }
  const updateEvent = async (id, ev) => { fail((await supabase.from('events').update(ev).eq('id', id)).error); loadEvents() }
  const saveCat = async (id, c) => {
    const r = id ? await supabase.from('event_categories').update(c).eq('id', id)
      : await supabase.from('event_categories').insert({ ...c, created_by: me.id })
    fail(r.error); loadCats()
  }
  const delCat = async (id) => { fail((await supabase.from('event_categories').delete().eq('id', id)).error); loadCats() }
  const delEvent = async (id) => { fail((await supabase.from('events').delete().eq('id', id)).error); loadEvents() }
  // 업무 첨부(사진·캡처·파일): 올린 뒤 tasks.files 에 [{url,name,type,size}] 로 둔다 (015_task_files.sql)
  const withFiles = async ({ _files = [], _kept, ...t }) => {
    if (!_files.length && _kept === undefined) return t
    const up = []
    for (const f of _files) { try { const m = await uploadFile(f, me.id); up.push({ url: m.file_url, name: m.file_name, type: m.file_type, size: m.file_size }) } catch (e) { fail(e) } }
    const all = [...(_kept || []), ...up]
    const r = all.length || _kept?.length === 0 ? { ...t, files: all.length ? all : null } : t
    return up.length < _files.length ? { ...r, _lost: true } : r
  }
  const noFilesCol = (e) => e && (e.code === 'PGRST204' || e.code === '42703') && /files/.test(e.message || '')
  // 보냈으면 true. 결재 요청(_ap)은 파일이 하나라도 안 올라가면 보내지 않는다 (결재자가 빠진 서류를 보고 승인하지 않게)
  const addTask = async ({ _ap, ...t0 }) => {
    const { _lost, ...t } = await withFiles(t0)
    if (_ap) {
      if (_lost) return false
      const { error } = await supabase.from('tasks').insert({ ...t, title: withState(t, AP.ask), created_by: me.id })
      fail(error); loadTasks()
      return !error
    }
    // 팀 업무: 팀원(나 빼고)마다 한 건씩, 같은 묶음 id(g)와 팀 이름(tm)을 붙인다. 먼저 수락한 사람이 맡는다 (서버 019)
    let rows = [{ ...t, created_by: me.id }]
    if (String(t.assignee).startsWith('team:')) {
      const d = DEPTS.find((x) => x.color === t.assignee.slice(5))
      const mates = Object.values(profiles).filter((p) => isPerson(p) && p.color === d?.color && p.id !== me.id)
      if (!d || !mates.length) return setError('그 팀에 업무를 받을 사람이 없어요.')
      const g = Math.random().toString(36).slice(2, 10).padEnd(8, '0')
      const title = withState({ title: t.title }, { g, tm: d.name })
      rows = mates.map((p) => ({ ...t, title, assignee: p.id, created_by: me.id }))
    }
    let r = await supabase.from('tasks').insert(rows)
    if (noFilesCol(r.error)) { r = await supabase.from('tasks').insert(rows.map(({ files, ...rest }) => rest)); setError('업무는 보냈지만 사진은 못 붙였어요. 서버 설정(SQL)이 아직이에요.') }
    fail(r.error); loadTasks()
  }
  // 업무 상태: accept(수락) → done(완료, 확인 창) / undo(되돌리기) / check(지시자 확인) / rework(보완 요청)
  const saveTask = async (t, patch, done = t.done) => {
    const title = withState(t, patch)
    setTasks((all) => all.map((x) => (x.id === t.id ? { ...x, title, done } : x)))
    fail((await supabase.from('tasks').update({ title, done }).eq('id', t.id)).error)
  }
  const taskAction = (kind, t, extra) => {
    const name = parseTask(t).title
    if (parseTask(t).approval) {
      if (kind === 'accept') return saveTask(t, AP.ok(), true)
      if (kind === 'done') return setDialog({ type: 'confirm', title: '결재 승인', text: `"${name}" 결재를 승인할까요? 요청한 사람에게 알려요.`, ok: '승인', run: () => { saveTask(t, AP.ok(), true) } })
      if (kind === 'reject') return extra ? sendApReject(t, extra) : setDialog({ type: 'apno', task: t })
      if (kind === 'reassign') return saveTask(t, AP.wait)
      if (kind === 'undo') return saveTask(t, AP.wait, false)
    }
    if (kind === 'accept') return saveTask(t, { a: new Date(), r: null, m: null })
    if (kind === 'reject') return saveTask(t, { r: new Date(), m: extra || null })
    if (kind === 'reassign') return saveTask(t, { r: null, m: null })
    if (kind === 'done') return setDialog({ type: 'confirm', title: '업무 완료', text: `"${name}" 업무를 완료로 표시할까요? 지시한 사람에게 알려요.`, ok: '완료', run: () => saveTask(t, { c: new Date(), f: false, ...(parseTask(t).acceptedAt ? {} : { a: new Date() }) }, true) })
    if (kind === 'undo') return saveTask(t, { c: null, k: false }, false)
    if (kind === 'check') return saveTask(t, { k: true })
    if (kind === 'rework') return setDialog({ type: 'rework', task: t })
    if (kind === 'fail') return setDialog({ type: 'confirm', title: '업무 실패', text: `"${name}" 업무를 지금 실패로 처리할까요? ${profiles[t.assignee]?.name ?? '담당자'}님에게 1:1 메시지로 알려요.`, ok: '실패 처리', run: () => failTask(t, true) })
    if (kind === 'unfail' && !isAdmin) return setError('실패 취소는 관리자만 할 수 있어요.')
    if (kind === 'unfail') return setDialog({ type: 'confirm', title: '실패 취소', text: `"${name}" 업무의 실패를 취소할까요? 다시 자동으로 실패되지 않아요.`, ok: '실패 취소', run: () => failTask(t, false) })
  }
  // 보완 요청: 이유를 먼저 기록(task_logs)에 남기고 업무를 담당자에게 돌려보낸다. 이유를 못 남기면 돌려보내지 않는다
  const sendRework = async (t, note) => {
    if (!(await tl.addLog(t.id, { kind: 'rework', note }))) return false
    await saveTask(t, { c: null, k: false, f: true }, false)
    return true
  }
  // 결재 반려: 보완 요청처럼 이유를 먼저 남긴다
  const sendApReject = async (t, note) => {
    if (!(await tl.addLog(t.id, { kind: 'ap_no', note }))) return false
    await saveTask(t, AP.no(), false)
    return true
  }
  // 실패 처리·취소: 서버 함수(017)가 상태를 바꾸고 담당자에게 1:1 메시지를 보낸다. 서버 설정 전이면 내가 지시한 업무만 표시만 바꾼다
  const failTask = async (t, on) => {
    const { error } = await supabase.rpc('fail_task', { p_id: t.id, p_fail: on })
    if (!error) return loadTasks()
    if ((error.code === 'PGRST202' || error.code === '42883') && t.created_by === me.id) {
      await saveTask(t, { z: on ? new Date() : '0' })
      return setError('실패로 표시했지만 담당자에게 메시지는 못 보냈어요. 서버 설정(SQL 017)이 아직이에요.')
    }
    fail(error)
  }
  // 업무 흐름 (상황 기록 창): 못 함·연장 요청·질문 → 연장 승인/거절·답변·다시 지시·취소. 모두 기록(task_logs)에 남고 상대에게 알림
  const taskFlow = async (kind, t, { note = '', meta = null, files = [] } = {}) => {
    const ok = await tl.addLog(t.id, { kind, note, meta, files })
    if (!ok) return false
    const pt = parseTask(t)
    if (kind === 'decline') return saveTask(t, { a: null, r: new Date(), m: note || '못 하게 됐어요' })
    if (kind === 'cancel') return saveTask(t, { x: true }, true)
    if (kind === 'extend_ok' && meta?.due) {
      const at = new Date(meta.due)
      const p2 = (n) => String(n).padStart(2, '0')
      const d = `${at.getFullYear()}-${p2(at.getMonth() + 1)}-${p2(at.getDate())}`
      const plain = at.getHours() === END_HOUR && at.getMinutes() === 0 && !pt.urgent
      const title = withState({ title: rebuildTitle(t, pt.title, pt.memo, plain ? null : at, pt.urgent) }, isAdmin ? { z: null, y: null } : {}) // 기한이 늘어도 실패 기록은 남는다 (관리자가 연장하면 풀린다)
      setTasks((all) => all.map((x) => (x.id === t.id ? { ...x, title, due: d } : x)))
      fail((await supabase.from('tasks').update({ title, due: d }).eq('id', t.id)).error)
      return
    }
    if (kind === 'reassign' && meta?.to) {
      if (pt.failMarked && !isAdmin) return setError('실패한 업무는 관리자만 다른 사람에게 넘길 수 있어요.')
      const title = withState(t, { a: null, c: null, r: null, m: null, f: false, k: false, x: false, z: null, y: null })
      fail((await supabase.from('tasks').update({ assignee: meta.to, title, done: false }).eq('id', t.id)).error)
      loadTasks()
    }
  }
  const updateTask = async (id, f0) => {
    const { _lost, ...f } = await withFiles(f0)
    let r = await supabase.from('tasks').update(f).eq('id', id)
    if (noFilesCol(r.error)) { const { files, ...rest } = f; r = await supabase.from('tasks').update(rest).eq('id', id); setError('사진은 못 붙였어요. 서버 설정(SQL)이 아직이에요.') }
    fail(r.error); loadTasks()
  }
  const delTask = async (id) => {
    const t = tasks.find((x) => x.id === id)
    if (t && parseTask(t).failMarked && !isAdmin) return setError('실패한 업무는 관리자만 지울 수 있어요.')
    fail((await supabase.from('tasks').delete().eq('id', id)).error); loadTasks()
  }

  const room = rooms.find((r) => r.id === roomId)
  const roomMembers = members[roomId] || []
  // 방 권한은 서버 규칙(033)과 같게: 공지방·전체방의 방장은 관리자뿐, 남의 글을 지우는 것도 관리자만. 현장방·팀방은 방장도 지운다
  const everyRoom = !!room && ['notice', 'open'].includes(room.type)
  const isOwner = !!room && (everyRoom ? isManager : room.created_by === me.id || roomMembers.some((m) => m.user_id === me.id && m.role === 'owner'))
  const canPost = !!room && (room.type === 'open' || (room.type === 'notice' ? isManager : true))
  const canManage = isOwner
  const go = (v, rid) => { setView(v); if (rid) setRoomId(rid); setMenuOpen(false) }
  const memberCount = room && ['notice', 'open'].includes(room.type)
    ? Object.values(profiles).filter(deptOf).length
    : roomMembers.length
  const close = () => setDialog(null)
  // 메시지 전달하기: 서버가 저장한 글을 바로 화면에 넣는다 (실시간 연결이 잠깐 멈춰 있어도 보이게)
  const forwardBox = dialog?.type === 'forward' && (
    <ForwardDialog me={me} items={dialog.items} rooms={rooms} roomName={roomName} lastAt={lastAt} onClose={close}
      onSent={(rows, note) => { setMsgs((all) => rows.reduce((a, m) => (a[m.room_id] ? { ...a, [m.room_id]: withReal(a[m.room_id], m) } : a), all)); dialog.flash?.(note) }} />
  )

  // 팀 채팅방: 내가 들어가 있는 팀방에 아직 없는 같은 부서 사람을 자동으로 넣는다 (나중에 가입한 사람 포함)
  useEffect(() => {
    const rows = []
    for (const r of rooms) {
      const team = teamOf(r)
      const list = members[r.id] || []
      if (!team || !list.some((m) => m.user_id === me.id)) continue
      const d = DEPTS.find((x) => x.name === team)
      for (const p of Object.values(profiles)) if (d && p.color === d.color && !list.some((m) => m.user_id === p.id)) rows.push({ room_id: r.id, user_id: p.id })
    }
    if (rows.length) supabase.from('room_members').upsert(rows, { onConflict: 'room_id,user_id', ignoreDuplicates: true }).then(() => {})
  }, [rooms, members, profiles, me.id])
  // 공지: 공지방 글을 미리 불러와서, 아직 [읽음]을 안 누른 공지는 확인 창으로 띄운다
  useEffect(() => { for (const r of rooms) if (r.type === 'notice' && !msgs[r.id]) loadMsgs(r.id) }, [rooms]) // eslint-disable-line
  // 반복 공지가 오전 9시에 다시 뜨도록 1분마다 다시 계산
  const [minute, setMinute] = useState(0)
  useEffect(() => { const i = setInterval(() => setMinute((x) => x + 1), 60000); return () => clearInterval(i) }, [])
  // 지금 보는 방(나눠 보기 왼쪽 포함)의 최근 글을 기기에 저장
  useEffect(() => {
    const t = setTimeout(() => { for (const rid of [roomId, splitId]) if (rid && msgs[rid] && !msgs[rid].some((x) => x._c)) cachePut(rid, msgs[rid]) }, 800)
    return () => clearTimeout(t)
  }, [msgs, roomId, splitId])
  const pending = SOLO ? [] : !myProfile ? [] : pendingNotices(rooms, msgs, reactions, me.id, myProfile.created_at) // eslint-disable-line no-unused-vars
  void minute
  // key = "메시지id|회차" (한 번만인 공지는 회차가 빈 문자열)
  const ackNotice = async (key) => {
    const [sid, occ = ''] = String(key).split('|')
    const id = Number(sid) || sid
    desktop?.closeNotice?.(key)
    const emoji = ACK + occ
    rememberAck(`${id}|${occ}`) // 서버 저장이 늦거나 실패해도 이 기기에서는 다시 안 뜬다
    if ((reactions[id] || []).some((x) => x.user_id === me.id && x.emoji === emoji)) return
    setReactions((all) => ({ ...all, [id]: [...(all[id] || []), { message_id: id, user_id: me.id, emoji, _t: Date.now() }] }))
    const { error } = await supabase.from('message_reactions').upsert({ message_id: id, user_id: me.id, emoji }, { onConflict: 'message_id,user_id,emoji', ignoreDuplicates: true })
    fail(error)
  }
  const ackRef = useRef(ackNotice)
  ackRef.current = ackNotice
  useEffect(() => desktop?.onNoticeAck?.((key) => ackRef.current(key)), [])
  // 이 기기에서 읽음을 눌렀는데 서버에 기록이 없으면(저장 실패 등) 다시 저장해서 다른 기기에서도 안 뜨게 한다
  const resynced = useRef(new Set())
  useEffect(() => {
    if (SOLO) return
    const here = ackedHere()
    for (const r of rooms) {
      if (r.type !== 'notice' || !msgs[r.id]) continue
      for (const m of msgs[r.id]) for (const k of here) {
        if (!k.startsWith(m.id + '|') || resynced.current.has(k)) continue
        const emoji = ACK + k.slice(String(m.id).length + 1)
        if ((reactions[m.id] || []).some((x) => x.user_id === me.id && x.emoji === emoji)) continue
        resynced.current.add(k)
        supabase.from('message_reactions').upsert({ message_id: m.id, user_id: me.id, emoji }, { onConflict: 'message_id,user_id,emoji', ignoreDuplicates: true }).then(() => {})
      }
    }
  }, [rooms, msgs, reactions, me.id])
  const pendingKey = pending.map((m) => m._key).join(',')
  const shownNotices = useRef(new Set())
  const quiet = useNotifyOff() // 알림을 껐으면 공지를 따로 뜨는 창 대신 큐엠톡 안에서 보여 준다
  useEffect(() => {
    if (!desktop?.showNotice) return
    // 이미 읽음 처리된(다른 기기에서 눌렀거나 늦게 확인된) 공지 창은 닫는다
    const now = new Set(quiet ? [] : pending.map((m) => m._key))
    for (const k of shownNotices.current) if (!now.has(k)) { desktop.closeNotice?.(k); shownNotices.current.delete(k) }
    if (quiet) return
    for (const m of pending.slice(0, 3)) {
      shownNotices.current.add(m._key)
      const n = parseNotice(m)
      desktop.showNotice({ id: m._key, roomId: m.room_id, title: n.title, body: n.body, important: n.important, author: profiles[m.user_id]?.name || '', at: n.repeat ? `${noticeTime(m.created_at)} · ${repeatText(n.repeat)}` : noticeTime(m.created_at) })
    }
  }, [pendingKey, quiet]) // eslint-disable-line
  const [alarms, dismissAlarm] = useTaskAlarms(me, tasks, profiles)
  useEventReminders(events, me.id) // 일정 하루 전·3시간 전 알림 (관련자 모두)
  const [duties, loadDuties] = useDuties(me.id) // 커피·재활용 등 당번
  const biz = useBiz(me.id, fail) // 업체(공용)·큐엠 발주 현황
  useOrderAlarms(biz.orders, me.id) // 납품일 하루 전 9시·당일 8시 알림 (담당자)
  const [weeklyDue, setWeeklyDue] = useWeeklyPrompt(me.id) // 월요일 아침 주간 리포트
  useEffect(() => { if (weeklyDue && !dialog) { setWeeklyDue(false); setDialog({ type: 'weekly' }) } }, [weeklyDue, dialog]) // eslint-disable-line react-hooks/exhaustive-deps
  const tl = useTaskLogs(me, tasks, profiles, fail) // 업무 진행 기록(태그·메모 이력)
  reworkSeen.current = tl.reworkSeen
  usePhotoReceiver(me, notify) // '사진 받는 PC'로 켠 PC: 현장 사진을 Synology Drive 폴더로
  // '계측 점검 PC'로 켠 PC: [계측 데이터 보기] 요청을 맡아 점검하고 전체채팅방에 올린다
  useMeasWorker(me, (body) => allRoom && sendTo(allRoom.id, { body }), notify)
  useDutyAlarms(duties, me.id) // 당번인 날 9시·13시·17시 "치워 주세요" 알림
  // 구글 캘린더에서 가져온 일정 (읽기 전용)을 캘린더 화면에만 겹쳐 보인다
  const gcal = useGcal(me)
  const calEvents = useMemo(() => (gcal.events.length ? [...events, ...gcal.events] : events), [events, gcal.events])
  const calls = useCalls(me, profiles)
  const camOpen = useCamOpen()
  const openRoom = (rid) => { setView('chat'); setRoomId(rid); calls.dropNudge(rid) }

  // 방 정보 패널 (PC 오른쪽 / 휴대폰 전체 화면 공용)
  const panelProps = room && {
    me, room, title: roomName(room), profiles, members: roomMembers, msgs: msgs[roomId] || [], online,
    isOwner, canManage, canDelete: (isOwner || isManager) && room.type !== 'dm', memberCount,
    onClose: () => setPanel(false),
    onInvite: () => setDialog({ type: 'invite' }),
    onKick: (uid) => setDialog({ type: 'confirm', title: '내보내기', text: `${profiles[uid]?.name}님을 이 방에서 내보낼까요?`, ok: '내보내기', run: () => kick(uid) }),
    onEdit: () => setDialog({ type: 'edit' }),
    onLeave: () => setDialog({ type: 'confirm', title: '방 나가기', text: '이 방에서 나갈까요? 다시 들어오려면 초대를 받아야 해요.', ok: '나가기', run: leave }),
    onDeleteRoom: () => setDialog({ type: 'confirm', title: '방 삭제', text: '방과 모든 대화가 삭제돼요. 되돌릴 수 없어요.', ok: '삭제', run: deleteRoom }),
    onUnpin: () => pin(null),
    pinned: roomPrefs.pins.has(room.id), muted: roomPrefs.mutes.has(room.id),
    onTogglePin: () => toggleRoomPref('pin', room.id), onToggleMute: () => toggleRoomPref('mute', room.id),
    reactions
  }
  const dialogs = (
    <>
      {!camOpen && <FailAck tasks={tasks.filter((t) => t.assignee === me.id && (() => { const p = parseTask(t); return p.failMarked && !p.failAcked })())} profiles={profiles}
        points={failPoints(tasks, me.id)} onAck={(t) => saveTask(t, { y: new Date() })} />}
      {!camOpen && <TaskAsk tasks={tasks.filter((t) => t.assignee === me.id && parseTask(t).status === 'wait')} profiles={profiles}
        onAccept={(t) => taskAction('accept', t)} onReject={(t, why) => taskAction('reject', t, why)} />}
      {dialog?.type === 'event' && <EventDialog me={me} ev={dialog.ev} draft={dialog.draft} date={dialog.date} endDate={dialog.endDate} cats={cats} profiles={profiles}
        rooms={rooms.filter((r) => r.type !== 'notice' || isManager)} roomId={view === 'chat' ? roomId : null} roomName={roomName}
        onClose={close} onSave={(ev, share) => (dialog.ev ? updateEvent(dialog.ev.id, ev) : addEvent(ev, share))}
        onNewCat={() => setDialog({ type: 'cats', back: dialog })} biz={biz} />}
      {dialog?.type === 'vendors' && <VendorDialog me={me} isManager={isManager} biz={biz} onClose={() => setDialog(dialog.back || null)} />}
      {dialog?.type === 'order2' && <OrderForm me={me} profiles={profiles} biz={biz} order={dialog.order} onClose={close} />}
      {dialog?.type === 'tasklog' && <TaskLogDialog me={me} task={tasks.find((x) => x.id === dialog.task.id) || dialog.task} profiles={profiles} tl={tl} onClose={close} onFlow={taskFlow} />}
      {dialog?.type === 'weekly' && <WeeklyDialog me={me} isManager={isManager} isAdmin={isAdmin} tasks={tasks} profiles={profiles} onFail={failTask} onClose={close} />}
      {dialog?.type === 'cats' && <CategoryManager me={me} isManager={isManager} cats={cats} onSave={saveCat} onDelete={delCat} onClose={() => setDialog(dialog.back || null)} />}
      {dialog?.type === 'cat' && <CategoryDialog cat={dialog.cat} onClose={() => setDialog(dialog.back || null)}
        onSave={(c) => saveCat(dialog.cat?.id, c)}
        onDelete={dialog.cat ? () => { delCat(dialog.cat.id); setDialog(null) } : null} />}
      {forwardBox}
      {dialog?.type === 'order' && <OrderDialog me={me} profiles={profiles} onClose={close} onSave={addTask} />}
      {dialog?.type === 'task' && <TaskDialog me={me} profiles={profiles} assignee={dialog.assignee} task={dialog.task} onClose={close} onSave={dialog.task ? (f) => updateTask(dialog.task.id, f) : addTask} />}
      {dialog?.type === 'room' && <NewRoomDialog me={me} profiles={profiles} isManager={isManager} initialType={dialog.roomType} onClose={close} onSave={createRoom} />}
      {dialog?.type === 'dm' && <DmDialog me={me} profiles={profiles} onClose={close} onSave={openDm} />}
      {dialog?.type === 'invite' && <InviteDialog profiles={profiles} exclude={roomMembers.map((m) => m.user_id)} onClose={close} onSave={invite} />}
      {dialog?.type === 'edit' && room && <EditRoomDialog room={room} onClose={close} onSave={editRoom} />}
      {askPhone && !dialog && <PhoneAsk me={me} onClose={() => setPhoneAsked(true)} onSaved={loadProfiles} />}
      {dialog?.type === 'profile' && <ProfileDialog me={me} profile={myProfile} isAdmin={isAdmin} onClose={close} onSaved={loadProfiles} />}
      {dialog?.type === 'admin' && isAdmin && <AdminDialog me={me} requests={pwReqs} signups={signups} onClose={close} onChanged={() => { loadProfiles(); loadAdmins(); loadPwReqs(); loadSignups() }} />}
      {dialog?.type === 'commute' && <CommuteDialog me={me} isAdmin={isAdmin} isManager={isManager} profiles={profiles} commute={commute} onClose={close} />}
      {dialog?.type === 'call' && <CallDialog to={dialog.to} group={dialog.group} profiles={profiles} onClose={close} onCall={calls.call} />}
      {dialog?.type === 'apno' && <ReworkDialog ap task={dialog.task} who={profiles[dialog.task.created_by]?.name ?? '요청한 사람'} onClose={close} onSend={(note) => sendApReject(dialog.task, note)} />}
      {dialog?.type === 'rework' && <ReworkDialog task={dialog.task} who={profiles[dialog.task.assignee]?.name ?? '담당자'} onClose={close} onSend={(note) => sendRework(dialog.task, note)} />}
      {dialog?.type === 'confirm' && <ConfirmDialog title={dialog.title} text={dialog.text} ok={dialog.ok} onClose={close} onOk={dialog.run} />}
      {dialog?.type === 'gcal' && <GcalDialog me={me} gcal={gcal} onClose={close} />}
      {dialog?.type === 'duty' && <DutyDialog me={me} profiles={profiles} duties={duties} canEdit={isManager || isAdmin} onChanged={loadDuties} onClose={close} />}
    </>
  )

  if (mobile) {
    return (
      <>
        <Mobile
          me={me} commute={commute} profiles={profiles} rooms={rooms} members={members} msgs={msgs} events={events} tasks={tasks}
          roomId={roomId} setRoomId={setRoomId} view={view} setView={setView} setReading={setReading} unread={unread} roomName={roomName}
          calSel={calSel} setCalSel={setCalSel} dialog={dialog} setDialog={setDialog} error={error} setError={setError}
          isManager={isManager} isAdmin={isAdmin} pwReqs={pwReqs.length} signups={signups.length} canPost={canPost} canManage={canManage} memberCount={memberCount} roomMembers={roomMembers}
          panel={panel} setPanel={setPanel} panelProps={panelProps} online={online} onlineDev={onlineDev} cats={cats}
          calEvents={calEvents} feeds={gcal.feeds} duties={duties} biz={biz} tl={tl}
          reactions={reactions} hist={hist}
          noticeBoard={(r, back) => (
            <NoticeBoard key={r.id} me={me} room={r} title={roomName(r)} msgs={hist.list(r.id)} hist={hist} profiles={profiles}
              members={roomMembers} memberCount={memberCount} canPost={canPost} canManage={canManage} reactions={reactions}
              onMenu={back} onPanel={() => setPanel((x) => !x)} onSend={send}
              onDelete={(id) => setDialog({ type: 'confirm', title: '공지 삭제', text: '이 공지를 지울까요?', ok: '삭제', run: () => delMsg(id) })}
              onAck={ackNotice} onNudge={(to, m) => calls.nudge(to, r.id, roomName(r), parseNotice(m).title)} />
          )}
          actions={{ send, resend, dropFailed, editMsg, react, delMsg, pin, delEvent, taskAction, delTask, openDm, nudge: (to, m) => calls.nudge(to, room.id, roomName(room), m.body || m.file_name || '') }}
        />
        {dialogs}
        {!camOpen && <WhatsNew />}
        <div className="mob-alerts">
          <AlarmBar me={me} alarms={alarms} onDismiss={dismissAlarm} onDone={(t) => !t.done && taskAction('done', t)} />
          <AcceptBar tasks={tasks.filter((t) => t.assignee === me.id && parseTask(t).status === 'wait')} profiles={profiles} onAccept={(t) => taskAction('accept', t)} />
          <SignupBar list={dialog?.type === 'admin' ? [] : signups} onOpen={() => setDialog({ type: 'admin' })} />
          <PwReqBar requests={dialog?.type === 'admin' ? [] : pwReqs} profiles={profiles} onOpen={() => setDialog({ type: 'admin' })} />
          <NudgeBar nudges={calls.nudges} onOpen={openRoom} onClose={calls.dropNudge} />
          <CallStatus out={calls.outgoing} profiles={profiles} onClose={calls.clearOutgoing} />
        </div>
        <CallOverlay calls={calls.incoming} profiles={profiles} onAnswer={calls.answer} />
        {!camOpen && <NoticePopup notices={pending} profiles={profiles} onAck={ackNotice} onOpen={openRoom} />}
      </>
    )
  }

  // 따로 띄운 채팅방 창: 그 방 대화만 보여준다
  if (SOLO) {
    return (
      <div className="shell solo">
        <div className={`topbar ${desktop?.frameless ? 'frameless' : ''}`}>
          <span className="tb-brand">{room ? roomName(room) : '큐엠톡'}</span>
          <span className="sp" />
          <WindowButton storeKey="qm-window-pop" />
        </div>
        {error && <div className="err" role="alert">{error}<button onClick={() => setError('')} aria-label="닫기">×</button></div>}
        <main>
          {room ? (room.type === 'notice' ? (
            <NoticeBoard key={room.id} me={me} room={room} title={roomName(room)} msgs={hist.list(roomId)} hist={hist} profiles={profiles}
              members={roomMembers} memberCount={memberCount} canPost={canPost} canManage={canManage} reactions={reactions}
              onMenu={() => {}} onPanel={() => {}} onSend={send}
              onDelete={(id) => setDialog({ type: 'confirm', title: '공지 삭제', text: '이 공지를 지울까요?', ok: '삭제', run: () => delMsg(id) })}
              onAck={ackNotice} onNudge={(to, m) => calls.nudge(to, room.id, roomName(room), parseNotice(m).title)} />
          ) : (
            <Chat
              key={room.id}
              me={me} room={room} title={roomName(room)} msgs={hist.list(roomId)} hist={hist} profiles={profiles} events={events}
              members={roomMembers} memberCount={memberCount} canPost={canPost} canManage={canManage}
              onMenu={() => {}} onPanel={() => {}}
              onSend={send} onEdit={editMsg} onResend={resend} onDrop={dropFailed} onDelete={delMsg} onPin={pin} onReact={react} reactions={reactions} isManager={isManager}
              onForward={(items, flash) => setDialog({ type: 'forward', items, flash })}
              onEvent={(draft) => setDialog({ type: 'event', draft })}
              onOpenEvent={() => {}}
              onNudge={(to, m) => calls.nudge(to, room.id, roomName(room), m.body || m.file_name || '')}
            />
          )) : <div className="center muted">불러오는 중…</div>}
        </main>
        {dialog?.type === 'event' && <EventDialog me={me} ev={dialog.ev} draft={dialog.draft} date={dialog.date} endDate={dialog.endDate} cats={cats} profiles={profiles}
          rooms={rooms.filter((r) => r.type !== 'notice' || isManager)} roomId={roomId} roomName={roomName}
          onClose={close} onSave={(ev, share) => (dialog.ev ? updateEvent(dialog.ev.id, ev) : addEvent(ev, share))}
          onNewCat={() => setDialog({ type: 'cats', back: dialog })} biz={biz} />}
      {dialog?.type === 'vendors' && <VendorDialog me={me} isManager={isManager} biz={biz} onClose={() => setDialog(dialog.back || null)} />}
      {dialog?.type === 'order2' && <OrderForm me={me} profiles={profiles} biz={biz} order={dialog.order} onClose={close} />}
      {dialog?.type === 'tasklog' && <TaskLogDialog me={me} task={tasks.find((x) => x.id === dialog.task.id) || dialog.task} profiles={profiles} tl={tl} onClose={close} onFlow={taskFlow} />}
        {forwardBox}
        {dialog?.type === 'rework' && <ReworkDialog task={dialog.task} who={profiles[dialog.task.assignee]?.name ?? '담당자'} onClose={close} onSend={(note) => sendRework(dialog.task, note)} />}
        {dialog?.type === 'confirm' && <ConfirmDialog title={dialog.title} text={dialog.text} ok={dialog.ok} onClose={close} onOk={dialog.run} />}
      </div>
    )
  }

  return (
    <div className="shell">
    <TopBar me={me} rooms={rooms} version={version} msgs={msgs} reactions={reactions} profiles={profiles} loadMsgs={loadMsgs} onReact={react} isManager={isManager} onProfile={() => setDialog({ type: 'profile' })} />
    <WhatsNew />
    <TipTicker which="pc" tips={PC_TIPS} notices={recentNotices(rooms, msgs, openRoom)} onTips={() => setDialog({ type: 'tips' })} />
    {dialog?.type === 'tips' && <TipHistoryDialog onClose={() => setDialog(null)} />}
    <AlarmBar me={me} alarms={alarms} onDismiss={dismissAlarm} onDone={(t) => !t.done && taskAction('done', t)} />
    <SignupBar list={dialog?.type === 'admin' ? [] : signups} onOpen={() => setDialog({ type: 'admin' })} />
    <PwReqBar requests={dialog?.type === 'admin' ? [] : pwReqs} profiles={profiles} onOpen={() => setDialog({ type: 'admin' })} />
    <NudgeBar nudges={calls.nudges} onOpen={openRoom} onClose={calls.dropNudge} />
    <AcceptBar tasks={tasks.filter((t) => t.assignee === me.id && parseTask(t).status === 'wait')} profiles={profiles} onAccept={(t) => taskAction('accept', t)} />
    <CallStatus out={calls.outgoing} profiles={profiles} onClose={calls.clearOutgoing} />
    <CallOverlay calls={calls.incoming} profiles={profiles} onAnswer={calls.answer} />
    {(!desktop?.showNotice || quiet) && <NoticePopup notices={pending} profiles={profiles} onAck={ackNotice} onOpen={openRoom} />}
    <div className={`app ${menuOpen ? 'open' : ''}`}>
      <Sidebar
        me={me} profiles={profiles} rooms={rooms} members={members} tasks={tasks} events={events}
        view={view} roomId={roomId} unread={unread} go={go} roomName={roomName} isManager={isManager} isAdmin={isAdmin}
        pwReqs={pwReqs.length} signups={signups.length} onAdmin={() => setDialog({ type: 'admin' })} commute={commute} onCommute={() => setDialog({ type: 'commute' })}
        onNewRoom={(type) => setDialog({ type: 'room', roomType: type })}
        onNewDm={() => setDialog({ type: 'dm' })}
        onAddTask={() => setDialog({ type: 'task' })}
        onTask={taskAction} onDelTask={delTask} onEditTask={(t) => setDialog({ type: 'task', task: t })} lastFrom={lastFrom} onOrder={() => setDialog({ type: biz.ready ? 'order2' : 'order' })} bizReady={biz.ready} myOrders={biz.orders.filter((o) => !o.done_at && o.assignee === me.id).length}
        online={online} onlineDev={onlineDev} onDmWith={openDm} onProfile={() => setDialog({ type: 'profile' })}
        onAssign={(uid) => setDialog({ type: 'task', assignee: uid })}
        onCall={(uid, group) => setDialog({ type: 'call', to: uid, group })}
        onPopout={desktop?.popout}
        duties={duties} onDuty={() => setDialog({ type: 'duty' })}
        tl={tl} onLog={(t) => setDialog({ type: 'tasklog', task: t })}
        cats={cats} onLeave={() => setDialog({ type: 'event', date: today(), draft: { kind: '월차' } })}
      />
      <div className="scrim" onClick={() => setMenuOpen(false)} />
      <main>
        <UpdateBar />
        {error && <div className="err" role="alert">{error}<button onClick={() => setError('')} aria-label="닫기">×</button></div>}
        {view === 'chat' && room && (room.type === 'notice' ? (
            <NoticeBoard key={room.id} me={me} room={room} title={roomName(room)} msgs={hist.list(roomId)} hist={hist} profiles={profiles}
              members={roomMembers} memberCount={memberCount} canPost={canPost} canManage={canManage} reactions={reactions}
              onMenu={() => setMenuOpen(true)} onPanel={() => setPanel((x) => !x)} onSend={send}
              onDelete={(id) => setDialog({ type: 'confirm', title: '공지 삭제', text: '이 공지를 지울까요?', ok: '삭제', run: () => delMsg(id) })}
              onAck={ackNotice} onNudge={(to, m) => calls.nudge(to, room.id, roomName(room), parseNotice(m).title)} />
          ) : (
          <SplitView splitId={splitId} left={splitId && (
            <Chat
              key={'split-' + allRoom.id}
              me={me} room={allRoom} title={roomName(allRoom)} msgs={hist.list(allRoom.id)} hist={hist} profiles={profiles} events={events}
              members={members[allRoom.id] || []} memberCount={Object.values(profiles).filter(deptOf).length} canPost canManage={isManager}
              onMenu={() => setMenuOpen(true)} onPanel={() => setRoomId(allRoom.id)}
              onSend={(f) => sendTo(allRoom.id, f)} onEdit={editMsg} onResend={resend} onDrop={dropFailed} onDelete={delMsg} onPin={(id) => pinIn(allRoom.id, id)} onReact={react} reactions={reactions} isManager={isManager}
              onForward={(items, flash) => setDialog({ type: 'forward', items, flash })}
              onEvent={(draft) => setDialog({ type: 'event', draft })}
              onOpenEvent={(d) => { setCalSel(d); setView('cal') }}
              onNudge={(to, m) => calls.nudge(to, allRoom.id, roomName(allRoom), m.body || m.file_name || '')}
              onPopout={desktop?.popout ? () => desktop.popout(allRoom.id) : null}
              onSplit={toggleSplit} split
            />
          )}>
          <Chat
            key={room.id}
            me={me} room={room} title={roomName(room)} msgs={hist.list(roomId)} hist={hist} profiles={profiles} events={events}
            members={roomMembers} memberCount={memberCount} canPost={canPost} canManage={canManage}
            onMenu={() => setMenuOpen(true)} onPanel={() => setPanel((x) => !x)}
            onSend={send} onEdit={editMsg} onResend={resend} onDrop={dropFailed} onDelete={delMsg} onPin={pin} onReact={react} reactions={reactions} isManager={isManager}
            onForward={(items, flash) => setDialog({ type: 'forward', items, flash })}
              onEvent={(draft) => setDialog({ type: 'event', draft })}
            onOpenEvent={(d) => { setCalSel(d); setView('cal') }}
            onNudge={(to, m) => calls.nudge(to, room.id, roomName(room), m.body || m.file_name || '')}
            onPopout={desktop?.popout ? () => desktop.popout(room.id) : null}
            onSplit={allRoom && wide && room.id !== allRoom.id ? toggleSplit : null} split={!!splitId}
          />
          </SplitView>
        ))}
        {view === 'chat' && !room && (
          <div className="center muted">
            <div style={{ textAlign: 'center' }}>
              <p>왼쪽에서 채팅방을 고르거나 새로 만들어 보세요.</p>
              <button className="btn" onClick={() => setDialog({ type: 'room', roomType: 'project' })}>프로젝트·현장방 만들기</button>
            </div>
          </div>
        )}
        {view === 'tasks' && (
          <>
            <header>
              <button className="menu" aria-label="메뉴 열기" onClick={() => setMenuOpen(true)}>
                <svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" /></svg>
              </button>
              <div><h1>내 업무 관리</h1><p>진행 중인 업무와 달별 완료 기록</p></div>
              <MeasButton me={me} />
              <GearTestButton />
              <button className="btn sp" style={{ marginLeft: 0 }} onClick={() => setDialog({ type: 'task' })}>업무 추가</button>
            </header>
            <div className="pagebody"><TaskBook onWeekly={() => setDialog({ type: 'weekly' })} isAdmin={isAdmin} me={me} tasks={tasks} profiles={profiles} onTask={taskAction} onEdit={(t) => setDialog({ type: 'task', task: t })} onDel={delTask} tl={tl} onLog={(t) => setDialog({ type: 'tasklog', task: t })} /></div>
          </>
        )}
        {view === 'orders' && (
          <>
            <header>
              <button className="menu" aria-label="메뉴 열기" onClick={() => setMenuOpen(true)}>
                <svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" /></svg>
              </button>
              <div><h1>큐엠 발주 현황</h1><p>진행 중 {biz.orders.filter((o) => !o.done_at).length}건 · 업체 {biz.vendors.length}곳</p></div>
            </header>
            <div className="pagebody"><OrderBook me={me} profiles={profiles} biz={biz} isManager={isManager}
              onNew={() => setDialog({ type: 'order2' })} onEdit={(o) => setDialog({ type: 'order2', order: o })} onVendors={() => setDialog({ type: 'vendors' })} /></div>
          </>
        )}
        {view === 'cal' && (
          <>
            <header>
              <button className="menu" aria-label="메뉴 열기" onClick={() => setMenuOpen(true)}>
                <svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" /></svg>
              </button>
              <div><h1>캘린더</h1><p>다가오는 일정 {calEvents.filter((e) => e.date >= today()).length}건</p></div>
              <button className="btn sp" onClick={() => setDialog({ type: 'event', date: calSel })}>일정 등록</button>
            </header>
            <Calendar events={calEvents} cats={cats} feeds={gcal.feeds} onGcal={() => setDialog({ type: 'gcal' })} profiles={profiles} me={me} isManager={isManager} sel={calSel} setSel={setCalSel}
              onAdd={(d, end) => setDialog({ type: 'event', date: d, endDate: end })}
              onEdit={(e) => setDialog(e.created_by === me.id ? { type: 'event', ev: e } : null)}
              onDel={(id) => setDialog({ type: 'confirm', title: '일정 삭제', text: '이 일정을 지울까요?', ok: '삭제', run: () => delEvent(id) })}
              onNewCat={() => setDialog({ type: 'cats' })} onEditCat={(c) => setDialog({ type: 'cat', cat: c })}
              onDelCat={(c) => setDialog({ type: 'confirm', title: '분류 지우기', text: `"${c.name}" 분류를 지울까요? 이 분류의 일정은 남아 있고 색만 기본으로 돌아가요.`, ok: '지우기', run: () => delCat(c.id) })} />
          </>
        )}
      </main>
      {view === 'chat' && room && (
        <MiniCal me={me} events={calEvents} cats={cats} sel={calSel} setSel={setCalSel}
          onAdd={(d) => setDialog({ type: 'event', date: d })} onEdit={(e) => setDialog({ type: 'event', ev: e })} onOpen={(d) => { setCalSel(d); setView('cal') }} onOpenBig={() => setView('cal')} />
      )}
      {panel && view === 'chat' && room && <RoomPanel {...panelProps} />}
      {dialogs}
    </div>
    </div>
  )
}
