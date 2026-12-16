// 공지방: 채팅이 아니라 공지 게시판. 공지 = 공지방의 메시지 (본문 첫 줄 = 제목, "[중요] " 로 시작하면 중요 공지)
// 읽음 확인 = message_reactions 의 '✔' (사람마다 한 번). 새 공지는 [읽음]을 누를 때까지 화면 위에 떠 있다.
import { useEffect, useRef, useState } from 'react'
import Avatar from './Avatar.jsx'
import { MegaIcon, ClipIcon, TrashIcon } from './Icons.jsx'
import { fmt, hm, ds } from './util.js'
import { deptOf } from './config.js'
import { uploadFile, sizeText } from './files.js'

export const ACK = '✔'
export const NOTICE_SINCE = '2026-12-16T08:00:00Z' // 이 기능 이전의 채팅식 글은 확인 창을 띄우지 않는다
const IMP = '[중요] '

export function parseNotice(m) {
  const [first = '', ...rest] = (m.body || '').split('\n')
  const important = first.startsWith(IMP)
  return { title: (important ? first.slice(IMP.length) : first) || m.file_name || '공지', body: rest.join('\n').trim(), important }
}
export const noticeTime = (iso) => `${fmt(ds(new Date(iso)))} ${hm(iso)}`

// 내가 아직 [읽음]을 안 누른 공지 (내가 쓴 것 제외)
export function pendingNotices(rooms, msgs, reactions, meId) {
  const out = []
  for (const r of rooms) {
    if (r.type !== 'notice') continue
    for (const m of msgs[r.id] || []) {
      if (m.user_id === meId || m.created_at < NOTICE_SINCE) continue
      if ((reactions[m.id] || []).some((x) => x.user_id === meId && x.emoji === ACK)) continue
      out.push(m)
    }
  }
  return out.sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export default function NoticeBoard({ me, room, title, msgs, profiles, members, canPost, canManage, reactions, onMenu, onPanel, onSend, onDelete, onAck, onNudge, memberCount }) {
  const [t, setT] = useState('')
  const [b, setB] = useState('')
  const [imp, setImp] = useState(false)
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [writing, setWriting] = useState(false)
  const [open, setOpen] = useState(null) // 확인 현황을 펼친 공지 id
  const [note, setNote] = useState('')
  const fileIn = useRef(null)
  const flash = (x) => { setNote(x); setTimeout(() => setNote(''), 2500) }

  const staff = members.filter((x) => deptOf(profiles[x.user_id]))
  const list = [...(msgs || [])].reverse()
  const acked = (m) => (reactions[m.id] || []).filter((x) => x.emoji === ACK).map((x) => x.user_id)

  const post = async () => {
    if (!t.trim() && !file) return
    setBusy(true)
    try {
      const f = file ? await uploadFile(file, me.id) : {}
      await onSend({ body: (imp ? IMP : '') + t.trim() + (b.trim() ? '\n' + b.trim() : ''), ...f })
      setT(''); setB(''); setImp(false); setFile(null); setWriting(false)
    } catch (e) { flash('올리지 못했어요: ' + (e.message || e)) }
    setBusy(false)
  }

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
      <div className="boardlist">
        {writing && (
          <div className="ncard compose">
            <input className="f" autoFocus maxLength={80} placeholder="공지 제목" value={t} onChange={(e) => setT(e.target.value)} />
            <textarea className="f" rows={6} maxLength={3000} placeholder="공지 내용" value={b} onChange={(e) => setB(e.target.value)} />
            <div className="nrow">
              <label className="inline"><input type="checkbox" checked={imp} onChange={(e) => setImp(e.target.checked)} /> 중요 공지</label>
              <button className="ib" type="button" onClick={() => fileIn.current?.click()} title="파일 첨부"><ClipIcon /></button>
              {file && <span className="muted small">{file.name} ({sizeText(file.size)}) <button className="link" onClick={() => setFile(null)}>빼기</button></span>}
              <input ref={fileIn} type="file" hidden onChange={(e) => { setFile(e.target.files?.[0] || null); e.target.value = '' }} />
              <span className="sp" style={{ flex: 1 }} />
              <button className="btn ghost" onClick={() => setWriting(false)}>취소</button>
              <button className="btn" disabled={busy || (!t.trim() && !file)} onClick={post}>{busy ? '올리는 중…' : '공지 올리기'}</button>
            </div>
            <p className="muted small" style={{ margin: 0 }}>올리면 모든 직원 화면에 공지 창이 떠서 [읽음]을 누를 때까지 남아 있어요.</p>
          </div>
        )}
        {!list.length && !writing && <p className="center muted">아직 공지가 없어요.</p>}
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
            <article key={m.id} className={`ncard ${n.important ? 'imp' : ''} ${!mine && !iAcked && !legacy ? 'new' : ''}`}>
              <div className="nh">
                {n.important && <em className="tag-urgent">중요</em>}
                <h3>{n.title}</h3>
              </div>
              <div className="nmeta"><Avatar p={p} small /><b>{p?.name ?? '알 수 없음'}</b>{deptOf(p) && <span>{deptOf(p).name}</span>}<span>{noticeTime(m.created_at)}</span></div>
              {n.body && <p className="nbody">{n.body}</p>}
              {m.file_url && (isImg
                ? <a href={m.file_url} target="_blank" rel="noreferrer"><img className="nimg" src={m.file_url} alt={m.file_name} /></a>
                : <a className="file" href={m.file_url} target="_blank" rel="noreferrer"><ClipIcon />{m.file_name} <small>{sizeText(m.file_size)}</small></a>)}
              <div className="nfoot" onClick={(e) => e.stopPropagation()}>
                {!legacy && <button className="rd" onClick={() => setOpen(open === m.id ? null : m.id)}>확인 {ok.filter((u) => targets.includes(u)).length}/{targets.length}명</button>}
                <span style={{ flex: 1 }} />
                {!mine && !legacy && (iAcked ? <span className="muted small">읽음 확인함</span> : <button className="btn" onClick={() => onAck(m.id)}>읽음</button>)}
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
        <div className="callhead">{n.important ? '중요 공지' : '공지'}{notices.length > 1 ? ` · ${notices.length}건` : ''}</div>
        <p className="callmsg">{n.title}</p>
        {n.body && <p className="nbody">{n.body}</p>}
        <p className="muted small" style={{ margin: 0 }}>{p?.name} · {noticeTime(m.created_at)}</p>
        <div className="callbtns">
          <button className="btn ghost" onClick={() => onOpen(m.room_id)}>공지방에서 보기</button>
          <button className="btn" autoFocus onClick={() => onAck(m.id)}>읽음</button>
        </div>
      </div>
    </div>
  )
}
