// 공지방: 채팅이 아니라 공지 게시판. 공지 = 공지방의 메시지 (본문 첫 줄 = 제목, "[중요] " 로 시작하면 중요 공지)
// 읽음 확인 = message_reactions 의 '✔' (사람마다 한 번). 새 공지는 [읽음]을 누를 때까지 화면 위에 떠 있다.
import { useEffect, useMemo, useRef, useState } from 'react'
import { viewClick } from './viewer.js'
import Avatar from './Avatar.jsx'
import { MegaIcon, ClipIcon, TrashIcon } from './Icons.jsx'
import { fmt, hm, ds, desktop } from './util.js'
import { deptOf } from './config.js'
import { uploadFile, sizeText } from './files.js'
import { Thumb } from './Photo.jsx'
import { CaptureDialog } from './Media.jsx'

export const ACK = '✔'
export const NOTICE_SINCE = '2026-12-16T08:00:00Z' // 이 기능 이전의 채팅식 글은 확인 창을 띄우지 않는다
const IMP = '[중요] '

// 반복: 본문 마지막 줄 "⟳d" (매일) / "⟳w3" (매주 수요일, 0=일) + 선택 " ~2026-12-31" (끝나는 날)
const REP = /\n?⟳(d|w[0-6])(?: ~(\d{4}-\d{2}-\d{2}))?$/
export const WEEK = ['일', '월', '화', '수', '목', '금', '토']
export const REPEAT_HOUR = 9 // 반복 공지는 그날 오전 9시 이후 다시 뜬다
export function parseNotice(m) {
  let raw = m.body || ''
  const rm = raw.match(REP)
  if (rm) raw = raw.slice(0, rm.index)
  const [first = '', ...rest] = raw.split('\n')
  const important = first.startsWith(IMP)
  const repeat = rm ? (rm[1] === 'd' ? { every: 'day' } : { every: 'week', day: Number(rm[1][1]) }) : null
  if (repeat && rm[2]) repeat.until = rm[2]
  return { title: (important ? first.slice(IMP.length) : first) || m.file_name || '공지', body: rest.join('\n').trim(), important, repeat }
}
export const repeatText = (r) => (!r ? '' : (r.every === 'day' ? '매일' : `매주 ${WEEK[r.day]}요일`) + (r.until ? ` · ${r.until}까지` : ''))
export const repeatLine = (every, day, until) => (every === 'once' ? '' : `\n⟳${every === 'day' ? 'd' : 'w' + day}${until ? ' ~' + until : ''}`)

// 지금 확인해야 하는 회차: 한 번만 = '' , 반복 = 'YYYY-MM-DD', 끝났으면 null
export function currentOcc(m, now = new Date()) {
  const { repeat } = parseNotice(m)
  if (!repeat) return ''
  const made = ds(new Date(m.created_at))
  let d = new Date(now)
  if (ds(d) !== made && d.getHours() < REPEAT_HOUR) d.setDate(d.getDate() - 1)
  if (repeat.every === 'week') while (d.getDay() !== repeat.day && ds(d) > made) d.setDate(d.getDate() - 1)
  let occ = ds(d)
  if (occ < made || (repeat.every === 'week' && d.getDay() !== repeat.day)) occ = made // 첫 회차 = 올린 날
  if (repeat.until && occ > repeat.until) return null
  return occ
}
export const ackEmoji = (occ) => ACK + (occ || '')
// 이 기기에서 [읽음]을 누른 공지 회차("메시지id|회차")를 따로 기억한다.
// 서버의 읽음 기록을 늦게·덜 받아와도(업데이트로 새로 켜질 때 등) 이미 읽은 공지는 다시 띄우지 않는다
const ACKED = 'qm-acked-notices'
export function ackedHere() {
  try { return new Set(JSON.parse(localStorage.getItem(ACKED) || '[]')) } catch { return new Set() }
}
export function rememberAck(key) {
  try {
    const all = [...ackedHere()].filter((k) => k !== key)
    all.push(String(key))
    localStorage.setItem(ACKED, JSON.stringify(all.slice(-500)))
  } catch { /* 저장 못 해도 서버 기록으로 동작 */ }
}
export const noticeTime = (iso) => `${fmt(ds(new Date(iso)))} ${hm(iso)}`

