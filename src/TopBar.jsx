import { autoType } from './keypad.js'
import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { desktop } from './util.js'
import { useTheme } from './theme.js'
import { Modal } from './Dialogs.jsx'
import InstallShare from './InstallShare.jsx'
import { WEB_URL, setNotifyOff } from './platform.js'
import { useNotifyOff } from './useNotifyOff.js'
import { SunIcon, MoonIcon, DesktopIcon, SparkIcon, CameraIcon, BellIcon } from './Icons.jsx'
import { usePhotoRecv, PhotoRecvDialog } from './PhotoRecv.jsx'
import { LangPick } from './ProfileDialog.jsx'
import { SplitButton } from './SplitView.jsx'
import { MeasButton } from './Meas.jsx'

export const REQUEST_ROOM = '업데이트 요구사항'
// 회사 계측 프로그램 (시놀로지)
export const MEAS_URL = 'https://qms.synology.me/login'

const GearIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></svg>

// 창 맨 위 얇은 막대: 계측프로그램, 현장 데이터, 창, 채팅 나누기, 화면 모드, [설정](업데이트·사진 받기·요청·바로가기·계정·언어)
export default function TopBar({ me, rooms, version, msgs = {}, reactions = {}, profiles = {}, loadMsgs, onReact, isManager, onProfile }) {
  const [theme, , setTheme] = useTheme()
  const [toast, setToast] = useState('')
  const [asking, setAsking] = useState(false)
  const reqRoom = rooms.find((r) => r.name === REQUEST_ROOM && r.type === 'open')
  useEffect(() => { if (asking && reqRoom) loadMsgs?.(reqRoom.id) }, [asking, reqRoom?.id]) // eslint-disable-line
  const say = (t) => { setToast(t); setTimeout(() => setToast(''), 3500) }

  // [업데이트] 버튼: 누르면 바로 최신 버전으로
  const [up, setUp] = useState('')
  useEffect(() => desktop?.onUpdate?.((d) => {
    if (d.state === 'downloading' && d.percent != null) setUp(`받는 중 ${d.percent}%`)
    if (d.state === 'ready') setUp('설치하는 중…')
  }), [])
  const updateNow = async () => {
    if (!desktop) return window.location.reload()
    setUp('확인 중…')
    if (!desktop.updateNow) { desktop.checkUpdate?.(); setUp(''); return say('새 버전을 받는 중이에요. 잠시 후 알아서 바뀌어요.') }
    const r = await desktop.updateNow()
    if (r.state === 'latest') { setUp(''); say(`이미 최신 버전이에요 (v${r.version || version})`) }
    else if (r.state === 'downloading') setUp('받는 중…')
    else if (r.state === 'installing') setUp('설치하는 중…')
    else if (r.state === 'error') { setUp(''); say(`업데이트를 받지 못했어요: ${r.message}. 잠시 후 다시 눌러 주세요.`) }
    else setUp('적용하는 중…')
  }

  // 새 버전이 나왔는지 5분마다 확인해서, 있으면 [업데이트] 버튼을 노랗게 켠다 (쓰는 중이면 자동 적용이 미뤄지므로)
  const [latest, setLatest] = useState('')
  useEffect(() => {
    if (!desktop || !version) return
    const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false }
    const check = () => fetch(`${WEB_URL}version.json?t=${Date.now()}`, { cache: 'no-store' }) // 깃허브 API 는 횟수 제한이 있어 휴대폰 업데이트 몫을 뺏는다
      .then((r) => (r.ok ? r.json() : null)).then((j) => { const v = j?.version; setLatest(v && newer(v, version) ? v : '') }).catch(() => {})
    const t0 = setTimeout(check, 20000)
    const t = setInterval(check, 5 * 60000)
    return () => { clearTimeout(t0); clearInterval(t) }
  }, [version])
  // 새 버전이 있으면, 다른 창을 보다가(20초 이상) 큐엠톡으로 돌아오는 순간 바로 적용한다.
  // 쓰던 글이 있거나 창(대화상자)이 열려 있으면 건드리지 않는다
  const latestRef = useRef('')
  latestRef.current = latest
  useEffect(() => {
    if (!desktop?.updateNow) return
    let awaySince = document.hasFocus() ? 0 : Date.now()
    const away = () => { if (!awaySince) awaySince = Date.now() }
    const back = () => {
      if (document.visibilityState !== 'visible') return away()
      const was = awaySince; awaySince = 0
      if (!latestRef.current || !was || Date.now() - was < 20000) return
      if (document.querySelector('dialog[open]')) return
      if ([...document.querySelectorAll('textarea, input[type=text]')].some((el) => el.value.trim())) return
      setUp('새 버전으로 바꾸는 중…')
      // 웹이 먼저 올라가고 PC 파일은 몇 분 뒤에 올라올 수 있다. 그때는 표시를 지우고 다음에 다시 한다
      desktop.updateNow().then((r) => { if (r?.state === 'latest' || r?.state === 'error') setUp('') }).catch(() => setUp(''))
    }
    window.addEventListener('blur', away)
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => { window.removeEventListener('blur', away); window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  }, [])

  const shortcut = async () => say((await desktop.createShortcut()).message)

  // [설정] 톱니바퀴 메뉴
  const [menu, setMenu] = useState(false)
  const off = useNotifyOff()
  const [inviting, setInviting] = useState(false)
  const [photoOpen, setPhotoOpen] = useState(false)
  const photo = usePhotoRecv({ isManager, me })
  useEffect(() => {
    if (!menu) return
    const off = () => setMenu(false)
    const esc = (e) => e.key === 'Escape' && off()
    window.addEventListener('click', off); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('click', off); window.removeEventListener('keydown', esc) }
  }, [menu])

  // 요청은 "업데이트 요구사항" 전체방에 "[업데이트 요청] ..." 메시지로 남긴다 (없으면 방을 만든다)
  const sendRequest = async (text) => {
    let room = rooms.find((r) => r.name === REQUEST_ROOM && r.type === 'open')
    if (!room) {
      const { data, error } = await supabase.from('rooms')
        .insert({ name: REQUEST_ROOM, type: 'open', description: '큐엠톡 개선 요청을 남겨 주세요', created_by: me.id }).select().single()
      if (error) { say('요청을 보내지 못했어요: ' + error.message); return error.message }
      room = data
    }
    const { error } = await supabase.from('messages').insert({ room_id: room.id, user_id: me.id, body: `[업데이트 요청] ${text}` })
    say(error ? '요청을 보내지 못했어요: ' + error.message : '요청을 보냈어요. 정리해서 반영할게요.')
    loadMsgs?.(room.id)
    return error ? error.message : null
  }

  return (
    <div className={`topbar ${desktop?.frameless ? 'frameless' : ''}`} onDoubleClick={(e) => e.target === e.currentTarget && e.preventDefault()}>
      <span className="tb-brand">큐엠톡{version && ` v${version}`}</span>
      {toast && <span className="tb-toast" role="status">{toast}</span>}
      <span className="sp" />
      <a className="tb tb-meas" href={MEAS_URL} target="_blank" rel="noreferrer" title="회사 계측 프로그램을 브라우저로 열어요">
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M3 15l4-5 3 3 4-6 3 4" /><path d="M3 3v14h14" /></svg>계측프로그램 열기
      </a>
      <MeasButton me={me} top />
      <WindowButton />
      <SplitButton />
      <span className="tbwrap">
        <button className={`tb ${(latest || up) ? 'tb-new' : ''}`} onClick={(e) => { e.stopPropagation(); setMenu((x) => !x) }}
          title={latest ? `새 버전 v${latest}이 나왔어요. 설정에서 받을 수 있어요` : '업데이트, 사진 받기, 화면 색, 계정·언어 설정'} aria-expanded={menu}>
          <GearIcon />{up || (latest ? '새 버전' : '설정')}
        </button>
        {menu && (
          <div className="winmenu setmenu" onClick={(e) => e.stopPropagation()}>
            <button className={`mi ${latest && !up ? 'hot' : ''}`} onClick={updateNow} disabled={!!up}>
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3v4h-4" /></svg>
              <span>{up || (latest ? `새 버전 v${latest} 받기` : '업데이트')}</span><small>{version && `지금 v${version}`}</small>
            </button>
            {photo && (
              <button className={`mi ${photo.on ? 'on' : ''}`} onClick={() => { setMenu(false); setPhotoOpen(true) }} title="휴대폰에서 찍은 현장 사진을 이 PC 폴더로 받아요">
                <CameraIcon /><span>{photo.label}</span><small>{photo.state}</small>
              </button>
            )}
            <button className="mi" onClick={() => { setMenu(false); setAsking(true) }}><SparkIcon /><span>업데이트 요청하기</span></button>
            {desktop?.createShortcut && <button className="mi" onClick={() => { setMenu(false); shortcut() }}><DesktopIcon /><span>바탕화면 바로가기</span></button>}
            <button className="mi" onClick={() => { setMenu(false); setInviting(true) }} title="PC용·휴대폰 앱 중 골라서 설치 링크를 보내요">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M8.5 11.5l3-3M7 9l-1.5 1.5a2.8 2.8 0 0 0 4 4L11 13M13 11l1.5-1.5a2.8 2.8 0 0 0-4-4L9 7" /></svg>
              <span>동료에게 설치 링크 보내기</span><small>PC·휴대폰</small>
            </button>
            {onProfile && (
              <button className="mi" onClick={() => { setMenu(false); onProfile() }}>
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><circle cx="10" cy="7" r="3.2" /><path d="M3.5 17c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" /></svg>
                <span>계정 설정</span><small>사진·전화번호</small>
              </button>
            )}
            <button className={`mi ${off ? '' : 'on'}`} role="switch" aria-checked={!off} onClick={() => setNotifyOff(!off)} title="이 PC에서 새 메시지·업무·일정 알림 팝업과 소리를 켜고 꺼요">
              <BellIcon off={off} /><span>이 PC 알림</span><small>{off ? '꺼짐' : '켜짐'}</small><i className="swt" aria-hidden />
            </button>
            <div className="msep" />
            <div className="langpick themepick">
              <span>화면 색</span>
              <div className="seg2">
                {[['gray', '회색', <MoonIcon key="i" />], ['light', '밝게', <SunIcon key="i" />], ['dark', '어둡게', <MoonIcon key="i" />]].map(([v, n, ic]) => (
                  <button type="button" key={v} className={theme === v ? 'on' : ''} onClick={() => setTheme(v)}>{ic}{n}</button>
                ))}
              </div>
            </div>
            <LangPick />
          </div>
        )}
      </span>
      {inviting && <InstallShare onClose={() => setInviting(false)} />}
      {photoOpen && <PhotoRecvDialog isManager={isManager} onClose={() => setPhotoOpen(false)} />}
      {asking && <RequestDialog onClose={() => setAsking(false)} onSend={sendRequest} room={reqRoom} msgs={reqRoom ? msgs[reqRoom.id] : null}
        reactions={reactions} profiles={profiles} me={me} isManager={isManager} onReact={onReact} />}
    </div>
  )
}

