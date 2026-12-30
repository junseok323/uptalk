// 휴대폰 화면 (안드로이드 앱, 폰 브라우저). 데이터와 쓰기 함수는 App.jsx 의 Workspace 에서 받는다.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { closeViewer, canView, openViewer } from '../viewer.js'
import { supabase } from '../supabase.js'
import { SendState, MsgTr } from '../Chat.jsx'
import Avatar from '../Avatar.jsx'
import RoomPanel from '../RoomPanel.jsx'
import { CalIcon, ChatIcon, SendIcon, SearchIcon, UsersIcon, PinIcon, MegaIcon, UserIcon, SunIcon, MoonIcon, ClipIcon, SmileIcon, ReplyIcon } from '../Icons.jsx'
import { uploadMany, sizeText } from '../files.js'
import { useTalkScroll, useFind, useRefs } from '../history.js'
import { galleries } from '../gallery.js'
import Gallery from '../Gallery.jsx'
import { Thumb, FullPhoto } from '../Photo.jsx'
import { LinkCard, VideoMsg, firstUrl } from '../LinkPreview.jsx'
import { swipeHandlers } from '../Media.jsx'
import { TodayBoard } from '../Today.jsx'
import { useAbsent } from '../attendance.js'
import { teamOf } from '../Dialogs.jsx'
import { DevTag } from '../Sidebar.jsx'
import { parseTask, urgency, dueLabel } from '../taskmeta.js'
import { useTheme } from '../theme.js'
import { useLang, setMyLang } from '../translate.js'
import { WD, addDays, ds, fmt, hm, pd, today } from '../util.js'
import { deptOf, DEPTS, isPerson } from '../config.js'
import { AdminTag } from '../AdminDialog.jsx'
import { HOLIDAYS, holidayOf, dayKind } from '../holidays.js'
import { IcAlbum, IcCamera, IcFile, IcPlace, IcMic, IcCal, IcPoll, IcClock } from './icons.jsx'
import { MEAS_URL } from '../TopBar.jsx'
import { APK_URL, WEB_URL, IOS_URL, isNative, isIOSApp, isIOS, isStandalone, isWebApp, webNotifyState, askWebNotify, setNotifyOff, checkWebUpdate, CapApp, appVersion, askNotifyPermission, isAndroid, latestVersion, newer, onNotifyTap, openUrl, widget, onAppLink, canAutoUpdate, autoUpdate, applyUi, uiReady, installApk, onShare, nativeLevel, readClip, unregisterPush, shareOut, setAppBackground } from '../platform.js'
import { SystemBars, SystemBarsStyle } from '@capacitor/core'
import mark from '../qm-mark.png'
import { useNotifyOff, usePushLeft } from '../useNotifyOff.js'
import { REQUEST_ROOM } from '../TopBar.jsx'
import { shrinkImage, getLocation, locBody, parseLoc, startRecording } from './media.js'
import { ShareSheet } from './share.jsx'
import { vendorOf } from '../biz.js'
import { OrderBook } from '../Biz.jsx'
import InstallShare from '../InstallShare.jsx'
import TaskBook, { approvalsOf, openOf } from '../TaskBook.jsx'
import SitePhotos from './sitephotos.jsx'
import { MeasButton, GearTestButton } from '../Meas.jsx'
import TipTicker, { MOBILE_TIPS, showTips, recentNotices } from '../Tips.jsx'
import { HIDE } from '../Chat.jsx'
import { QuickBar, NavSheet, NAV_APPS, navAppName, TripLog, guideTo, locate, openNav } from './nav.jsx'
import { findAddrs } from '../address.js'
import { canForward } from '../Forward.jsx'
import { PersonSheet, PhoneSheet, personPress, phoneOf, openPerson, GuardSheet } from './person.jsx'
import { parsePoll, PollCard, PollSheet, ReadersSheet, SchedSheet, addSched, delSched, useSchedList, useScheduler, schedLabel, useRoomPrefs } from './extras.jsx'
import { parseWhen } from './parsewhen.js'
import { dutyOn } from '../duty.js'
import { CommuteCard } from '../Commute.jsx'
import './mobile.css'

const mq = typeof window !== 'undefined' ? window.matchMedia('(max-width: 640px)') : null
// 폴드를 펼친 화면·태블릿: 채팅 목록과 대화방을 나란히
const wq = typeof window !== 'undefined' ? window.matchMedia('(min-width: 700px)') : null
function useWide() {
  return useSyncExternalStore(
    (cb) => { wq?.addEventListener('change', cb); return () => wq?.removeEventListener('change', cb) },
    () => Boolean(wq?.matches)
  )
}
export function useMobile() {
  const narrow = useSyncExternalStore(
    (cb) => { mq?.addEventListener('change', cb); return () => mq?.removeEventListener('change', cb) },
    () => Boolean(mq?.matches)
  )
  return isNative || narrow
}

const TaskIcon = () => <svg fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 20 20" width="22" height="22"><rect x="3" y="3" width="14" height="14" /><path d="M6.5 10l2.5 2.5 4.5-5" /></svg>
const MoreIcon = () => <svg fill="currentColor" viewBox="0 0 20 20" width="22" height="22"><circle cx="4.5" cy="10" r="1.8" /><circle cx="10" cy="10" r="1.8" /><circle cx="15.5" cy="10" r="1.8" /></svg>
const BackIcon = () => <svg fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 20 20" width="22" height="22"><path d="M12.5 4L6.5 10l6 6" /></svg>
const TYPE_LABEL = { notice: '공지방', open: '전체 대화방', project: '프로젝트·현장', dm: '1:1 대화' }
const ShareIcon = () => <svg fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 20 20" width="16" height="16" style={{ verticalAlign: '-3px' }}><path d="M10 2.5v10M6.5 6L10 2.5 13.5 6M5 9H4v8.5h12V9h-1" /></svg>
const PlusIcon = () => <svg fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 20 20" width="22" height="22"><path d="M10 4v12M4 10h12" /></svg>

const when = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return ds(d) === today() ? hm(iso) : `${d.getMonth() + 1}/${d.getDate()}`
}