// 내가 아직 [읽음]을 안 누른 공지 회차 (내가 쓴 것 제외). 각 항목에 _key = "id|회차"
// since = 내가 가입한 시각. 가입하기 전 공지는 공지방에서 볼 수 있지만 확인 창은 띄우지 않는다 (되풀이하는 공지는 띄운다)
export function pendingNotices(rooms, msgs, reactions, meId, since = '', now = new Date()) {
  const out = []
  const here = ackedHere()
  for (const r of rooms) {
    if (r.type !== 'notice') continue
    for (const m of msgs[r.id] || []) {
      if (m._c || m._pending || m.user_id === meId || m.created_at < NOTICE_SINCE) continue // _c: 기기에 저장해 둔 글(읽음 기록을 아직 안 받음)
      const occ = currentOcc(m, now)
      if (occ === null) continue
      if (occ === '' && since && Date.parse(m.created_at) < Date.parse(since)) continue
      if ((reactions[m.id] || []).some((x) => x.user_id === meId && x.emoji === ackEmoji(occ))) continue
      if (here.has(`${m.id}|${occ}`)) continue
      out.push({ ...m, _occ: occ, _key: `${m.id}|${occ}` })
    }
  }
  return out.sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export default function NoticeBoard({ hist, me, room, title, msgs, profiles, members, canPost, canManage, reactions, onMenu, onPanel, onSend, onDelete, onAck, onNudge, memberCount }) {
  const [t, setT] = useState('')
  const [b, setB] = useState('')
  const [imp, setImp] = useState(false)
  const [file, setFile] = useState(null)
  const [every, setEvery] = useState('once')
  const [wday, setWday] = useState(new Date().getDay())
  const [until, setUntil] = useState('')
  const [busy, setBusy] = useState(false)
  const [writing, setWriting] = useState(false)
  const [open, setOpen] = useState(null) // 확인 현황을 펼친 공지 id
  const [note, setNote] = useState('')
  const fileIn = useRef(null)
  const [cap, setCap] = useState(null) // PC 화면 캡처 원본 (자르기 창)
  const [drop, setDrop] = useState(false)
  // 캡처·사진 붙여넣기(Ctrl+V)와 끌어다 놓기: 공지 첨부로
  const named = (x) => {
    if (!x) return null
    if (x.name && x.name !== 'image.png') return x
    const d = new Date(), p = (n) => String(n).padStart(2, '0')
    return new File([x], `캡처-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${(x.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: x.type || 'image/png' })
  }
  const onPaste = (e) => { const x = [...(e.clipboardData?.files || [])][0]; if (x) { e.preventDefault(); setFile(named(x)) } }
  const capture = async () => {
    const url = await desktop?.captureScreen?.()
    if (url) setCap(url); else flash('화면을 캡처하지 못했어요.')
  }
  const preview = useMemo(() => (file && file.type?.startsWith('image/') ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])
  const flash = (x) => { setNote(x); setTimeout(() => setNote(''), 2500) }

  const staff = members.filter((x) => deptOf(profiles[x.user_id]))
  const list = [...(msgs || [])].reverse()
  const acked = (m) => { const o = currentOcc(m) ?? ''; return (reactions[m.id] || []).filter((x) => x.emoji === ackEmoji(o)).map((x) => x.user_id) }

  const post = async () => {
    if (!t.trim() && !file) return
    setBusy(true)
    try {
      const f = file ? await uploadFile(file, me.id) : {}
      await onSend({ body: (imp ? IMP : '') + t.trim() + (b.trim() ? '\n' + b.trim() : '') + repeatLine(every, wday, until), ...f })
      setT(''); setB(''); setImp(false); setFile(null); setWriting(false); setEvery('once'); setUntil('')
    } catch (e) { flash('올리지 못했어요: ' + (e.message || e)) }
    setBusy(false)
  }

  // 찾은 공지로 건너뛰기
  const target = hist?.target
  useEffect(() => {
    if (target?.rid !== room.id) return
    const el = document.getElementById('nc' + target.id)
    if (!el) return
    el.scrollIntoView({ block: 'center' })
    el.classList.add('hl'); setTimeout(() => el.classList.remove('hl'), 2000)
    hist.landed(target.n)
  }, [target, msgs]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => hist?.close(room.id), [room.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return
    const off = () => setOpen(null)
    window.addEventListener('click', off)
    return () => window.removeEventListener('click', off)
  }, [open])

  return (
    <section className="chat board">
      <header>
        <button className="menu" aria-label="메뉴 열기" onClick={onMenu}>
          <svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" /></svg>
        </button>
        <div className="ttl">
          <h1><MegaIcon />{title}</h1>
          <p>공지 게시판{room.description ? ` · ${room.description}` : ''}</p>
        </div>
        <div className="hacts">
          {canPost && !writing && <button className="btn" onClick={() => setWriting(true)}>공지 쓰기</button>}
          <button className="ib wide" onClick={onPanel} aria-label="멤버와 방 설정" title="멤버와 방 설정"><span>{memberCount}명</span></button>
        </div>
      </header>
      {note && <div className="toast" role="status">{note}</div>}
      {cap && <CaptureDialog src={cap} onClose={() => setCap(null)} onSend={(x) => { setFile(named(x)); setCap(null) }} />}
      <div className="boardlist">
        {writing && (
          <div className={`ncard compose ${drop ? 'drop' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrop(true) }} onDragLeave={() => setDrop(false)}
            onDrop={(e) => { e.preventDefault(); setDrop(false); const x = e.dataTransfer.files?.[0]; if (x) setFile(named(x)) }}>
            <input className="f" autoFocus maxLength={80} placeholder="공지 제목" value={t} onChange={(e) => setT(e.target.value)} onPaste={onPaste} />
            <textarea className="f" rows={6} maxLength={3000} placeholder={desktop ? '공지 내용 (캡처한 화면은 Ctrl+V로 붙여 넣거나 끌어다 놓으면 같이 올라가요)' : '공지 내용 (사진·캡처는 클립 버튼이나 길게 눌러 붙여넣기)'} value={b} onChange={(e) => setB(e.target.value)} onPaste={onPaste} />
            {preview && <div className="nprev"><img src={preview} alt="" /><button type="button" className="link" onClick={() => setFile(null)}>사진 빼기</button></div>}
            <div className="nrow">
              <label className="inline"><input type="checkbox" checked={imp} onChange={(e) => setImp(e.target.checked)} /> 중요 공지</label>
              <button className="ib" type="button" onClick={() => fileIn.current?.click()} title="사진·파일 첨부"><ClipIcon /></button>
              {desktop?.captureScreen && <button className="ib" type="button" onClick={capture} title="화면 캡처해서 넣기">
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 7V4h3M14 4h3v3M17 13v3h-3M6 16H3v-3M8 10h4M10 8v4" /></svg>
              </button>}
              {file && <span className="muted small">{file.name} ({sizeText(file.size)}) <button className="link" onClick={() => setFile(null)}>빼기</button></span>}
              <input ref={fileIn} type="file" hidden onChange={(e) => { setFile(e.target.files?.[0] || null); e.target.value = '' }} />
              <span className="sp" style={{ flex: 1 }} />
              <button className="btn ghost" onClick={() => setWriting(false)}>취소</button>
              <button className="btn" disabled={busy || (!t.trim() && !file)} onClick={post}>{busy ? '올리는 중…' : '공지 올리기'}</button>
            </div>
            <div className="nrow">
              <span className="lbl" style={{ margin: 0 }}>다시 띄우기</span>
              <div className="chips">
                {[['once', '한 번만'], ['day', '매일'], ['week', '매주']].map(([k, n]) => <button type="button" key={k} className={`chip ${every === k ? 'on' : ''}`} onClick={() => setEvery(k)}>{n}</button>)}
              </div>
              {every === 'week' && <div className="chips">{WEEK.map((w, i) => <button type="button" key={i} className={`chip ${wday === i ? 'on' : ''}`} onClick={() => setWday(i)}>{w}</button>)}</div>}
              {every !== 'once' && <label className="inline">끝나는 날 <input className="f" type="date" value={until} min={ds(new Date())} onChange={(e) => setUntil(e.target.value)} style={{ width: 160 }} /></label>}
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              {every === 'once' ? '올리면 모든 직원 화면에 공지 창이 떠서 [읽음]을 누를 때까지 남아 있어요.'
                : `${every === 'day' ? '매일' : `매주 ${WEEK[wday]}요일`} 오전 ${REPEAT_HOUR}시에 공지 창이 다시 떠요. 그때마다 [읽음]을 눌러야 해요.${until ? '' : ' 끝나는 날을 비우면 계속 반복돼요.'}`}
            </p>
          </div>
        )}
        {!list.length && !writing && <p className="center muted">아직 공지가 없어요.</p>}
        {hist?.down(room.id) && <button type="button" className="histbtn" onClick={() => hist.close(room.id)}>최근 공지로</button>}
        {list.map((m) => {
          const n = parseNotice(m)
          const p = profiles[m.user_id]
          const ok = acked(m)
          const legacy = m.created_at < NOTICE_SINCE
          const targets = staff.filter((x) => x.user_id !== m.user_id).map((x) => x.user_id)
          const unread = targets.filter((u) => !ok.includes(u))
          const mine = m.user_id === me.id
          const iAcked = ok.includes(me.id)
          const isImg = m.file_url && m.file_type?.startsWith('image/')
          return (
            <article key={m.id} id={'nc' + m.id} className={`ncard ${n.important ? 'imp' : ''} ${!mine && !iAcked && !legacy ? 'new' : ''}`}>
              <div className="nh">
                {n.important && <em className="tag-urgent">중요</em>}
                <h3>{n.title}</h3>
                {n.repeat && <span className="st wait" style={{ marginLeft: 8 }}>{repeatText(n.repeat)}</span>}
              </div>
              <div className="nmeta"><Avatar p={p} small /><b>{p?.name ?? '알 수 없음'}</b>{deptOf(p) && <span>{deptOf(p).name}</span>}<span>{noticeTime(m.created_at)}</span></div>
              {n.body && <p className="nbody">{n.body}</p>}
              {m.file_url && (isImg
                ? <a href={m.file_url} target="_blank" rel="noreferrer"><Thumb className="nimg" url={m.file_url} alt={m.file_name} /></a>
                : <a className="file" href={m.file_url} target="_blank" rel="noreferrer" onClick={viewClick(m.file_url, m.file_name)}><ClipIcon />{m.file_name} <small>{sizeText(m.file_size)}</small></a>)}
              <div className="nfoot" onClick={(e) => e.stopPropagation()}>
                {!legacy && <button className="rd" onClick={() => setOpen(open === m.id ? null : m.id)}>{n.repeat && currentOcc(m) ? `${currentOcc(m).slice(5).replace('-', '/')} 회차 ` : ''}확인 {ok.filter((u) => targets.includes(u)).length}/{targets.length}명</button>}
                <span style={{ flex: 1 }} />
                {!mine && !legacy && (iAcked ? <span className="muted small">읽음 확인함</span> : currentOcc(m) !== null && <button className="btn" onClick={() => onAck(`${m.id}|${currentOcc(m)}`)}>읽음</button>)}
                {(mine || canManage) && <button className="ib xs" title="공지 삭제" aria-label="공지 삭제" onClick={() => onDelete(m.id)}><TrashIcon /></button>}
                {open === m.id && (
                  <div className="readers">
                    <div className="rh">아직 안 읽음 {unread.length}명</div>
                    <div className="rl">{unread.map((u) => <span key={u} className="who un"><Avatar p={profiles[u]} small />{profiles[u]?.name}</span>)}</div>
                    {targets.length - unread.length > 0 && <>
                      <div className="rh">읽음 {targets.length - unread.length}명</div>
                      <div className="rl">{targets.filter((u) => ok.includes(u)).map((u) => <span key={u} className="who"><Avatar p={profiles[u]} small />{profiles[u]?.name}</span>)}</div>
                    </>}
                    {unread.length > 0 && onNudge && <button className="btn" onClick={() => { onNudge(unread, m); setOpen(null); flash('안 읽은 사람들에게 다시 알렸어요.') }}>안 읽은 {unread.length}명에게 다시 알리기</button>}
                  </div>
                )}
              </div>
            </article>
          )
        })}
        {hist?.up(room.id) && <button type="button" className="histbtn" disabled={hist.busy === 'up'} onClick={() => hist.loadOlder(room.id)}>{hist.busy === 'up' ? '불러오는 중…' : '지난 공지 더 보기'}</button>}
      </div>
    </section>
  )
}

// 데스크톱 프로그램이 아닐 때(웹·폰) 쓰는 화면 안 공지 창
export function NoticePopup({ notices, profiles, onAck, onOpen }) {
  if (!notices.length) return null
  const m = notices[0], n = parseNotice(m), p = profiles[m.user_id]
  return (
    <div className="callwrap calm" role="alertdialog" aria-label="새 공지">
      <div className={`callcard notice ${n.important ? 'imp' : ''}`}>
        <div className="callhead">{n.important ? '중요 공지' : '공지'}{n.repeat ? ` · ${repeatText(n.repeat)}` : ''}{notices.length > 1 ? ` · ${notices.length}건` : ''}</div>
        <p className="callmsg">{n.title}</p>
        {n.body && <p className="nbody">{n.body}</p>}
        <p className="muted small" style={{ margin: 0 }}>{p?.name} · {noticeTime(m.created_at)}</p>
        <div className="callbtns">
          <button className="btn ghost" onClick={() => onOpen(m.room_id)}>공지방에서 보기</button>
          <button className="btn" autoFocus onClick={() => onAck(m._key)}>읽음</button>
        </div>
      </div>
    </div>
  )
}