// 요청 상태: 경영지원부가 반응으로 표시한다 (🔧 진행 중, ✅ 완료, ⏸ 보류, 없으면 접수)
const STATUS = [['🔧', '진행 중'], ['✅', '완료'], ['⏸', '보류']]
const PREFIX = '[업데이트 요청] '
function RequestDialog({ onClose, onSend, msgs, reactions, profiles, me, isManager, onReact }) {
  const [text, setText] = useState('')
  const [sent, setSent] = useState('') // 보낸 결과 (창 안에 보여 준다)
  const [busy, setBusy] = useState(false)
  // 보내고 나서도 창은 열려 있고, 바로 다음 요청을 또 쓸 수 있다
  const submit = () => {
    const v = text.trim()
    if (!v || busy) return false
    setBusy(true); setSent('')
    Promise.resolve(onSend(v)).then((err) => {
      setBusy(false)
      if (err) setSent('보내지 못했어요: ' + err)
      else { setText(''); setSent('보냈어요. 아래 목록 맨 위에 올라갔어요. 다른 요청도 이어서 보낼 수 있어요.'); if (autoType) document.getElementById('req-text')?.focus() }
    })
    return false
  }
  const all = (msgs || []).filter((m) => m.body?.startsWith(PREFIX)).slice().reverse()
  // 여러 표시가 있으면 완료 → 보류 → 진행 중 순으로 본다 (완료가 마지막 단계)
  const statusOf = (m) => [STATUS[1], STATUS[2], STATUS[0]].find(([e]) => (reactions[m.id] || []).some((r) => r.emoji === e)) || [null, '접수']
  // 완료된 요청은 목록에서 뺀다 (필요하면 '완료 N건 보기'로 펼친다)
  const [showDone, setShowDone] = useState(false)
  const doneCount = all.filter((m) => statusOf(m)[1] === '완료').length
  const list = showDone ? all : all.filter((m) => statusOf(m)[1] !== '완료')
  // 마우스 휠로 목록이 안 내려가는 경우가 있어 직접 스크롤한다
  const listRef = useRef(null)
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const h = (e) => {
      if (el.scrollHeight <= el.clientHeight) return
      e.preventDefault()
      el.scrollTop += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY
    }
    el.addEventListener('wheel', h, { passive: false })
    return () => el.removeEventListener('wheel', h)
  }, [])
  const setStatus = (m, e) => {
    for (const [x] of STATUS) if (x !== e && (reactions[m.id] || []).some((r) => r.emoji === x && r.user_id === me.id)) onReact(m.id, x)
    if (!(reactions[m.id] || []).some((r) => r.emoji === e && r.user_id === me.id)) onReact(m.id, e)
  }
  return (
    <Modal wide title="업데이트 요청하기" ok="보내기" onClose={onClose} onSubmit={submit}>
      <p className="muted small" style={{ margin: 0 }}>바꾸고 싶은 점, 불편한 점, 새로 있었으면 하는 기능을 적어 주세요. 모아서 정리한 뒤 업데이트에 반영해요.</p>
      <textarea id="req-text" className="f" rows={4} autoFocus={autoType} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)}
        placeholder="예: 캘린더에서 현장별로 색을 따로 보고 싶어요" />
      {sent && <p className={sent.startsWith('보내지') ? 'note' : 'muted small'} style={{ margin: 0 }} role="status">{sent.startsWith('보내지') ? '' : '✓ '}{sent}</p>}
      <div className="reqs-h">
        <span className="lbl">{showDone ? `지금까지 들어온 요청 ${list.length}건` : `처리 중인 요청 ${list.length}건`}</span>
        {doneCount > 0 && <button type="button" className="linkbtn small" onClick={() => setShowDone(!showDone)}>{showDone ? '완료된 건 숨기기' : `완료 ${doneCount}건 보기`}</button>}
      </div>
      <div className="reqs" ref={listRef}>
        {!list.length && <p className="muted small">{all.length ? '남은 요청이 없어요. 모두 완료됐어요.' : '아직 요청이 없어요.'}</p>}
        {list.map((m) => {
          const [, st] = statusOf(m)
          return (
            <div key={m.id} className="req">
              <span className={`rst s-${st}`}>{st}</span>
              <span className="rtx">{m.body.slice(PREFIX.length)}<small>{profiles[m.user_id]?.name ?? ''} · {new Date(m.created_at).toLocaleDateString('ko-KR')}</small></span>
              {isManager && <span className="rset">{STATUS.map(([e, n]) => <button type="button" key={e} className={st === n ? 'on' : ''} onClick={() => setStatus(m, e)}>{n}</button>)}</span>}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

// 창 설정 버튼: 맨 위 고정, 투명도(플로팅), 다른 창 볼 때만 흐리게. 창 종류마다(메인/따로 띄운 방) 기억한다
export function WindowButton({ storeKey = 'qm-window' }) {
  const [win, setWin] = useState(() => { try { return { opacity: 1, dim: false, pin: false, ...JSON.parse(localStorage.getItem(storeKey) || '{}') } } catch { return { opacity: 1, dim: false, pin: false } } })
  const [winMenu, setWinMenu] = useState(false)
  useEffect(() => { desktop?.setWindow?.(win); try { localStorage.setItem(storeKey, JSON.stringify(win)) } catch {} }, [win])
  useEffect(() => {
    if (!winMenu) return
    const off = () => setWinMenu(false)
    window.addEventListener('click', off)
    return () => window.removeEventListener('click', off)
  }, [winMenu])
  // 창 버튼(최소화·닫기) 색을 화면 모드에 맞춘다
  useEffect(() => {
    const apply = () => {
      const cs = getComputedStyle(document.documentElement)
      desktop?.setOverlay?.({ color: cs.getPropertyValue('--side').trim() || '#26282c', symbol: cs.getPropertyValue('--side-mute').trim() || '#d4d5d8' })
    }
    apply()
    const mo = new MutationObserver(apply)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => mo.disconnect()
  }, [])
  const patch = (o) => setWin((w) => ({ ...w, ...o }))

  if (!desktop?.setWindow) return null
  return (
        <span className="tbwrap">
          <button className={`tb ${win.pin || win.opacity < 1 ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); setWinMenu((x) => !x) }} title="맨 위에 고정, 투명하게">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M7 3h6l-1 5 3 3H5l3-3zM10 11v6" /></svg>{win.pin ? '고정됨' : '창'}
          </button>
          {winMenu && (
            <div className="winmenu" onClick={(e) => e.stopPropagation()}>
              <label className="wrow"><input type="checkbox" checked={win.pin} onChange={(e) => patch({ pin: e.target.checked })} />항상 맨 위에 고정</label>
              <div className="wl">투명도</div>
              <div className="seg">
                {[[1, '선명'], [0.9, '90%'], [0.8, '80%'], [0.65, '65%']].map(([v, n]) => (
                  <button key={v} className={win.opacity === v ? 'on' : ''} onClick={() => patch({ opacity: v })}>{n}</button>
                ))}
              </div>
              <label className="wrow"><input type="checkbox" checked={win.dim} disabled={win.opacity === 1} onChange={(e) => patch({ dim: e.target.checked })} />다른 창 볼 때만 흐리게</label>
            </div>
          )}
        </span>
      )
}