export default function Mobile(p) {
  const { me, rooms, msgs, hist, roomId, setRoomId, setView, unread, dialog, setDialog, error, setError, panel, setPanel, panelProps } = p
  const [tab, setTab] = useState('chat') // chat | cal | tasks | more
  const [photoReq, setPhotoReq] = useState(null) // 바탕화면 바로가기로 연 사진 종류 {kind}
  const [inRoom, setInRoom] = useState(false)
  const [only, setOnly] = useState(false) // 채팅 목록: 안 읽은 방만
  const [update, setUpdate] = useState(null) // { cur, next, asked }
  const [a2hsHidden, setA2hsHidden] = useState(() => !!localStorage.getItem('qm-a2hs-hide'))
  const [last, setLast] = useState({}) // roomId -> 마지막 메시지
  const [theme, toggleTheme] = useTheme()
  useScheduler(me)

  // 채팅방 안에 있을 때만 '보고 있음' (읽음 처리, 알림 끄기)
  useEffect(() => { setView(tab === 'chat' && inRoom ? 'chat' : tab) }, [tab, inRoom, setView])
  // 방을 열어 둔 때만 그 방을 읽음 처리한다 (목록만 보고 있을 때 마지막 방이 몰래 읽히지 않게)
  useEffect(() => { p.setReading?.(tab === 'chat' && inRoom) }, [tab, inRoom, p.setReading])
  // 방에서 나가거나 방이 삭제되면 목록으로
  useEffect(() => { if (inRoom && !rooms.some((r) => r.id === roomId)) { setInRoom(false); setPanel(false) } }, [inRoom, rooms, roomId, setPanel])

  // 대화상자는 .mob 밖에 그려지므로 body 에 표시
  useEffect(() => { document.body.classList.add('is-mob'); return () => document.body.classList.remove('is-mob') }, [])
  useEffect(() => { if (isNative) askNotifyPermission() }, [])
  useEffect(() => {
    if (isNative) SystemBars.setStyle({ style: theme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {})
    const el = document.querySelector('.mob')
    if (el) setAppBackground(getComputedStyle(el).backgroundColor)
  }, [theme])

  // 채팅방 목록의 마지막 메시지 미리보기 (앱으로 돌아올 때도 다시 받는다: 자는 동안 놓친 메시지)
  useEffect(() => {
    const get = () => supabase.from('messages').select('id,room_id,body,event_id,user_id,created_at,file_name,file_type')
      .order('created_at', { ascending: false }).limit(400)
      .then(({ data }) => {
        if (!data) return
        const o = {}
        for (const m of data) o[m.room_id] ||= m
        setLast((l) => {
          const n = { ...l }
          for (const [rid, m] of Object.entries(o)) if (!n[rid] || n[rid].created_at < m.created_at) n[rid] = m
          return n
        })
      })
    get()
    const vis = () => { if (document.visibilityState === 'visible') get() }
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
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

  // 자동 업데이트: 켤 때, 앱으로 돌아올 때, 30분마다 확인
  // 화면만 바뀐 업데이트는 몰래 받아 두었다가 앱을 내려놓을 때 바꿔 끼운다(재설치 없음).
  // 앱 본체가 바뀐 업데이트만 APK 를 받아 설치 창을 띄운다.
  useEffect(() => {
    if (isWebApp) {
      // 웹앱(아이폰): 앱으로 돌아올 때 새 화면이 올라왔으면 새로고침
      const onVis = () => { if (document.visibilityState === 'visible') checkWebUpdate().then((n) => n && location.reload()) }
      document.addEventListener('visibilitychange', onVis)
      const i = setInterval(onVis, 30 * 60e3)
      return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(i) }
    }
    if (canAutoUpdate) {
      uiReady() // 이 화면이 제대로 떴다
      const check = () => autoUpdate({
        onApk: async () => {
          setUpdate({ apk: true, asked: false })
          const r = await installApk().catch(() => null)
          if (r?.needPermission) setUpdate({ apk: true, perm: true, asked: false })
        }
      }).catch(() => {})
      check()
      const i = setInterval(check, 30 * 60e3)
      const h = CapApp.addListener('appStateChange', (s) => { if (s.isActive) check(); else applyUi() })
      return () => { clearInterval(i); h.then((x) => x.remove()) }
    }
    // 아이폰 앱은 앱스토어(TestFlight)가 업데이트한다
    if (isIOSApp) return
    // 자동 업데이트가 없는 예전 APK: 새 버전 안내만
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
    setPanel(false)
    if (x.roomId) { setRoomId(x.roomId); setTab('chat'); setInRoom(true) } else if (x.view) { setTab(x.view); setInRoom(false) }
  }), [setRoomId, setPanel])

  // 찾은 글로 건너뛸 때: 그 방을 연다
  useEffect(() => { if (hist.target) { setPanel(false); setRoomId(hist.target.rid); setTab('chat'); setInRoom(true) } }, [hist.target?.n]) // eslint-disable-line react-hooks/exhaustive-deps

  // 홈 화면 위젯: 앞으로 2주 일정과 내 업무를 넘겨 준다
  const widgetData = isAndroid && JSON.stringify({
    me: p.profiles[me.id]?.name || '',
    events: (p.calEvents || p.events).filter((e) => (e.end_date || e.date) >= today()).map((e) => ({
      d: e.date, e: e.end_date || e.date, t: e.time ? e.time.slice(0, 5) : '', title: e.title, m: (e.attendees || []).includes(me.id) ? 1 : 0,
      c: p.cats?.find((c) => c.id === e.category_id)?.color || e.color || '#FFC000'
    })).concat(Object.entries(HOLIDAYS).filter(([d]) => d >= today()).slice(0, 12).map(([d, name]) => ({ d, e: d, t: '', title: name, c: '#e5534b', h: 1 }))),
    tasks: p.tasks.filter((t) => t.assignee === me.id && !t.done).slice(0, 20).map((t) => ({
      title: parseTask(t).title, due: dueLabel(t).replace(/ 남음$/, ''), u: ['over', 'fire', 'hot'].includes(urgency(t))
    }))
  })
  // 위젯 날씨용 위치: 위젯을 놓은 사람만, 켤 때 한 번 (대략적인 위치면 충분)
  const [here, setHere] = useState(null)
  useEffect(() => {
    if (!isAndroid) return
    widget.status().then((s) => s?.placed && navigator.geolocation?.getCurrentPosition(
      (x) => setHere({ lat: x.coords.latitude, lng: x.coords.longitude }), () => {}, { enableHighAccuracy: false, timeout: 20000, maximumAge: 30 * 60e3 }))
  }, [])
  useEffect(() => { if (widgetData) widget.update(JSON.parse(widgetData), here) }, [widgetData, here])
  // 위젯을 누르면 그 날짜의 캘린더나 업무 화면으로
  useEffect(() => onAppLink((url) => {
    const m = url.match(/^qmtalk:\/\/(cal|add|tasks|room|photo)\/?([\w-]*)/)
    if (!m) return
    setPanel(false); setInRoom(false)
    if (m[1] === 'photo') { closeViewer(true); setDialog(null); setPhotoReq({ kind: m[2] }); return setTab('tasks') }
    if (m[1] === 'tasks') return setTab('tasks')
    if (m[1] === 'room') { if (m[2]) { setRoomId(isNaN(m[2]) ? m[2] : Number(m[2])); setTab('chat'); setInRoom(true) } else setTab('chat'); return }
    setTab('cal')
    if (m[2]) p.setCalSel(m[2])
    if (m[1] === 'add') setDialog({ type: 'event', date: m[2] || today() })
  }), []) // eslint-disable-line
  // 처음 한 번: 홈 화면에 위젯을 놓을지 묻는다
  useEffect(() => {
    if (!isAndroid || localStorage.getItem('qm-widget-asked')) return
    const t = setTimeout(async () => {
      const s = await widget.status()
      localStorage.setItem('qm-widget-asked', '1')
      if (s && !s.placed && s.canPin) widget.pin()
    }, 4000)
    return () => clearTimeout(t)
  }, [])

  // 다른 앱에서 공유받은 사진·파일·글: 보낼 방 고르기
  const [shared, setShared] = useState(null)
  useEffect(() => onShare((s) => setShared({ ...s, key: Date.now() })), [])
  const sharedTo = (rid, stay) => {
    // 큐엠톡 열기: 보낸 방이 바로 보이게, 그 위를 덮고 있던 파일 보기·사진·창을 닫는다
    if (!stay) {
      closeViewer(true); setDialog(null)
      document.querySelectorAll('.mob .sheet-bg, .mob .mviewer, .mob .mpaste').forEach((x) => { if (!x.closest('.shdlg')) x.click() })
    }
    setShared(null); setTab('chat'); openRoom(rid)
  }

  // 안드로이드 뒤로 가기 버튼
  const back = useRef(null)
  back.current = () => {
    if (shared) return setShared(null) // 공유 창이 맨 위
    if (closeViewer()) return // 그다음은 파일 보기 창
    // 아래에서 올라온 창·사진 보기 등이 떠 있으면 그것만 닫는다 (맨 위 것부터)
    const over = [...document.querySelectorAll('.mob .sheet-bg, .mob .mviewer, .mob .mpaste')]
    if (over.length) return over[over.length - 1].click()
    if (dialog) return setDialog(null)
    if (panel) return setPanel(false)
    if (inRoom) return setInRoom(false)
    if (tab !== 'chat') return setTab('chat')
    CapApp.minimizeApp()
  }
  useEffect(() => {
    if (!isAndroid) return
    const h = CapApp.addListener('backButton', () => back.current())
    return () => { h.then((x) => x.remove()) }
  }, [])

  const openRoom = (id) => { setRoomId(id); setPanel(false); setInRoom(true) }
  const totalUnread = rooms.reduce((a, r) => a + (unread[r.id] || 0), 0)
  // 업무 탭 초록 숫자: 진행 중인 업무만 (업무 화면의 '내 업무' + '지시한 업무' + '결재' 숫자와 같다). 실패한 업무는 세지 않는다
  const myOpen = (() => {
    const { mine, given } = openOf(p.tasks, me), ap = approvalsOf(p.tasks, me)
    return mine.filter((t) => { const x = parseTask(t); return !x.failed && !x.failMarked }).length + given.length + ap.got.length + ap.sent.length
  })()
  const room = rooms.find((r) => r.id === roomId)

  const wide = useWide()
  const roomScreen = room && (room.type === 'notice' && p.noticeBoard
    ? <div className="mnotice">{p.noticeBoard(room, () => setInRoom(false))}</div>
    : <Room {...p} room={room} wide={wide} onBack={() => setInRoom(false)}
      onOpenEvent={(d) => { p.setCalSel(d); setInRoom(false); setTab('cal') }} />)
  let screen
  if (tab === 'chat' && wide) {
    // 펼친 폴드: 왼쪽 목록, 오른쪽 대화방
    screen = (
      <div className="msplit">
        <div className="mleft"><RoomList {...p} onOrders={() => setTab('orders')} last={last} onOpen={openRoom} only={only} setOnly={setOnly} onDm={async (id) => { await p.actions.openDm(id); setTab('chat'); setInRoom(true) }} active={inRoom ? roomId : null} /></div>
        <div className="mright">{inRoom && roomScreen ? <div className="mroom" key={room.id}>{roomScreen}</div> : <div className="mcalside"><Cal {...p} events={p.calEvents || p.events} /></div>}</div>
      </div>
    )
  } else if (tab === 'chat' && inRoom && roomScreen) {
    screen = roomScreen
  } else if (tab === 'chat') {
    screen = <RoomList {...p} onOrders={() => setTab('orders')} quick last={last} onOpen={openRoom} only={only} setOnly={setOnly} onDm={async (id) => { await p.actions.openDm(id); setTab('chat'); setInRoom(true) }} />
  } else if (tab === 'cal') {
    screen = <Cal {...p} events={p.calEvents || p.events} />
  } else if (tab === 'tasks') {
    screen = <Tasks {...p} photoReq={photoReq} onPhotoReq={() => setPhotoReq(null)} onOrders={() => setTab('orders')} />
  } else if (tab === 'orders') {
    screen = (
      <>
        <Top title="큐엠 발주 현황" onBack={() => setTab('chat')} />
        <div className="scroll"><OrderBook me={me} profiles={p.profiles} biz={p.biz} isManager={p.isManager}
          onNew={() => setDialog({ type: 'order2' })} onEdit={(o) => setDialog({ type: 'order2', order: o })} onVendors={() => setDialog({ type: 'vendors' })} /></div>
      </>
    )
  } else {
    screen = <More {...p} setTab={setTab} update={update} theme={theme} toggleTheme={toggleTheme} onDm={async (id) => { await p.actions.openDm(id); setTab('chat'); setInRoom(true) }} />
  }

  return (
    <div className={`mob ${wide ? 'wide' : ''}`}>
      {isIOS && isWebApp && !isStandalone && !a2hsHidden && (
        <div className="upd a2hs" role="status">
          <span>아래 <b>공유</b> 버튼 <ShareIcon /> → <b>홈 화면에 추가</b>를 누르면 앱처럼 쓸 수 있어요</span>
          <button className="x" aria-label="닫기" onClick={() => { localStorage.setItem('qm-a2hs-hide', '1'); setA2hsHidden(true) }}>×</button>
        </div>
      )}
      {update && !update.asked && (
        <div className="upd" role="status">
          <span>{update.apk ? (update.perm ? '설정에서 "이 출처 허용"을 켜고 돌아와 업데이트를 눌러 주세요' : '앱 새 버전을 받는 중이에요. 설치 창이 뜨면 설치를 눌러 주세요') : <>새 버전 <b>{update.next}</b>이 나왔어요</>}</span>
          <button className="btn small" onClick={() => (update.apk ? installApk() : openUrl(APK_URL))}>업데이트</button>
          <button className="x" aria-label="나중에" onClick={() => setUpdate({ ...update, asked: true })}>×</button>
        </div>
      )}
      {error && <div className="err" role="alert">{error}<button onClick={() => setError('')} aria-label="닫기">×</button></div>}
      {screen}
      {shared && <ShareSheet key={shared.key} share={shared} me={me} rooms={rooms} roomName={p.roomName} isManager={p.isManager} members={p.members} profiles={p.profiles}
        onClose={() => setShared(null)} onDone={sharedTo} />}
      {!(tab === 'chat' && inRoom && !wide) && (() => {
        // 안 읽은 대화: 보낸 사람 얼굴에 안 읽은 수. 누르면 그 방으로 (PC 와 같은 모양)
        const un = rooms.filter((r) => unread[r.id] > 0).sort((a, b) => (last[b.id]?.created_at || '').localeCompare(last[a.id]?.created_at || '')).slice(0, 10)
        if (!un.length) return null
        return (
          <div className="mdock" aria-label="안 읽은 대화">
            {un.map((r) => {
              const m = last[r.id]
              const uid = m && m.user_id !== me.id ? m.user_id : (p.members[r.id] || []).find((x) => x.user_id !== me.id)?.user_id
              const who = r.type === 'dm' || r.type === 'notice' ? p.profiles[uid] : p.profiles[m?.user_id] || null
              return (
                <button key={r.id} type="button" title={p.roomName(r)} onClick={() => { setTab('chat'); openRoom(r.id) }}>
                  {who ? <Avatar p={who} /> : <span className="rav">{p.roomName(r)[0]}</span>}
                  <span className="cnt">{unread[r.id] > 99 ? '99+' : unread[r.id]}</span>
                </button>
              )
            })}
          </div>
        )
      })()}
      {!(tab === 'chat' && inRoom && !wide) && (
        <nav className="tabs">
          <button className={tab === 'chat' ? 'on' : ''} onClick={() => {
            // 채팅 탭에서 한 번 더 누르면 안 읽은 방만 (카톡처럼)
            if (tab === 'chat' && (!inRoom || wide) && totalUnread > 0) setOnly((x) => !x)
            setTab('chat')
          }}><ChatIcon />채팅{totalUnread > 0 && <i className="msg" title="안 읽은 메시지">{totalUnread > 99 ? '99+' : totalUnread}</i>}</button>
          <button className={tab === 'cal' ? 'on' : ''} onClick={() => setTab('cal')}><CalIcon />캘린더</button>
          <button className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}><TaskIcon />업무{myOpen > 0 && <i className="task" title="확인할 업무">{myOpen > 99 ? '99+' : myOpen}</i>}</button>
          <button className={tab === 'more' ? 'on' : ''} onClick={() => setTab('more')}><MoreIcon />더보기</button>
        </nav>
      )}
      {panel && inRoom && panelProps && <div className="mpanel"><RoomPanel {...panelProps} /></div>}
      <NavSheet me={me} profiles={p.profiles} events={p.calEvents || p.events} />
      <PersonSheet me={me} profiles={p.profiles} onCall={(id) => setDialog({ type: 'call', to: id })} onlineSet={p.online} onDm={async (id) => { await p.actions.openDm(id); setTab('chat'); setInRoom(true) }} />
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

function RoomIcon({ r, me, members, profiles, online }) {
  if (r.type === 'dm') {
    const other = (members[r.id] || []).find((m) => m.user_id !== me.id)
    return <span className="rav dm"><Avatar p={profiles[other?.user_id]} online={online?.has(other?.user_id)} /></span>
  }
  if (r.type === 'notice') return <span className="rav notice"><MegaIcon /></span>
  return <span className={`rav ${teamOf(r) ? 'team' : r.type}`}>{r.name[0]}</span>
}

const GROUPS = [['notice', '공지'], ['team', '팀'], ['room', '채팅방'], ['dm', '1:1 대화']]

function RoomList({ me, msgs, rooms: allRooms, members, unread, profiles, last, roomName, onOpen, setDialog, isManager, online, active, only, setOnly, onDm, quick, biz, onOrders, commute }) {
  const { pin, mute, togglePin, toggleMute } = useRoomPrefs()
  const [opt, setOpt] = useState(null) // 길게 누른 방
  const press = useRef(null)
  // 구역 제목을 눌러 접고 편다 (접어도 안 읽은 방은 보인다). 기억해 둔다
  const [folds, setFolds] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('qm-mfolds') || '[]')) } catch { return new Set() } })
  const toggleFold = (k) => setFolds((x) => { const n = new Set(x); n.has(k) ? n.delete(k) : n.add(k); localStorage.setItem('qm-mfolds', JSON.stringify([...n])); return n })
  const nUnread = allRooms.filter((r) => unread[r.id] > 0).length
  const rooms = only ? allRooms.filter((r) => unread[r.id] > 0) : allRooms
  const recent = (r) => last[r.id]?.created_at || r.created_at
  // 전체 대화방(open)은 공지 바로 아래 (업데이트 요구사항 방은 채팅방에 그대로)
  const groupOf = (r) => (r.type === 'notice' || (r.type === 'open' && !teamOf(r) && r.name !== REQUEST_ROOM) ? 'notice' : r.type === 'dm' ? 'dm' : teamOf(r) ? 'team' : 'room')
  return (
    <>
      <Top title="채팅">
        <button className="ib" aria-label="모든 대화에서 찾기" onClick={() => setDialog({ type: 'search' })}><SearchIcon /></button>
        <button className="ib" aria-label="1:1 대화 시작" onClick={() => setDialog({ type: 'dm' })}><UserIcon /></button>
        <button className="ib" aria-label="채팅방 만들기" onClick={() => setDialog({ type: 'room', roomType: 'project' })}><PlusIcon /></button>
      </Top>
      <CommuteCard commute={commute} onOpen={() => setDialog({ type: 'commute' })} />
      {quick && <QuickBar me={me} />}
      <TipTicker which="mobile" tips={MOBILE_TIPS} notices={recentNotices(allRooms, msgs, onOpen)} />
      <div className="rfil">
        <button className={only ? '' : 'on'} onClick={() => setOnly(false)}>전체</button>
        <button className={only ? 'on' : ''} onClick={() => setOnly(true)}>안읽음{nUnread > 0 && <i>{nUnread}</i>}</button>
      </div>
      <div className="scroll">
        {!rooms.length && <p className="empty pad">{only ? '안 읽은 대화가 없어요.' : '채팅방이 없어요. 오른쪽 위 +로 만들어 보세요.'}</p>}
        {biz?.ready && onOrders && !only && (() => {
          const open = biz.orders.filter((o) => !o.done_at)
          const mineN = open.filter((o) => o.assignee === me.id).length
          return (
            <section>
              <h2 className="gh"><span>큐엠 발주 현황</span></h2>
              <button className="row-room" onClick={onOrders}>
                <span className="rav ord" aria-hidden>📦</span>
                <span className="rt"><b>큐엠 발주 현황</b><small>{open.length ? `진행 중 ${open.length}건${mineN ? ` · 내 담당 ${mineN}건` : ''}` : '업체 - 현장 - 발주내용을 정리해요'}</small></span>
                <span className="rm">{mineN > 0 && <i>{mineN}</i>}</span>
              </button>
            </section>
          )
        })()}
        {GROUPS.map(([g, label]) => {
          const all = rooms.filter((r) => groupOf(r) === g)
          const folded = folds.has(g)
          const list = all.filter((r) => !folded || unread[r.id] > 0).sort((a, b) => ((a.type === 'open') - (b.type === 'open')) || (pin.has(b.id) - pin.has(a.id)) || recent(b).localeCompare(recent(a)))
          // 1:1 대화: 아직 방이 없는 가입자(부서 있는 사람)도 아래에 보여 주고, 누르면 방을 만든다 (PC 와 같음)
          const withRoom = new Set(allRooms.filter((r) => r.type === 'dm').flatMap((r) => (members[r.id] || []).map((m) => m.user_id)))
          const fresh = g === 'dm' && !only && !folded && onDm ? Object.values(profiles).filter((x) => x.id !== me.id && deptOf(x) && isPerson(x) && !withRoom.has(x.id)).sort((a, b) => a.name.localeCompare(b.name, 'ko')) : []
          if (!all.length && !fresh.length && !(g === 'dm' && !only && !folded && onDm)) return null
          const nIn = all.reduce((a, r) => a + (unread[r.id] || 0), 0)
          return (
            <section key={g}>
              <h2 className="gh"><button className="fold" onClick={() => toggleFold(g)} aria-expanded={!folded}><span className={`chev ${folded ? '' : 'open'}`}>›</span>{label}{folded && nIn > 0 && <span className="n fn">{nIn}</span>}{folded && <small className="fh">접힘</small>}</button>{g === 'notice' && isManager && <button onClick={() => setDialog({ type: 'room', roomType: 'notice' })}>+ 공지방</button>}</h2>
              {list.map((r) => {
                const m = last[r.id]
                const who = m && r.type !== 'dm' ? profiles[m.user_id]?.name : ''
                return (
                  <button key={r.id} className={`row-room ${active === r.id ? 'act' : ''} ${pin.has(r.id) ? 'pinned' : ''}`} onClick={() => onOpen(r.id)}
                    onTouchStart={() => { press.current = setTimeout(() => { navigator.vibrate?.(15); setOpt(r) }, 500) }}
                    onTouchEnd={() => clearTimeout(press.current)} onTouchMove={() => clearTimeout(press.current)}
                    onContextMenu={(e) => { e.preventDefault(); setOpt(r) }}>
                    <RoomIcon r={r} me={me} members={members} profiles={profiles} online={online} />
                    <span className="rt">
                      <b>{roomName(r)}{r.type === 'project' && <em>{(members[r.id] || []).length}</em>}{pin.has(r.id) && <span className="ic" title="위로 고정">📌</span>}{mute.has(r.id) && <span className="ic" title="알림 꺼짐">🔕</span>}</b>
                      <small>{m ? `${who ? who + ': ' : ''}${m.event_id ? '📅 일정을 공유했습니다' : (parseLoc(m.body) && '📍 위치 공유') || m.body || (m.file_type?.startsWith('audio/') ? '🎤 음성 메시지' : m.file_type?.startsWith('image/') ? '📷 사진' : m.file_type?.startsWith('video/') ? '🎬 동영상' : m.file_name ? `📎 ${m.file_name}` : '')}` : teamOf(r) ? `${teamOf(r)} 팀 채팅방` : r.description || '아직 메시지가 없어요'}</small>
                    </span>
                    <span className="rm">
                      <time>{when(m?.created_at)}</time>
                      {unread[r.id] > 0 && <i>{unread[r.id] > 99 ? '99+' : unread[r.id]}</i>}
                    </span>
                  </button>
                )
              })}
              {fresh.map((x) => (
                <button key={x.id} className="row-room fresh" onClick={() => onDm(x.id)}
                  onTouchStart={() => { press.current = setTimeout(() => { navigator.vibrate?.(15); openPerson(x.id) }, 500) }}
                  onTouchEnd={() => clearTimeout(press.current)} onTouchMove={() => clearTimeout(press.current)}
                  onContextMenu={(e) => { e.preventDefault(); clearTimeout(press.current); openPerson(x.id) }}>
                  <span className="rav dm"><Avatar p={x} online={online?.has(x.id)} /></span>
                  <span className="rt"><b>{x.name}</b><small>{deptOf(x)?.name} · 눌러서 대화 시작</small></span>
                </button>
              ))}
            </section>
          )
        })}
      </div>
      {opt && (
        <GuardSheet key={opt.id} onClose={() => setOpt(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3 className="sh-t">{roomName(opt)}</h3>
            {opt.type === 'dm' && (() => {
              const o = profiles[(members[opt.id] || []).find((m) => m.user_id !== me.id)?.user_id]
              const tel = phoneOf(o)
              return tel
                ? <><button className="call" onClick={() => { openUrl('tel:' + tel.replace(/[^\d+]/g, '')); setOpt(null) }}>전화 걸기 · {tel}</button>
                    <button onClick={() => { openUrl('sms:' + tel.replace(/[^\d+]/g, '')); setOpt(null) }}>문자 보내기</button></>
                : o && <p className="muted pad" style={{ margin: 0 }}>{o.name}님 번호 없음</p>
            })()}
            {opt.type === 'dm' && (() => {
              const o = (members[opt.id] || []).find((m) => m.user_id !== me.id)?.user_id
              return o && <>
                <button onClick={() => { setDialog({ type: 'call', to: o }); setOpt(null) }}>부르기 (사장실·회의실로 오라고 알리기)</button>
                <button onClick={() => { setDialog({ type: 'task', assignee: o }); setOpt(null) }}>업무 지시하기</button>
              </>
            })()}
            {opt.type !== 'dm' && (() => {
              const ids = (members[opt.id] || []).map((m) => m.user_id).filter((id) => id !== me.id && isPerson(profiles[id]))
              return ids.length > 0 && <button onClick={() => { setDialog({ type: 'call', to: ids, group: roomName(opt) }); setOpt(null) }}>전원 부르기 ({ids.length}명 · 사장실·회의실로 오라고 알리기)</button>
            })()}
            {(() => {
              // 팀방: 그 팀 전체에 업무 지시 (먼저 수락한 한 명이 맡는다)
              const d = DEPTS.find((x) => x.name === teamOf(opt))
              const n = d ? Object.values(profiles).filter((p) => isPerson(p) && p.color === d.color && p.id !== me.id).length : 0
              return n > 0 && <button onClick={() => { setDialog({ type: 'task', assignee: `team:${d.color}` }); setOpt(null) }}>{d.name} 업무 지시하기 ({n}명 · 먼저 수락한 한 명이 맡아요)</button>
            })()}
            <button onClick={() => { togglePin(opt.id); setOpt(null) }}>{pin.has(opt.id) ? '고정 풀기' : '위로 고정'}</button>
            <button onClick={() => { toggleMute(opt.id); setOpt(null) }}>{mute.has(opt.id) ? '알림 켜기' : '알림 끄기 (나를 부르면 알림)'}</button>
            <button onClick={() => setOpt(null)}>닫기</button>
          </div>
        </GuardSheet>
      )}
    </>
  )
}

const REACTS = ['👍', '❤️', '😂', '😮', '🙏', '✅']
const EMOJIS = ['😀', '😂', '😊', '😍', '🤔', '😅', '😭', '😡', '👍', '👏', '🙏', '💪', '🔥', '🎉', '✅', '❌', '⚠️', '📌', '📎', '📅', '☕', '🚗', '🏗️', '📏']
const snippet = (m) => m ? ((parseLoc(m.body) && '위치 공유') || (parsePoll(m.body) && `투표: ${parsePoll(m.body).q}`) || m.body || (m.file_type?.startsWith('audio/') ? '음성 메시지' : m.file_type?.startsWith('image/') ? '사진' : m.file_type?.startsWith('video/') ? '동영상' : m.file_name ? `파일: ${m.file_name}` : m.event_id ? '일정' : '')) : '삭제된 메시지'

// 본문 안의 링크와 @멘션 표시
const MicIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
)

function Body({ text, names, myName }) {
  return text.split(/(https?:\/\/[^\s]+|www\.[^\s]+|[\w.+-]+@[\w-]+\.[\w.]+|0\d{1,2}-?\d{3,4}-?\d{4}|@[^\s@]+)/g).map((x, i) => {
    if (!x) return null
    if (/^https?:\/\//.test(x)) return <a key={i} href={x} onClick={(e) => { e.preventDefault(); openUrl(x) }}>{x}</a>
    if (/^www\./.test(x)) return <a key={i} href={'https://' + x} onClick={(e) => { e.preventDefault(); openUrl('https://' + x) }}>{x}</a>
    if (/^[\w.+-]+@[\w-]+\.[\w.]+$/.test(x)) return <a key={i} href={'mailto:' + x} onClick={(e) => { e.preventDefault(); openUrl('mailto:' + x) }}>{x}</a>
    if (/^0\d{1,2}-?\d{3,4}-?\d{4}$/.test(x)) return <a key={i} href={'tel:' + x.replace(/-/g, '')} onClick={(e) => { e.preventDefault(); openUrl('tel:' + x.replace(/-/g, '')) }}>{x}</a>
    if (x.startsWith('@') && names.has(x.slice(1))) return <span key={i} className={`mention ${x.slice(1) === myName ? 'tome' : ''}`}>{x}</span>
    // 주소: 길게 누르면 [안내하기] 가 나온다 (어느 주소를 눌렀는지 data-addr 로 안다)
    const at = findAddrs(x)
    if (!at.length) return x
    return <span key={i}>{at.map((a, j) => <span key={j}>{x.slice(j ? at[j - 1].end : 0, a.start)}<span data-addr={a.text}>{x.slice(a.start, a.end)}</span></span>)}{x.slice(at[at.length - 1].end)}</span>
  })
}
// 말풍선에서 안내할 곳: 누른 주소가 있으면 그것만, 없으면 글 속 주소 모두(3곳까지). 위치 공유는 그 위치
function placesOf(m, pressed) {
  const loc = parseLoc(m.body)
  if (loc) return [{ name: '공유한 위치', lat: loc.lat, lng: loc.lng, shared: true }]
  if (!m.body || parsePoll(m.body)) return []
  return (pressed ? [pressed] : [...new Set(findAddrs(m.body).map((a) => a.text))].slice(0, 3)).map((name) => ({ name }))
}

function Room({ hist, online, me, room, msgs, profiles, events, reactions = {}, roomMembers, memberCount, canPost, canManage, roomName, actions, setDialog, setPanel, onBack, onOpenEvent }) {
  // '나에게서만 삭제'한 메시지(내가 단 HIDE 반응)는 빼고 본다 (PC 와 같음)
  const shown = (l) => l?.filter((m) => !(reactions[m.id] || []).some((r) => r.emoji === HIDE && r.user_id === me.id))
  const src = hist.list(room.id)
  const all = shown(src)
  const [text, setText] = useState('')
  const [q, setQ] = useState(null) // null = 검색 안 함
  const [reply, setReply] = useState(null)
  const [editing, setEditing] = useState(null) // { id, text }
  const [menu, setMenu] = useState(null) // 길게 누른 메시지
  const [emoji, setEmoji] = useState(false)
  const [mention, setMention] = useState(null)
  const [upload, setUpload] = useState(null)
  const [poll, setPoll] = useState(false)
  const [readers, setReaders] = useState(null)
  const [sched, setSched] = useState(null) // 예약 메시지 창 (null | 미리 쓴 글)
  const scheds = useSchedList(room.id)
  const [attach, setAttach] = useState(false) // + 메뉴 (앨범·카메라·파일·위치·음성)
  const [pill, setPill] = useState(false) // 입력창 길게 누르면 '붙여넣기'
  const [pasteImg, setPasteImg] = useState(null) // 붙여넣은 사진 미리보기 { file, url }
  const pressT = useRef(0)
  const [zoom, setZoom] = useState(false) // 사진 두 번 누르면 확대
  const tap = useRef(0)
  const [viewer, setViewer] = useState(null) // 크게 보는 사진
  useEffect(() => setZoom(false), [viewer])
  const [rec, setRec] = useState(null) // 녹음 중 { r, started }
  const [, tickRec] = useState(0)
  const camIn = useRef(null), albumIn = useRef(null)
  const [note, setNote] = useState('')
  const box = useRef(null)
  const ta = useRef(null)
  const fileIn = useRef(null)
  const press = useRef(null)

  const myName = profiles[me.id]?.name
  const names = new Set(Object.values(profiles).map((x) => x.name))
  const refOf = useRefs(room, src) // 답장한 원래 글·고정한 글 (화면에 없으면 서버에서 받아 온다)
  const find = useFind(room.id, q || '', hist.addReactions)
  const k = find.k
  const list = k && !find.error ? shown(find.list) || [] : k ? (all || []).filter((m) => m.body?.includes(k) || m.file_name?.includes(k) || profiles[m.user_id]?.name?.includes(k)) : all

  // 크게 보기에서 좌우로 넘길 사진들 (이 방의 모든 사진, 오래된 것부터)
  const photos = ((k ? list : all) || []).filter((m) => m.file_url && m.file_type?.startsWith('image/'))
  const vi = viewer ? photos.findIndex((x) => x.id === viewer.id) : -1
  const stepPhoto = (d) => { const n = photos[vi + d]; if (vi >= 0 && n) setViewer(n) }
  useEffect(() => {
    if (!viewer) return
    const k = (e) => { if (e.key === 'ArrowLeft') stepPhoto(-1); if (e.key === 'ArrowRight') stepPhoto(1); if (e.key === 'Escape') setViewer(null) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  const talk = useTalkScroll({ box, pre: 'mm', rid: room.id, list, hist, finding: !!k, find, meId: me.id })
  const { stick, atEnd, fresh, toEnd } = talk

  // 붙여넣기: 글자는 커서 자리에, 사진은 미리보기 후 보내기
  const pasteText = (t) => {
    const el = ta.current
    const a = el ? el.selectionStart : text.length, b = el ? el.selectionEnd : text.length
    const v = text.slice(0, a) + t + text.slice(b)
    setText(v)
    requestAnimationFrame(() => { if (el) { el.focus(); el.selectionStart = el.selectionEnd = a + t.length; grow(el) } })
  }
  const showPaste = (file) => setPasteImg({ file, url: URL.createObjectURL(file) })
  const doPaste = async () => {
    setPill(false)
    const r = await readClip()
    if (r.file) showPaste(r.file)
    else if (r.text) pasteText(r.text)
    else flash('붙여넣을 내용이 없어요.')
  }
  const holdStart = () => { clearTimeout(pressT.current); pressT.current = setTimeout(() => setPill(true), 450) }
  const holdEnd = () => clearTimeout(pressT.current)
  useEffect(() => { if (!pill) return; const t = setTimeout(() => setPill(false), 4000); return () => clearTimeout(t) }, [pill])
  const flash = (t) => { setNote(t); setTimeout(() => setNote(''), 2500) }
  const grow = (el) => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 120) + 'px' }

  const submit = (e) => {
    e.preventDefault()
    // 한글 입력 중(글자 조합 중)에는 화면 상태가 늦게 따라오는 키보드가 있어서, 입력칸에 실제로 적힌 글을 보낸다
    const v = (ta.current?.value ?? text).trim()
    if (!v) return
    actions.send({ body: v, reply_to: reply?.id ?? null })
    setText(''); setReply(null); setMention(null); setEmoji(false)
    stick.current = true
    if (ta.current) { ta.current.style.height = ''; ta.current.focus() }
  }
  const sendFiles = async (files) => {
    if (!files.length) return
    const rt = reply?.id ?? null
    setUpload(files.length > 1 ? `사진·파일 ${files.length}개` : files[0].name)
    const res = await uploadMany(files, me.id, shrinkImage, (d, n) => n > 1 && setUpload(`${n}개 중 ${d}개 올리는 중`))
    for (const [i, r] of res.entries()) {
      if (r.error) { flash(`${r.file.name}: ${r.error.message || r.error}`); continue }
      try { await actions.send({ ...r.meta, reply_to: i === 0 ? rt : null }) } catch (err) { flash('파일을 보내지 못했어요: ' + (err.message || err)) }
    }
    setReply(null); stick.current = true; setUpload(null)
  }

  const shareLoc = async () => {
    setAttach(false); setUpload('내 위치')
    try { const at = await getLocation(); await actions.send({ body: locBody(at), reply_to: reply?.id ?? null }); setReply(null); stick.current = true }
    catch (err) { flash(err.message || '위치를 보내지 못했어요') }
    setUpload(null)
  }
  const recStart = async () => {
    setAttach(false)
    try { const r = await startRecording(); setRec(r); navigator.vibrate?.(20) }
    catch { flash('마이크 권한을 허용해 주세요 (설정 > 앱 > 큐엠톡 > 권한)') }
  }
  useEffect(() => { if (!rec) return; const t = setInterval(() => tickRec((x) => x + 1), 500); return () => clearInterval(t) }, [rec])
  const recSend = async () => {
    const r = rec; setRec(null)
    const { file, secs } = await r.finish()
    if (secs < 1) return flash('너무 짧아요. 1초 이상 녹음해 주세요.')
    sendFiles([file])
  }
  const recRef = useRef(null)
  recRef.current = rec
  useEffect(() => () => recRef.current?.cancel(), []) // 방을 나가면 녹음 취소

  // @ 를 치면 사람 추천
  const onType = (e) => {
    const v = e.target.value
    setText(v); grow(e.target)
    const m = v.slice(0, e.target.selectionStart).match(/@([^\s@]*)$/)
    setMention(m ? m[1] : null)
  }
  const pool = room.type === 'project' || room.type === 'dm'
    ? roomMembers.map((m) => profiles[m.user_id]).filter(Boolean)
    : Object.values(profiles).filter(deptOf)
  const suggest = mention === null ? [] : pool.filter((x) => x.id !== me.id && x.name.includes(mention)).slice(0, 6)
  const pickMention = (x) => {
    const el = ta.current
    const pos = el.selectionStart
    const before = text.slice(0, pos).replace(/@([^\s@]*)$/, `@${x.name} `)
    setText(before + text.slice(pos)); setMention(null)
    setTimeout(() => { el.focus(); el.selectionStart = el.selectionEnd = before.length }, 0)
  }
  const insertEmoji = (em) => {
    const el = ta.current
    const pos = el?.selectionStart ?? text.length
    setText(text.slice(0, pos) + em + text.slice(pos))
    setTimeout(() => { if (el) el.selectionStart = el.selectionEnd = pos + em.length }, 0)
  }
  // 그 글로 가기: 화면에 있으면 바로, 없으면 그 글 앞뒤를 받아서
  const jump = (m) => {
    if (!m) return
    if (!k && talk.show(m.id)) return
    setQ(null)
    hist.jumpTo(m)
  }

  // 길게 누르면 반응·답장·복사·수정·고정·삭제
  const [pressed, setPressed] = useState(null) // 길게 누른 주소
  const openMenu = (m, el) => { const a = el?.closest?.('[data-addr]')?.dataset.addr || null; setPressed(a); setMenu(m); if (isNative) placesOf(m, a).forEach((d) => d.lat == null && locate(d.name)) }
  const hold = (m) => ({
    onTouchStart: (e) => { const el = e.target; clearTimeout(press.current); press.current = setTimeout(() => { navigator.vibrate?.(15); openMenu(m, el) }, 450) },
    onTouchEnd: () => clearTimeout(press.current),
    onTouchMove: () => clearTimeout(press.current),
    onContextMenu: (e) => { e.preventDefault(); clearTimeout(press.current); openMenu(m, e.target) }
  })

  // 큐엠톡 메시지(글·사진·파일, 사진 묶음은 모두)를 카톡으로 내보내기
  const toKakao = async (ms) => {
    const text = ms.map((x) => x.body).filter(Boolean).join('\n')
    const files = ms.filter((x) => x.file_url).map((x) => ({ url: x.file_url, name: x.file_name, type: x.file_type }))
    if (files.length) flash('카톡으로 보낼 준비 중…')
    const r = await shareOut({ text, files })
    if (r.how === 'chooser') flash('카톡이 없어서 공유 목록을 띄웠어요.')
    else if (r.how === 'copied') flash(isAndroid ? '복사했어요. 카톡에 붙여넣어 주세요. (앱을 업데이트하면 카톡으로 바로 보내져요)' : '복사했어요. 카톡에 붙여넣어 주세요.')
    else if (!r.ok && r.error) flash('카톡으로 보내지 못했어요: ' + r.error)
  }
  // 안 읽은 사람 수: PC처럼 전체채팅방·팀방에서도, 다른 사람 글에도 보인다 (공지는 [확인 n명]이 따로 있다)
  const showReads = room.type !== 'notice'
  // 전체방에는 부서 없는 계정(테스트용)도 들어 있어서 직원만 센다
  const staff = room.type === 'open' ? roomMembers.filter((x) => deptOf(profiles[x.user_id])) : roomMembers
  const unreadIds = (m) => staff.filter((x) => x.user_id !== m.user_id && new Date(x.last_read_at) < new Date(m.created_at)).map((x) => x.user_id)
  const unreadBy = (m) => unreadIds(m).length
  const pinned = room.pinned_message_id && refOf(room.pinned_message_id)

  let lastDay = ''
  const T = today()
  const gal = galleries(k ? [] : list)
  return (
    <>
      <Top title={roomName(room)} sub={`${teamOf(room) ? `${teamOf(room)} 팀` : TYPE_LABEL[room.type] || ''}${room.type === 'dm' ? '' : ` · ${memberCount}명`}`} onBack={onBack}>
        <button className="ib" aria-label="대화 검색" onClick={() => setQ(q == null ? '' : null)}><SearchIcon /></button>
        <button className="ib" aria-label="멤버와 방 설정" onClick={() => setPanel(true)}><UsersIcon /></button>
      </Top>
      {q != null && (
        <div className="msearch">
          <input className="f" autoFocus placeholder="대화·파일 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <span>{!k ? '' : find.ready ? `${list.length}건${find.hasMore ? '+' : ''}` : '찾는 중…'}</span>
        </div>
      )}
      {pinned && !k && (
        <div className="mpin" onClick={() => jump(pinned)}><PinIcon /><span><b>{profiles[pinned.user_id]?.name}</b> {snippet(pinned)}</span>
          {canManage && <button className="link" onClick={(e) => { e.stopPropagation(); actions.pin(null) }}>해제</button>}
        </div>
      )}
      <div className={`scroll talk ${room.type === 'notice' ? 'notice' : ''}`} ref={box} onScroll={talk.onScroll}>
        {!all && <p className="empty pad">불러오는 중…</p>}
        {all && !all.length && <p className="empty pad">{room.type === 'notice' ? '아직 공지가 없어요.' : '첫 메시지를 보내보세요.'}</p>}
        {k && find.error && <p className="empty pad">지금은 화면에 있는 대화에서만 찾았어요.</p>}
        {(k ? find.hasMore : hist.up(room.id)) && <button type="button" className="histbtn" disabled={!k && hist.busy === 'up'} onClick={() => (k ? find.more() : hist.loadOlder(room.id))}>{k ? '더 오래된 결과 보기' : hist.busy === 'up' ? '불러오는 중…' : '지난 대화 더 보기'}</button>}
        {list?.map((m, i) => {
          if (gal.skip.has(m.id)) return <span key={m.id} id={'mm' + m.id} />
          const group = gal.heads.get(m.id)
          const tail = group ? group[group.length - 1] : m
          const dk = ds(new Date(m.created_at))
          const sep = dk !== lastDay && !k ? <div className="day"><span>{dk === T ? '오늘' : (dk.slice(0, 4) !== T.slice(0, 4) ? `${dk.slice(0, 4)}년 ` : '') + fmt(dk)}</span></div> : null
          lastDay = dk
          const prev = list[i - 1]
          const mine = m.user_id === me.id
          const cont = !sep && !k && !m.reply_to && prev && prev.user_id === m.user_id && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60e3
          const pr = profiles[m.user_id]
          const ev = m.event_id && events.find((e) => e.id === m.event_id)
          const n = showReads ? unreadBy(tail) : 0
          const isImg = m.file_url && m.file_type?.startsWith('image/')
          const rx = (reactions[m.id] || []).filter((r) => r.emoji !== HIDE && !(parsePoll(m.body) && /^\d\uFE0F\u20E3$/.test(r.emoji)))
          const grouped = [...new Set(rx.map((r) => r.emoji))].map((e) => ({ e, who: rx.filter((r) => r.emoji === e).map((r) => r.user_id) }))
          const tome = myName && m.body?.includes('@' + myName)
          return (
            <div key={m.id}>
              {sep}
              <div id={'mm' + m.id} className={`bub ${mine ? 'mine' : ''} ${cont ? 'cont' : ''} ${tome ? 'ment' : ''}`}>
                {!mine && (cont ? <span className="avsp" /> : <span className="avp" {...personPress(m.user_id)}><Avatar p={pr} online={online?.has(m.user_id)} /></span>)}
                <div className="bw">
                  {!mine && !cont && <b className="nm">{pr?.name ?? '알 수 없음'}{deptOf(pr) && <small>{deptOf(pr).name}</small>}</b>}
                  <div className="bl" {...(m._pending || m._failed ? {} : hold(m))}>
                    <div className="bc">
                      {m.reply_to && (
                        <button className="quote" onClick={() => jump(refOf(m.reply_to))}>
                          <b>{profiles[refOf(m.reply_to)?.user_id]?.name ?? ''}</b>{refOf(m.reply_to) ? snippet(refOf(m.reply_to)) : refOf(m.reply_to) === null ? '볼 수 없는 대화예요' : '…'}
                        </button>
                      )}
                      {m.body && parsePoll(m.body) ? (
                        <PollCard m={m} poll={parsePoll(m.body)} me={me} reactions={reactions} profiles={profiles} onReact={actions.react} />
                      ) : m.body && (parseLoc(m.body) ? (
                        <button className="mloc" onClick={() => openUrl(parseLoc(m.body).url)}><span className="pin"><IcPlace /></span><span><b>위치 공유</b><small>눌러서 지도 보기</small></span></button>
                      ) : <><p data-notr><Body text={m.body} names={names} myName={myName} /></p><MsgTr text={m.body} />{!m.file_url && firstUrl(m.body) && <LinkCard url={firstUrl(m.body)} onOpen={openUrl} className="lcard m" />}</>)}
                      {m.file_url && m.file_type?.startsWith('audio/') && <audio className="maud" controls preload="none" src={m.file_url} />}
                      {group ? <Gallery items={group} onOpen={setViewer} className="mgal" />
                        : isImg && <button className="mimg" onClick={() => setViewer(m)}><Thumb url={m.file_url} alt={m.file_name} /></button>}
                      {m.file_url && m.file_type?.startsWith('video/') && <VideoMsg url={m.file_url} name={m.file_name} className="vid m" />}
                      {m.file_url && !isImg && !m.file_type?.startsWith('audio/') && !m.file_type?.startsWith('video/') && (
                        <button className="mfile" onClick={() => (canView(m.file_name) ? openViewer(m.file_url, m.file_name) : openUrl(m.file_url))}><ClipIcon /><span><b>{m.file_name}</b><small>{sizeText(m.file_size)} · {canView(m.file_name) ? '눌러서 바로 보기' : '열기'}</small></span></button>
                      )}
                      {m.event_id && (ev ? (
                        <button className="evc" onClick={() => onOpenEvent(ev.date)}>
                          <span className="d" style={{ background: ev.color }}>{pd(ev.date).getMonth() + 1}월<big>{pd(ev.date).getDate()}</big></span>
                          <span><b>{ev.title}</b><small>{fmt(ev.date)} {ev.time || '종일'}{ev.memo ? ` · ${ev.memo}` : ''}</small></span>
                        </button>
                      ) : <p className="muted">삭제된 일정입니다</p>)}
                    </div>
                    <span className="meta">{n > 0 && !m._pending && !m._failed && <i>{n}</i>}{m.edited_at && <em>수정됨</em>}<time>{k ? `${dk.slice(2, 4)}년 ${fmt(dk)} ` : ''}{hm(tail.created_at)}</time></span>
                  </div>
                  {k && <button type="button" className="goto" onClick={() => jump(m)}>앞뒤 대화 보기</button>}
                  <SendState m={m} actions={actions} />
                  {grouped.length > 0 && (
                    <div className="mrx">
                      {grouped.map((g) => <button key={g.e} className={g.who.includes(me.id) ? 'on' : ''} onClick={() => actions.react(m.id, g.e)}>{g.e} {g.who.length}</button>)}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {!k && (!atEnd || hist.down(room.id)) && (
        <div className="mdown-wrap">
          <button type="button" className={`mdown ${fresh ? 'new' : ''}`} aria-label="최근 대화로" onClick={talk.goEnd}>
            {fresh ? <span>새 메시지 {fresh}</span> : null}<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
          </button>
        </div>
      )}
      {scheds.length > 0 && (
        <div className="msched">
          {scheds.map((x) => <div key={x.id}><span>⏰ {schedLabel(x)}</span><b>{x.body}</b><button aria-label="예약 취소" onClick={() => delSched(x.id)}>취소</button></div>)}
        </div>
      )}
      {(note || upload) && <p className="mnote">{note || `"${upload}" 올리는 중…`}</p>}
      {reply && (
        <div className="mreply"><ReplyIcon /><span><b>{profiles[reply.user_id]?.name}</b>에게 답장 · {snippet(reply)}</span>
          <button className="x" aria-label="답장 취소" onClick={() => setReply(null)}>×</button></div>
      )}
      {suggest.length > 0 && (
        <div className="msuggest">
          {suggest.map((x) => <button key={x.id} type="button" onMouseDown={(e) => { e.preventDefault(); pickMention(x) }} onTouchEnd={(e) => { e.preventDefault(); pickMention(x) }}><Avatar p={x} small />{x.name}<small>{deptOf(x)?.name}</small></button>)}
        </div>
      )}
      {canPost ? (
        <>
          <form className="comp-m" onSubmit={submit}>
            <button type="button" className={`ib plus ${attach ? 'open' : ''}`} aria-label="사진·카메라·파일·위치·음성 보내기" onClick={() => { setAttach((x) => !x); setEmoji(false) }}><span>+</span></button>
            <input ref={fileIn} type="file" multiple hidden onChange={(e) => { sendFiles([...e.target.files]); e.target.value = '' }} />
            <input ref={albumIn} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { sendFiles([...e.target.files]); e.target.value = '' }} />
            <input ref={camIn} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { sendFiles([...e.target.files]); e.target.value = '' }} />
            <textarea
              ref={ta} rows={1} value={text} placeholder="메시지 입력"
              onChange={onType}
              // 삼성 키보드 등은 한글 첫 글자를 조합하는 동안 입력 이벤트를 늦게 보낸다 → 보내기 버튼이 안 켜지던 문제
              onCompositionUpdate={(e) => { const el = e.target; setTimeout(() => { if (el.value !== text) onType({ target: el }) }, 0) }}
              onCompositionEnd={(e) => onType(e)}
              onFocus={() => { setEmoji(false); setTimeout(() => { if (!hist.down(room.id)) toEnd() }, 250) }}
              onBlur={() => setTimeout(() => setPill(false), 200)}
              onTouchStart={holdStart} onTouchMove={holdEnd} onTouchEnd={holdEnd}
              onPaste={(e) => {
                const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'))
                if (f) { e.preventDefault(); showPaste(f) }
              }}
            />
            {pill && <button type="button" className="mpill" onMouseDown={(e) => e.preventDefault()} onClick={doPaste}>붙여넣기</button>}
            <button type="button" className={`ib ${emoji ? 'on' : ''}`} aria-label="이모지" onClick={() => setEmoji((x) => !x)}><SmileIcon /></button>
            {text.trim() || !navigator.mediaDevices
              ? <button className="send" aria-label="보내기" disabled={!text.trim()}
                  // 누르는 순간 입력칸에서 포커스가 빠지면 키보드가 내려가며 버튼 위치가 바뀌어 눌림이 빗나간다 → 키보드를 그대로 둔다
                  onMouseDown={(e) => e.preventDefault()}><SendIcon /></button>
              : <button type="button" className="send mic" aria-label="음성 메시지 녹음" onClick={recStart}><MicIcon /></button>}
          </form>
          {rec && (
            <div className="mrec">
              <span className="dot" /><b>녹음 중 {Math.floor((Date.now() - rec.started) / 60000)}:{String(Math.floor((Date.now() - rec.started) / 1000) % 60).padStart(2, '0')}</b>
              <button type="button" onClick={() => { rec.cancel(); setRec(null) }}>취소</button>
              <button type="button" className="go" onClick={recSend}>보내기</button>
            </div>
          )}
          {attach && (
            <div className="mattach">
              <button type="button" onClick={() => { setAttach(false); albumIn.current?.click() }}><i className="a1"><IcAlbum /></i>앨범</button>
              <button type="button" onClick={() => { setAttach(false); camIn.current?.click() }}><i className="a2"><IcCamera /></i>카메라</button>
              <button type="button" onClick={() => { setAttach(false); fileIn.current?.click() }}><i className="a3"><IcFile /></i>파일</button>
              <button type="button" onClick={shareLoc}><i className="a4"><IcPlace /></i>위치</button>
              <button type="button" onClick={recStart}><i className="a5"><IcMic /></i>음성</button>
              <button type="button" onClick={() => { setAttach(false); setDialog({ type: 'event' }) }}><i className="a6"><IcCal /></i>일정</button>
              <button type="button" onClick={() => { setAttach(false); setPoll(true) }}><i className="a7"><IcPoll /></i>투표</button>
              <button type="button" onClick={() => { setAttach(false); setSched(text) }}><i className="a8"><IcClock /></i>예약 메시지</button>
            </div>
          )}
          {emoji && (
            <div className="memoji">
              {EMOJIS.map((em) => <button type="button" key={em} onClick={() => insertEmoji(em)}>{em}</button>)}
              <button type="button" className="wide" onClick={() => { setEmoji(false); setDialog({ type: 'event' }) }}><CalIcon />일정 공유</button>
            </div>
          )}
        </>
      ) : <p className="locked-m">공지방은 경영지원부와 방을 만든 사람만 글을 쓸 수 있어요.</p>}

      {poll && <PollSheet onClose={() => setPoll(false)} onSend={(body) => { actions.send({ body }); stick.current = true }} />}
      {readers && <ReadersSheet m={readers} roomMembers={staff} profiles={profiles} onClose={() => setReaders(null)} />}
      {sched != null && <SchedSheet text={sched} onClose={() => setSched(null)} onSave={(body, at) => { addSched({ room_id: room.id, user_id: me.id, body, at }); setText(''); flash('예약했어요.') }} />}
      {pasteImg && (
        <div className="mpaste" onClick={() => { URL.revokeObjectURL(pasteImg.url); setPasteImg(null) }}>
          <div className="box" onClick={(e) => e.stopPropagation()}>
            <img src={pasteImg.url} alt="붙여넣은 사진" />
            <div className="acts">
              <button type="button" className="btn ghost" onClick={() => { URL.revokeObjectURL(pasteImg.url); setPasteImg(null) }}>취소</button>
              <button type="button" className="btn" onClick={() => { const f = pasteImg.file; URL.revokeObjectURL(pasteImg.url); setPasteImg(null); sendFiles([f]) }}>보내기</button>
            </div>
          </div>
        </div>
      )}
      {viewer && (
        <div className="mviewer" onClick={() => setViewer(null)}
          {...swipeHandlers(stepPhoto, () => zoom)}>
          {vi > 0 && <button className="vnav l" aria-label="이전 사진" onClick={(e) => { e.stopPropagation(); stepPhoto(-1) }}>‹</button>}
          {vi >= 0 && vi < photos.length - 1 && <button className="vnav r" aria-label="다음 사진" onClick={(e) => { e.stopPropagation(); stepPhoto(1) }}>›</button>}
          <div className={`vimg ${zoom ? 'z' : ''}`} onClick={(e) => { e.stopPropagation(); const t = Date.now(); if (t - tap.current < 300) setZoom((x) => !x); tap.current = t }}>
            <FullPhoto key={viewer.id} url={viewer.file_url} alt={viewer.file_name} />
          </div>
          <div className="vbar" onClick={(e) => e.stopPropagation()}>
            <span>{profiles[viewer.user_id]?.name} · {hm(viewer.created_at)}{photos.length > 1 && vi >= 0 && <em className="vcount"> {vi + 1} / {photos.length}</em>}</span>
            <button onClick={() => toKakao([viewer])}>카톡으로</button>
            <button onClick={() => openUrl(viewer.file_url)}>저장·공유</button>
            <button onClick={() => setViewer(null)}>닫기</button>
          </div>
        </div>
      )}

      {menu && (
        <GuardSheet key={menu.id} onClose={() => setMenu(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sh-rx">{REACTS.map((e) => <button key={e} onClick={() => { actions.react(menu.id, e); setMenu(null) }}>{e}</button>)}</div>
            {placesOf(menu, pressed).map((d) => (
              <div key={d.name} className="sh-nav">
                <button onClick={() => { setMenu(null); guideTo(d) }}>안내하기<small>{d.name}{isNative && navAppName() ? ` · ${navAppName()}` : ''}</small></button>
                {isNative && navAppName() && <button className="alt" onClick={() => { setMenu(null); openNav({ dest: d }) }}>다른 내비</button>}
              </div>
            ))}
            {canPost && <button onClick={() => { setReply(menu); setMenu(null); ta.current?.focus() }}>답장</button>}
            {menu.body && <button onClick={() => { navigator.clipboard?.writeText(menu.body).then(() => flash('복사했어요.'), () => {}); setMenu(null) }}>복사</button>}
            {canForward(menu) && <button onClick={() => { const g = gal.heads.get(menu.id) || [menu]; setMenu(null); setDialog({ type: 'forward', items: g, flash }) }}>전달하기<small>{gal.heads.get(menu.id) ? `사진 ${gal.heads.get(menu.id).length}장 모두 ` : ''}큐엠톡의 다른 방으로 보내요</small></button>}
            {((menu.body && !parsePoll(menu.body)) || menu.file_url) && (
              <button onClick={() => { const g = gal.heads.get(menu.id) || [menu]; setMenu(null); toKakao(g) }}>카톡으로 보내기{gal.heads.get(menu.id) && <small>사진 {gal.heads.get(menu.id).length}장 모두</small>}</button>
            )}
            {menu.user_id === me.id && menu.body && !parsePoll(menu.body) && <button onClick={() => { setEditing({ id: menu.id, text: menu.body }); setMenu(null) }}>수정</button>}
            {menu.body && !parsePoll(menu.body) && (
              <button onClick={() => {
                const w = parseWhen(menu.body)
                setDialog({ type: 'event', date: w.date || T, draft: { title: menu.body.split('\n')[0].slice(0, 40), date: w.date || T, end_date: w.date || T, time: w.time || '', memo: menu.body.length > 40 ? menu.body : '' } })
                setMenu(null)
              }}>일정으로 등록</button>
            )}
            {showReads && menu.user_id === me.id && <button onClick={() => { setReaders(menu); setMenu(null) }}>읽은 사람 보기</button>}
            {menu.user_id === me.id && showReads && unreadIds(menu).length > 0 && (
              <button onClick={() => { actions.nudge(unreadIds(menu), menu); setMenu(null); flash('안 읽은 사람들에게 다시 알렸어요.') }}>안 읽은 {unreadIds(menu).length}명에게 다시 알리기</button>
            )}
            {canManage && <button onClick={() => { actions.pin(menu.id); setMenu(null) }}>상단에 고정</button>}
            <button onClick={() => { actions.react(menu.id, HIDE); setMenu(null) }}>나에게서만 삭제<small>내 화면(휴대폰·PC)에서만 안 보여요</small></button>
            {(menu.user_id === me.id || canManage) && <button className="danger" onClick={() => { if (confirm('모두의 화면에서 지울까요?')) { actions.delMsg(menu.id); setMenu(null) } }}>모두에게서 삭제</button>}
            <button onClick={() => setMenu(null)}>닫기</button>
          </div>
        </GuardSheet>
      )}
      {editing && (
        <div className="sheet-bg" onClick={() => setEditing(null)}>
          <form className="sheet req" onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); if (editing.text.trim()) actions.editMsg(editing.id, editing.text.trim()); setEditing(null) }}>
            <b>메시지 수정</b>
            <textarea className="f" rows={4} autoFocus value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
            <div className="acts"><button type="button" className="btn ghost" onClick={() => setEditing(null)}>취소</button><button className="btn">저장</button></div>
          </form>
        </div>
      )}
    </>
  )
}

function Cal({ events, cats, feeds, profiles, me, isManager, calSel, setCalSel, setDialog, actions }) {
  const T = today()
  const S = calSel || T
  const [month, setMonth] = useState(() => { const d = pd(S); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [hidden, setHidden] = useState(() => new Set())
  const [mineOnly, setMineOnly] = useState(false)
  const shift = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  const catOf = (e) => cats?.find((c) => c.id === e.category_id)
  const colorOf = (e) => catOf(e)?.color || e.color
  const visible = events.filter((e) => !hidden.has(e.category_id || 'none') &&
    (!mineOnly || e.created_by === me.id || (e.attendees || []).includes(me.id)))
  // 여러 날 일정은 날짜마다 펼친다
  const byDay = {}
  for (const e of visible) {
    const end = e.end_date && e.end_date > e.date ? e.end_date : e.date
    for (let d = pd(e.date), n = 0; ds(d) <= end && n < 62; d = addDays(d, 1), n++) (byDay[ds(d)] ||= []).push(e)
  }
  for (const k in byDay) byDay[k].sort((a, b) => (a.time ? 1 : 0) - (b.time ? 1 : 0) || (a.time || '').localeCompare(b.time || ''))
  const start = addDays(month, -month.getDay())
  const cells = []
  for (let n = 0; n < 42; n++) {
    const d = addDays(start, n)
    if (n === 35 && d.getMonth() !== month.getMonth()) break
    cells.push(d)
  }
  const pick = (k) => {
    setCalSel(k)
    const d = pd(k)
    if (d.getMonth() !== month.getMonth()) setMonth(new Date(d.getFullYear(), d.getMonth(), 1))
  }
  const toggle = (id) => setHidden((h) => { const n = new Set(h); n.has(id) ? n.delete(id) : n.add(id); return n })
  const list = byDay[S] || []
  const sx = useRef(null)
  const press = useRef(null)
  return (
    <>
      <Top title={`${month.getFullYear()}년 ${month.getMonth() + 1}월`}>
        <button className="ib" aria-label="이전 달" onClick={() => shift(-1)}>‹</button>
        <button className="today-b" onClick={() => { const n = new Date(); setMonth(new Date(n.getFullYear(), n.getMonth(), 1)); setCalSel(T) }}>오늘</button>
        <button className="ib" aria-label="다음 달" onClick={() => shift(1)}>›</button>
      </Top>
      <QuickBar me={me} />
      <div className="chips">
        <button className={mineOnly ? 'on' : ''} onClick={() => setMineOnly((x) => !x)}>내 일정만</button>
        {cats?.map((c) => (
          <button key={c.id} className={hidden.has(c.id) ? 'off' : ''} style={{ '--c': c.color }}
            onClick={() => toggle(c.id)}
            onTouchStart={() => { if (c.created_by === me.id || isManager) press.current = setTimeout(() => { navigator.vibrate?.(15); setDialog({ type: 'cats' }) }, 500) }}
            onTouchEnd={() => clearTimeout(press.current)} onTouchMove={() => clearTimeout(press.current)}>
            <i />{c.name}
          </button>
        ))}
        {cats && <button className="add" onClick={() => setDialog({ type: 'cats' })}>분류 관리</button>}
        {feeds?.map((f) => (
          <button key={f.id} className={hidden.has('gcal:' + f.id) ? 'off' : ''} style={{ '--c': f.color }} onClick={() => toggle('gcal:' + f.id)}
            onTouchStart={() => { if (f.created_by === me.id) press.current = setTimeout(() => { navigator.vibrate?.(15); setDialog({ type: 'gcal' }) }, 500) }}
            onTouchEnd={() => clearTimeout(press.current)} onTouchMove={() => clearTimeout(press.current)}>
            <i />{f.name}
          </button>
        ))}
        {feeds && <button className="add" onClick={() => setDialog({ type: 'gcal' })}>+ 구글 캘린더</button>}
      </div>
      <div className="scroll">
        <div className="mgrid"
          onTouchStart={(e) => { sx.current = e.touches[0].clientX }}
          onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - (sx.current ?? 0); if (Math.abs(dx) > 60) shift(dx < 0 ? 1 : -1); sx.current = null }}>
          {WD.map((w, n) => <span key={w} className={`w ${n === 0 ? 'red' : n === 6 ? 'blue' : ''}`}>{w}</span>)}
          {cells.map((d) => {
            const k = ds(d), es = byDay[k] || []
            return (
              <button key={k} className={`c ${d.getMonth() !== month.getMonth() ? 'out' : ''} ${k === T ? 'today' : ''} ${k === S ? 'sel' : ''} ${dayKind(k)}`}
                onClick={() => pick(k)} aria-label={`${fmt(k)}${holidayOf(k) ? ' ' + holidayOf(k) : ''} 일정 ${es.length}건`}>
                <span className="num">{d.getDate()}</span>
                {holidayOf(k) && <span className="hol">{holidayOf(k)}</span>}
                {es.slice(0, 3).map((e) => {
                  const multi = e.end_date && e.end_date > e.date
                  return <span key={e.id} className={`eb ${multi || !e.time ? 'bar' : ''}`} style={{ '--c': colorOf(e) }}>{multi && k !== e.date && d.getDay() !== 0 ? ' ' : e.title}</span>
                })}
                {es.length > 3 && <span className="more">+{es.length - 3}</span>}
              </button>
            )
          })}
        </div>
        <div className="mtoday"><TodayBoard compact events={events} cats={cats} profiles={profiles} date={S} /></div>
        <div className="dayl">
          <h3 className={dayKind(S)}>{fmt(S)}{S === T ? ' · 오늘' : ''}{holidayOf(S) ? ` · ${holidayOf(S)}` : ''}</h3>
          {list.length ? list.map((e) => {
            const c = catOf(e)
            const mine = e.created_by === me.id
            // 오늘 내가 등록했거나 참석하는 일정은 회색으로 천천히 깜빡인다 (시작 1시간 지나면 멈춤, PC 와 같음)
            const hot = S === T && (mine || (e.attendees || []).includes(me.id)) && (!e.time || e.date !== T || e.time.slice(0, 5) >= new Date(Date.now() - 3600e3).toTimeString().slice(0, 5))
            return (
              <div className={`li ${hot ? 'hot' : ''}`} key={e.id} onClick={() => mine && setDialog({ type: 'event', ev: e })}>
                <i style={{ background: colorOf(e) }} />
                <div className="lib">
                  <b>{e.title}</b>
                  <small>
                    {e.end_date && e.end_date > e.date ? `${fmt(e.date)} ~ ${fmt(e.end_date)} · ` : ''}
                    {e.time ? `${e.time}${e.end_time ? ' ~ ' + e.end_time : ''}` : '종일'}{c ? ` · ${c.name}` : ''}
                  </small>
                  {vendorOf(e.vendor_id) && <small className="evv">🏢 업체 {vendorOf(e.vendor_id)}</small>}
                  {e.location && <small>장소 {e.location}</small>}
                  {e.memo && <small>{e.memo}</small>}
                  {(e.attendees || []).length > 0 && <div className="att">{e.attendees.map((u) => profiles[u] && <Avatar key={u} p={profiles[u]} small />)}</div>}
                  <small>{e.gcal ? `구글 캘린더 · ${e.gcal}` : `등록 ${profiles[e.created_by]?.name ?? ''}${mine ? ' · 눌러서 수정' : ''}`}</small>
                </div>
                {mine && <button className="x" aria-label="일정 삭제" onClick={(x) => { x.stopPropagation(); actions.delEvent(e.id) }}>×</button>}
              </div>
            )
          }) : <p className="empty">등록된 일정이 없어요.</p>}
        </div>
      </div>
      <button className="fab" aria-label="일정 등록" onClick={() => setDialog({ type: 'event', date: S })}><PlusIcon /></button>
    </>
  )
}

function Tasks({ me, tasks, profiles, actions, setDialog, biz, onOrders, tl, isAdmin, photoReq, onPhotoReq }) {
  const [pick, setPick] = useState(null) // + 를 누르면 먼저 담당자 고르기 (검색어)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 60000); return () => clearInterval(t) }, [])
  return (
    <>
      <Top title="업무">
        <button className="ib txt" aria-label="발주" onClick={() => (biz?.ready ? onOrders() : setDialog({ type: 'order' }))}>발주</button>
      </Top>
      <div className="scroll">
        <div className="measrow"><MeasButton me={me} mobile /><GearTestButton mobile /></div>
        <SitePhotos me={me} profiles={profiles} req={photoReq} onReq={onPhotoReq} />
        <TaskBook mobile onWeekly={() => setDialog({ type: 'weekly' })} isAdmin={isAdmin} me={me} tasks={tasks} profiles={profiles} onTask={actions.taskAction} onEdit={(t) => setDialog({ type: 'task', task: t })} onDel={actions.delTask} tl={tl} onLog={(t) => setDialog({ type: 'tasklog', task: t })} />
      </div>
      <button className="fab" aria-label="업무 추가" onClick={() => setPick('')}><PlusIcon /></button>
      {pick != null && (
        <div className="sheet-bg" onClick={() => setPick(null)}>
          <div className="sheet mwho" onClick={(e) => e.stopPropagation()}>
            <h3 className="sh-t">누구에게 맡길까요?</h3>
            <input className="f" placeholder="이름 찾기" value={pick} onChange={(e) => setPick(e.target.value)} />
            <div className="pl">
              {!pick && <button onClick={() => { setPick(null); setDialog({ type: 'task', assignee: me.id }) }}><Avatar p={profiles[me.id]} /><b>나</b><small>내 할 일로 추가</small></button>}
              {DEPTS.map((d) => {
                const ps = Object.values(profiles).filter((x) => x.id !== me.id && isPerson(x) && deptOf(x)?.name === d.name && (!pick || x.name.includes(pick))).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
                return ps.length > 0 && <div key={d.name}><h4>{d.name}</h4>
                  {!pick && <button onClick={() => { setPick(null); setDialog({ type: 'task', assignee: `team:${d.color}` }) }}><span data-notr className="av" style={{ background: d.color, color: d.ink }}>팀</span><b>{d.name} 전체</b><small>{ps.length}명 · 먼저 수락한 한 명이 맡아요</small></button>}
                  {ps.map((x) => <button key={x.id} onClick={() => { setPick(null); setDialog({ type: 'task', assignee: x.id }) }}><Avatar p={x} /><b>{x.name}</b><small>{d.name}</small></button>)}
                </div>
              })}
            </div>
            <button className="cl" onClick={() => setPick(null)}>닫기</button>
          </div>
        </div>
      )}
    </>
  )
}

function More({ me, profiles, rooms, isAdmin, pwReqs, signups = 0, isManager, update, theme, toggleTheme, online, onlineDev, setDialog, onDm, duties, setTab, events, cats }) {
  const absent = useAbsent(events, cats, profiles)
  const lang = useLang()
  const [ver, setVer] = useState('')
  const [navApp, setNavApp] = useState(navAppName)
  const [trips, setTrips] = useState(false)
  const [nat, setNat] = useState(0)
  const [checking, setChecking] = useState('')
  const [notif, setNotif] = useState(null)
  const [who, setWho] = useState(null) // 누른 사람: 업무 지시 / 1:1 대화
  const [req, setReq] = useState(null) // 업데이트 요청 글
  const [phone, setPhone] = useState(false)
  const [inviting, setInviting] = useState(false)
  // PC 상단 막대와 같은 방식: '업데이트 요구사항' 전체방에 "[업데이트 요청] ..." 으로 남긴다
  const sendRequest = async () => {
    const text = req?.trim()
    if (!text) return
    setReq(null)
    let room = rooms.find((r) => r.name === REQUEST_ROOM && r.type === 'open')
    if (!room) {
      const { data, error } = await supabase.from('rooms')
        .insert({ name: REQUEST_ROOM, type: 'open', description: '큐엠톡 개선 요청을 남겨 주세요', created_by: me.id }).select().single()
      if (error) return setChecking('요청을 보내지 못했어요: ' + error.message)
      room = data
    }
    const { error } = await supabase.from('messages').insert({ room_id: room.id, user_id: me.id, body: `[업데이트 요청] ${text}` })
    setChecking(error ? '요청을 보내지 못했어요: ' + error.message : '요청을 보냈어요. 정리해서 반영할게요.')
  }
  useEffect(() => { appVersion().then(setVer); nativeLevel().then(setNat); }, [])
  const [webNotif, setWebNotif] = useState(webNotifyState)
  // 알림 스위치: 이 휴대폰의 알림을 앱 안에서 켜고 끈다. 휴대폰 설정에서 막혀 있으면 앱이 풀 수 없어 어디서 켜는지 알려 준다
  const off = useNotifyOff()
  const left = usePushLeft() // 껐지만 서버에 아직 못 알렸다
  const [flipping, setFlipping] = useState(false)
  useEffect(() => {
    if (!isNative || off) return
    const look = () => askNotifyPermission().then(setNotif)
    look()
    window.addEventListener('qm-active', look) // 휴대폰 설정에서 바꾸고 돌아왔을 때
    return () => window.removeEventListener('qm-active', look)
  }, [off])
  const allowed = isNative ? notif !== false : webNotif === 'granted'
  const bellOn = !off && allowed
  const flipBell = async () => {
    const turnOff = bellOn
    setFlipping(true)
    await setNotifyOff(turnOff)
    setFlipping(false)
    if (turnOff) return
    if (isNative) setNotif(await askNotifyPermission())
    else setWebNotif(await askWebNotify())
  }
  const bellText = off ? (left && !flipping ? '꺼짐 · 인터넷이 끊겨 있어요. 다시 연결될 때까지는 앱을 닫으면 알림이 올 수 있어요' : '꺼짐 · 이 휴대폰에는 메시지·업무·일정 알림이 오지 않아요')
    : allowed ? (isNative ? '켜짐 · 앱을 꺼 두어도 새 메시지를 알려줘요' : '켜짐 · 앱을 내려놓은 직후 새 메시지를 알려줘요')
      : !isNative && webNotif === 'default' ? '눌러서 알림 켜기'
        : isIOS ? '휴대폰에서 막혀 있어요 · 아이폰 설정 > 알림 > 큐엠톡에서 켜 주세요' : '휴대폰에서 막혀 있어요 · 휴대폰 설정 > 앱 > 큐엠톡 > 알림에서 켜 주세요'
  const my = profiles[me.id]
  const people = Object.values(profiles).filter((x) => x.id !== me.id && online?.has(x.id) && deptOf(x) && isPerson(x)).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const check = async () => {
    if (isIOSApp) return setChecking('앱스토어에서 자동으로 업데이트돼요')
    setChecking('확인 중…')
    if (isWebApp) {
      const n = await checkWebUpdate()
      if (n == null) return setChecking('확인하지 못했어요. 인터넷 연결을 확인해 주세요.')
      if (n) { setChecking('새 화면으로 바꾸는 중…'); return location.reload() }
      return setChecking('최신 버전이에요.')
    }
    if (canAutoUpdate) {
      const r = await autoUpdate({ onApk: () => installApk() }).catch((e) => e)
      if (r instanceof Error) return setChecking(r.message)
      if (r === 'ui') { setChecking('새 화면으로 바꾸는 중…'); return applyUi() }
      if (r === 'apk') return setChecking('새 버전을 받는 중이에요. 설치 창이 뜨면 설치를 눌러 주세요.')
      return setChecking('최신 버전이에요.')
    }
    const next = await latestVersion()
    if (!next) return setChecking('확인하지 못했어요. 인터넷 연결을 확인해 주세요.')
    if (newer(next, ver)) { setChecking(''); openUrl(APK_URL) } else setChecking('최신 버전이에요.')
  }
  return (
    <>
      <Top title="더보기" />
      <div className="scroll">
        <button className="mprof" onClick={() => setDialog({ type: 'profile' })}>
          <Avatar p={my} online />
          <div><b>{my?.name ?? ''}{isAdmin && <AdminTag />}</b><small>{deptOf(my)?.name ?? ''} · 눌러서 사진·비밀번호 바꾸기</small></div>
          <img src={mark} alt="QM" />
        </button>
        <h2 className="gh">출근 안 함 {absent.now.length}명<button onClick={() => setDialog({ type: 'event', date: today(), draft: { kind: '월차' } })}>+ 월차·반차 등록</button></h2>
        {absent.now.length + absent.later.length > 0 ? <div className="onl absent">
          {[...absent.now, ...absent.later].map((x) => (
            <button key={x.id} className={absent.later.includes(x) ? 'later' : ''} onClick={() => x.id !== me.id && setWho(x.p)} aria-label={`${x.p.name} ${x.label}`}>
              <Avatar p={x.p} /><span>{x.p.name}</span><small>{x.label}</small>
            </button>
          ))}
        </div> : <p className="empty">오늘 등록된 사람이 없어요</p>}
        {people.length > 0 && <>
          <h2 className="gh">접속 중 {people.length}명</h2>
          <div className="onl">
            {people.map((x) => (
              <button key={x.id} onClick={() => setWho(x)} {...personPress(x.id)} aria-label={`${x.name}님에게 업무 지시 또는 1:1 대화`}>
                <Avatar p={x} online /><span>{x.name}</span><DevTag d={onlineDev?.[x.id]} />
              </button>
            ))}
          </div>
        </>}
        <div className="menu-l">
          {update && <button className="hl" onClick={() => (update.apk ? installApk() : openUrl(APK_URL))}>새 버전 설치하기<small>{update.apk ? '앱이 직접 받아서 설치 창을 띄워요' : `지금 ${update.cur} → ${update.next}`}</small></button>}
          {isNative && <button onClick={() => { const cur = (localStorage.getItem('qm-nav') || '').replace(/"/g, ''); const i = NAV_APPS.findIndex((x) => x.id === cur); const nx = NAV_APPS[(i + 1) % NAV_APPS.length]; localStorage.setItem('qm-nav', JSON.stringify(nx.id)); setNavApp(nx.name) }}>길안내 앱<small>{navApp || 'T맵'} · 현장가기·복귀하기는 마지막에 쓴 앱으로 열려요</small></button>}
          <button onClick={() => { showTips(); setTab('chat') }}>꿀팁 다시 보기<small>채팅 화면 위에 흐르는 꿀팁을 다시 켜요 (×로 닫으면 앱을 다시 켤 때 또 떠요)</small></button>
          <button onClick={() => setTrips(true)}>출장 일지<small>현장가기·복귀하기 기록{isManager ? ' · 전체 직원 보기' : ''}</small></button>
          <button onClick={() => openUrl(MEAS_URL)}>계측프로그램 열기<small>회사 계측 프로그램을 브라우저로 열어요</small></button>
          {(isNative || webNotif) && <button className="swrow" role="switch" aria-checked={bellOn} onClick={flipBell}>
            <span>알림<small>{bellText}</small></span><i className="swt" aria-hidden />
          </button>}
          <button className="tg" onClick={toggleTheme}>{theme === 'light' ? <SunIcon /> : <MoonIcon />}화면 모드<small>{{ gray: '짙은 회색', light: '밝은 화면', dark: '어두운 화면' }[theme] || theme} · 눌러서 바꾸기</small></button>
          <button className="tg" data-notr onClick={() => setMyLang(lang === 'zh' ? 'ko' : 'zh')}>화면 언어 · 语言<small>{lang === 'zh' ? '中文 · 화면 글자와 채팅을 중국어로 번역해요 · 눌러서 한국어로' : '한국어 · 눌러서 中文(중국어)으로'}</small></button>
          {isAdmin && <button className="hl" onClick={() => setDialog({ type: 'admin' })}>가입자 관리<small>{signups > 0 ? `가입 승인 요청 ${signups}건 · ` : ''}{pwReqs > 0 ? `비밀번호 찾기 요청 ${pwReqs}건 · ` : ''}관리자 · 가입자 목록, 부서·전화번호 변경, 비밀번호 초기화, 정지</small></button>}
          {duties && <button className={duties.some((t) => dutyOn(t, today()) === me.id) ? 'hl' : ''} onClick={() => setDialog({ type: 'duty' })}>당번 (커피·재활용 등)<small>{duties.length ? duties.map((t) => { const id = dutyOn(t, today()); return `${t.emoji} ${t.name} ${id ? (id === me.id ? '나' : profiles[id]?.name ?? '') : '-'}` }).join(' · ') : '아직 정한 당번이 없어요'}</small></button>}
          <button onClick={() => setPhone(true)}>내 전화번호<small>{phoneOf(my) || '넣어 두면 동료가 내 프로필을 길게 눌러 바로 전화할 수 있어요'}</small></button>
          <button onClick={() => setReq('')}>업데이트 요청하기<small>바꾸고 싶은 점, 있었으면 하는 기능을 보내 주세요</small></button>
          {isAndroid && <button onClick={async () => { if (!(await widget.pin())) alert('홈 화면을 길게 누르고 위젯 > 큐엠톡 에서 추가해 주세요.') }}>홈 화면에 일정 위젯 추가<small>일정, 날씨, 내 업무를 홈 화면에서 바로 봐요. 길게 눌러 크기 조절</small></button>}
          <button onClick={check}>업데이트 확인<small>버전 {ver}{nat ? ` (앱 ${nat})` : ''}{__UI_BUILD__ ? `.${String(__UI_BUILD__).slice(-5)}` : ''}{canAutoUpdate ? ' · 자동 업데이트 켜짐' : ''}{checking && ` · ${checking}`}</small></button>
          {isIOS && isWebApp && !webNotif && <div className="it">알림<small>{isStandalone ? 'iOS 16.4 이상에서 알림을 받을 수 있어요' : '홈 화면에 추가한 큐엠톡에서 알림을 켤 수 있어요'}</small></div>}
          <button onClick={() => setInviting(true)}>동료에게 설치 링크 보내기<small>PC용·안드로이드·아이폰 중 골라서 보내요</small></button>
          <button className="out" onClick={() => unregisterPush(supabase).finally(() => supabase.auth.signOut())}>로그아웃</button>
        </div>
      </div>
      {inviting && <InstallShare onClose={() => setInviting(false)} />}
      {phone && <PhoneSheet me={me} profile={my} onClose={() => setPhone(false)} />}
      {trips && <TripLog me={me} profiles={profiles} isManager={isManager} onClose={() => setTrips(false)} />}
      {req != null && (
        <div className="sheet-bg" onClick={() => setReq(null)}>
          <form className="sheet req" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); sendRequest() }}>
            <b>업데이트 요청하기</b>
            <textarea className="f" rows={5} autoFocus maxLength={1000} value={req} onChange={(e) => setReq(e.target.value)} placeholder="예: 캘린더에서 현장별로 색을 따로 보고 싶어요" />
            <div className="acts"><button type="button" className="btn ghost" onClick={() => setReq(null)}>취소</button><button className="btn" disabled={!req.trim()}>보내기</button></div>
          </form>
        </div>
      )}
      {who && (
        <div className="sheet-bg" onClick={() => setWho(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sh-h"><Avatar p={who} online /><b>{who.name}</b><small>{deptOf(who)?.name}</small></div>
            {phoneOf(who) && <button onClick={() => { openUrl('tel:' + phoneOf(who).replace(/[^\d+]/g, '')); setWho(null) }}>전화 걸기 · {phoneOf(who)}</button>}
            <button onClick={() => { setDialog({ type: 'task', assignee: who.id }); setWho(null) }}>업무 지시하기</button>
            <button onClick={() => { onDm(who.id); setWho(null) }}>1:1 대화</button>
            <button onClick={() => { setDialog({ type: 'call', to: who.id }); setWho(null) }}>부르기 (사장실·회의실로 오라고 알리기)</button>
            <button onClick={() => setWho(null)}>닫기</button>
          </div>
        </div>
      )}
    </>
  )
}
