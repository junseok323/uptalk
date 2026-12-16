import { useEffect, useMemo, useRef, useState } from 'react'
import Avatar from './Avatar.jsx'
import { CalIcon, SendIcon, UsersIcon, SearchIcon, PinIcon, TrashIcon, MegaIcon, HashIcon, ClipIcon, SmileIcon, ReplyIcon, EditIcon, CopyIcon } from './Icons.jsx'
import { ds, fmt, hm, pd, today } from './util.js'
import { deptOf } from './config.js'
import { uploadFile, sizeText } from './files.js'
import { CaptureDialog, useVoice, Lightbox } from './Media.jsx'
import { desktop } from './util.js'

const TYPE_LABEL = { notice: '공지방', open: '전체 대화방', project: '프로젝트·현장', dm: '1:1 대화' }
const REACTS = ['👍', '❤️', '😂', '😮', '🙏', '✅']
const EMOJIS = ['😀', '😂', '😊', '😍', '🤔', '😅', '😭', '😡', '👍', '👏', '🙏', '💪', '🔥', '🎉', '✅', '❌', '⚠️', '📌', '📎', '📅', '☕', '🚗', '🏗️', '📏']

// 본문 안의 링크와 @멘션을 표시
function Body({ text, names, myName }) {
  const parts = text.split(/(https?:\/\/[^\s]+|@[^\s@]+)/g)
  return parts.map((p, i) => {
    if (/^https?:\/\//.test(p)) return <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a>
    if (p.startsWith('@') && names.has(p.slice(1))) return <span key={i} className={`mention ${p.slice(1) === myName ? 'tome' : ''}`}>{p}</span>
    return p
  })
}

export default function Chat({ me, room, title, msgs, profiles, events, members, memberCount, canPost, canManage, reactions, onMenu, onPanel, onSend, onEdit, onDelete, onPin, onReact, onEvent, onOpenEvent, onNudge, onPopout }) {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)
  const [reply, setReply] = useState(null)
  const [editing, setEditing] = useState(null) // {id, text}
  const [picker, setPicker] = useState(null) // 'emoji' | message id (반응)
  const [mention, setMention] = useState(null) // 입력 중인 @검색어
  const [upload, setUpload] = useState(null) // 올리는 중인 파일 이름
  const [drag, setDrag] = useState(false)
  const [note, setNote] = useState('')
  const [readers, setReaders] = useState(null) // 읽음 현황을 펼친 메시지 id
  const [cap, setCap] = useState(null) // 캡처한 화면 dataURL
  const [lb, setLb] = useState(null) // 크게 보는 사진 번호
  const box = useRef(null)
  const ta = useRef(null)
  const fileIn = useRef(null)

  const myName = profiles[me.id]?.name
  const names = useMemo(() => new Set(Object.values(profiles).map((p) => p.name)), [profiles])
  const byId = useMemo(() => Object.fromEntries((msgs || []).map((m) => [m.id, m])), [msgs])

  useEffect(() => { if (box.current && !q) box.current.scrollTop = box.current.scrollHeight }, [msgs?.length, q])
  useEffect(() => {
    if (!picker) return
    const off = () => setPicker(null)
    window.addEventListener('click', off)
    return () => window.removeEventListener('click', off)
  }, [picker])

  const flash = (t) => { setNote(t); setTimeout(() => setNote(''), 2500) }
  const grow = (el) => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px' }

  const submit = (e) => {
    e?.preventDefault()
    const v = text.trim()
    if (!v) return
    onSend({ body: v, reply_to: reply?.id ?? null })
    setText(''); setReply(null); setMention(null)
    if (ta.current) ta.current.style.height = ''
  }

  const sendFiles = async (files) => {
    for (const f of files) {
      if (f.size > 50 * 1024 * 1024) { flash(`${f.name}: 50MB 보다 큰 파일은 보낼 수 없어요.`); continue }
      setUpload(f.name)
      try {
        const meta = await uploadFile(f, me.id)
        await onSend({ ...meta, reply_to: reply?.id ?? null })
        setReply(null)
      } catch (err) { flash('파일을 보내지 못했어요: ' + (err.message || err)) }
      setUpload(null)
    }
  }

  // 화면 캡처 → 자르기 → 보내기
  const capture = async () => {
    const url = await desktop?.captureScreen?.()
    if (url) setCap(url); else flash('화면을 캡처하지 못했어요.')
  }
  const voice = useVoice((f) => sendFiles([f]), flash)
  const photos = useMemo(() => (msgs || []).filter((m) => m.file_url && m.file_type?.startsWith('image/')), [msgs])

  // @ 입력하면 멤버 추천
  const onType = (e) => {
    const v = e.target.value
    setText(v); grow(e.target)
    const upto = v.slice(0, e.target.selectionStart)
    const m = upto.match(/@([^\s@]*)$/)
    setMention(m ? m[1] : null)
  }
  const pool = room.type === 'project' || room.type === 'dm'
    ? members.map((m) => profiles[m.user_id]).filter(Boolean)
    : Object.values(profiles).filter(deptOf)
  const suggest = mention === null ? [] : pool.filter((p) => p.id !== me.id && p.name.includes(mention)).slice(0, 6)
  const pickMention = (p) => {
    const el = ta.current
    const pos = el.selectionStart
    const before = text.slice(0, pos).replace(/@([^\s@]*)$/, `@${p.name} `)
    setText(before + text.slice(pos)); setMention(null)
    setTimeout(() => { el.focus(); el.selectionStart = el.selectionEnd = before.length }, 0)
  }
  const insertEmoji = (em) => {
    const el = ta.current
    const pos = el?.selectionStart ?? text.length
    const v = text.slice(0, pos) + em + text.slice(pos)
    setText(v); setPicker(null)
    setTimeout(() => { el?.focus(); if (el) el.selectionStart = el.selectionEnd = pos + em.length }, 0)
  }

  // 읽음 현황: 방 멤버(부서가 있는 직원) 중 이 메시지 이후에 방을 읽지 않은 사람
  const staff = members.filter((x) => deptOf(profiles[x.user_id]))
  const unreadList = (m) => staff.filter((x) => x.user_id !== m.user_id && new Date(x.last_read_at) < new Date(m.created_at)).map((x) => x.user_id)
  const readList = (m) => staff.filter((x) => x.user_id !== m.user_id && new Date(x.last_read_at) >= new Date(m.created_at)).map((x) => x.user_id)
  const unreadBy = (m) => unreadList(m).length
  useEffect(() => {
    if (!readers) return
    const off = () => setReaders(null)
    window.addEventListener('click', off)
    return () => window.removeEventListener('click', off)
  }, [readers])

  const list = useMemo(() => {
    const all = msgs || []
    const k = q.trim()
    return k ? all.filter((m) => m.body?.includes(k) || m.file_name?.includes(k) || profiles[m.user_id]?.name?.includes(k)) : all
  }, [msgs, q, profiles])

  const pinned = room.pinned_message_id && byId[room.pinned_message_id]
  const jump = (id) => {
    const el = document.getElementById('m' + id)
    if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('hl'); setTimeout(() => el.classList.remove('hl'), 1500) }
  }
  const snippet = (m) => m ? (m.body || (m.file_name ? `파일: ${m.file_name}` : m.event_id ? '일정' : '')) : '삭제된 메시지'

  let last = ''
  let prevU = '', prevT = 0
  const T = today()
  return (
    <section className="chat"
      onDragOver={(e) => { if (canPost && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true) } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false) }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (canPost) sendFiles([...e.dataTransfer.files]) }}>
      <header>
        <button className="menu" aria-label="메뉴 열기" onClick={onMenu}>
          <svg width="20" height="20" viewBox="0 0 20 20"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" /></svg>
        </button>
        <div className="ttl">
          <h1>{room.type === 'notice' ? <MegaIcon /> : room.type === 'dm' ? null : <HashIcon />}{title}</h1>
          <p>{TYPE_LABEL[room.type]}{room.description ? ` · ${room.description}` : ''}</p>
        </div>
        <div className="hacts">
          {searching
            ? <input id="chat-search" className="f search" autoFocus placeholder="대화·파일 검색" value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); setSearching(false) } }} onBlur={() => { if (!q) setSearching(false) }} />
            : <button className="ib" aria-label="대화 검색" title="대화 검색" onClick={() => setSearching(true)}><SearchIcon /></button>}
          {onPopout && <button className="ib" onClick={onPopout} aria-label="새 창으로 열기" title="이 방을 따로 띄우기 (방 이름 더블클릭도 돼요)">
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M11 3h6v6M17 3l-7 7M14 12v5H3V6h5" /></svg>
          </button>}
          <button className="ib wide" onClick={onPanel} aria-label="멤버와 방 설정" title="멤버와 방 설정"><UsersIcon /><span>{memberCount}</span></button>
        </div>
      </header>
      {pinned && (
        <div className="pinned" onClick={() => jump(pinned.id)} role="button" tabIndex={0}>
          <PinIcon /><span><b>{profiles[pinned.user_id]?.name}</b> {snippet(pinned)}</span>
          {canManage && <button className="link" onClick={(e) => { e.stopPropagation(); onPin(null) }}>고정 해제</button>}
        </div>
      )}
      <div className="msgs" ref={box}>
        <div className="wrap">
          {!msgs && <p className="empty">불러오는 중…</p>}
          {msgs && !msgs.length && <p className="empty">{room.type === 'notice' ? '아직 공지가 없어요.' : '첫 메시지를 보내보세요. 파일은 끌어다 놓아도 돼요.'}</p>}
          {q && <p className="empty">"{q}" 검색 결과 {list.length}건</p>}
          {list.map((m) => {
            const dk = ds(new Date(m.created_at))
            const sep = dk !== last && !q ? <div className="day"><span>{dk === T ? '오늘' : fmt(dk)}</span></div> : null
            last = dk
            const p = profiles[m.user_id]
            const ev = m.event_id && events.find((e) => e.id === m.event_id)
            const mine = m.user_id === me.id
            const n = unreadBy(m)
            const rx = reactions[m.id] || []
            const grouped = REACTS.concat([...new Set(rx.map((r) => r.emoji))].filter((e) => !REACTS.includes(e)))
              .map((e) => ({ e, who: rx.filter((r) => r.emoji === e).map((r) => r.user_id) })).filter((g) => g.who.length)
            const isImg = m.file_url && m.file_type?.startsWith('image/')
            const mentioned = myName && m.body?.includes('@' + myName)
            const t = new Date(m.created_at).getTime()
            const cont = !q && !sep && prevU === m.user_id && t - prevT < 5 * 60e3 && !m.reply_to
            prevU = m.user_id; prevT = t
            return (
              <div key={m.id}>
                {sep}
                <div id={'m' + m.id} className={`m ${mine ? 'mine' : ''} ${room.type === 'notice' ? 'notice' : ''} ${mentioned ? 'ment' : ''} ${cont ? 'cont' : ''}`}>
                  <Avatar p={p} />
                  <div className="mb">
                    <div className="mh">
                      <b>{p?.name ?? '알 수 없음'}</b>{deptOf(p) && <span className="dp">{deptOf(p).name}</span>}
                      <time>{q ? `${fmt(dk)} ` : ''}{hm(m.created_at)}</time>
                      {m.edited_at && <span className="dp">(수정됨)</span>}
                      {n > 0 && <button className="rd" title={`${n}명이 아직 안 읽음 · 눌러서 누가 안 읽었는지 보기`} onClick={(e) => { e.stopPropagation(); setReaders(readers === m.id ? null : m.id) }}>{n}</button>}
                      {readers === m.id && (
                        <div className="readers" onClick={(e) => e.stopPropagation()}>
                          <div className="rh">안 읽음 {unreadList(m).length}명</div>
                          <div className="rl">{unreadList(m).map((u) => <span key={u} className="who un"><Avatar p={profiles[u]} small />{profiles[u]?.name}</span>)}</div>
                          {readList(m).length > 0 && <>
                            <div className="rh">읽음 {readList(m).length}명</div>
                            <div className="rl">{readList(m).map((u) => <span key={u} className="who"><Avatar p={profiles[u]} small />{profiles[u]?.name}</span>)}</div>
                          </>}
                          {onNudge && <button className="btn" onClick={() => { onNudge(unreadList(m), m); setReaders(null); flash('안 읽은 사람들에게 다시 알렸어요.') }}>안 읽은 {unreadList(m).length}명에게 다시 알리기</button>}
                        </div>
                      )}
                      <span className="tools" onClick={(e) => e.stopPropagation()}>
                        {canPost && <button className="ib xs" aria-label="답장" title="답장" onClick={() => { setReply(m); ta.current?.focus() }}><ReplyIcon /></button>}
                        <button className="ib xs" aria-label="반응" title="반응" onClick={() => setPicker(picker === m.id ? null : m.id)}><SmileIcon /></button>
                        {m.body && <button className="ib xs" aria-label="복사" title="복사" onClick={() => navigator.clipboard.writeText(m.body).then(() => flash('복사했어요.'), () => {})}><CopyIcon /></button>}
                        {mine && m.body && <button className="ib xs" aria-label="수정" title="수정" onClick={() => setEditing({ id: m.id, text: m.body })}><EditIcon /></button>}
                        {canManage && <button className="ib xs" aria-label="상단 고정" title="상단 고정" onClick={() => onPin(m.id)}><PinIcon /></button>}
                        {mine && <button className="ib xs" aria-label="삭제" title="삭제" onClick={() => onDelete(m.id)}><TrashIcon /></button>}
                        {picker === m.id && (
                          <span className="rpick">{REACTS.map((e) => <button key={e} onClick={() => { onReact(m.id, e); setPicker(null) }}>{e}</button>)}</span>
                        )}
                      </span>
                    </div>
                    {m.reply_to && (
                      <button className="quote" onClick={() => jump(m.reply_to)}>
                        <b>{profiles[byId[m.reply_to]?.user_id]?.name ?? ''}</b> {snippet(byId[m.reply_to])}
                      </button>
                    )}
                    {editing?.id === m.id ? (
                      <form className="editbox" onSubmit={(e) => { e.preventDefault(); if (editing.text.trim()) onEdit(m.id, editing.text.trim()); setEditing(null) }}>
                        <textarea id="edit-input" className="f" autoFocus value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form.requestSubmit() } }} />
                        <div><button className="btn small">저장</button> <button type="button" className="link" onClick={() => setEditing(null)}>취소</button></div>
                      </form>
                    ) : m.body?.startsWith('📍 위치 공유\n') && /https:\/\/map\.kakao\.com\S+/.test(m.body) ? (
                      <a className="loc" href={m.body.match(/https:\/\/map\.kakao\.com\S+/)[0]} target="_blank" rel="noreferrer">
                        <span className="pin">📍</span><span><b>위치 공유</b><small>카카오맵에서 열기</small></span>
                      </a>
                    ) : m.body && <p><Body text={m.body} names={names} myName={myName} /></p>}
                    {isImg && <button type="button" className="img" onClick={() => setLb(photos.findIndex((x) => x.id === m.id))} title="크게 보기"><img src={m.file_url} alt={m.file_name} loading="lazy" /></button>}
                    {m.file_url && m.file_type?.startsWith('audio/') && <div className="voice"><span>음성 메시지</span><audio controls preload="metadata" src={m.file_url} /></div>}
                    {m.file_url && !isImg && !m.file_type?.startsWith('audio/') && (
                      <a className="file" href={m.file_url} target="_blank" rel="noreferrer">
                        <ClipIcon /><span><b>{m.file_name}</b><small>{sizeText(m.file_size)} · 열기·받기</small></span>
                      </a>
                    )}
                    {m.event_id && (ev ? (
                      <div className="ev">
                        <div className="d" style={{ background: ev.color }}>{pd(ev.date).getMonth() + 1}월<big>{pd(ev.date).getDate()}</big></div>
                        <div>
                          <b>{ev.title}</b><br />
                          <small className="muted">{fmt(ev.date)} {ev.time || '종일'}{ev.memo ? ` · ${ev.memo}` : ''}</small><br />
                          <button className="link" onClick={() => onOpenEvent(ev.date)}>캘린더에서 보기</button>
                        </div>
                      </div>
                    ) : <p className="muted">삭제된 일정입니다</p>)}
                    {grouped.length > 0 && (
                      <div className="rx">
                        {grouped.map((g) => (
                          <button key={g.e} className={g.who.includes(me.id) ? 'on' : ''} onClick={() => onReact(m.id, g.e)}
                            title={g.who.map((u) => profiles[u]?.name).join(', ')}>{g.e} {g.who.length}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {drag && <div className="drop">여기에 놓으면 파일을 보내요</div>}
      <div className="comp">
        {note && <p className="cnote">{note}</p>}
        {upload && <p className="cnote">"{upload}" 올리는 중…</p>}
        {reply && (
          <div className="replybar"><ReplyIcon /><span><b>{profiles[reply.user_id]?.name}</b>에게 답장: {snippet(reply)}</span>
            <button className="ib xs" aria-label="답장 취소" onClick={() => setReply(null)}>×</button></div>
        )}
        {suggest.length > 0 && (
          <div className="suggest">
            {suggest.map((p) => <button key={p.id} type="button" onMouseDown={(e) => { e.preventDefault(); pickMention(p) }}><Avatar p={p} small />{p.name}<small>{deptOf(p)?.name}</small></button>)}
          </div>
        )}
        {canPost ? (
          <form className="box" onSubmit={submit}>
            <button type="button" className="ib" aria-label="파일·사진 보내기" title="파일·사진 보내기" onClick={() => fileIn.current?.click()}><ClipIcon /></button>
            <input ref={fileIn} id="file-input" type="file" multiple hidden onChange={(e) => { sendFiles([...e.target.files]); e.target.value = '' }} />
            {desktop?.captureScreen && <button type="button" className="ib" aria-label="화면 캡처" title="화면 캡처해서 보내기" onClick={capture}>
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 7V4h3M14 4h3v3M17 13v3h-3M6 16H3v-3M8 10h4M10 8v4" /></svg>
            </button>}
            <button type="button" className={`ib ${voice.recording ? 'rec' : ''}`} aria-label={voice.recording ? '녹음 끝내고 보내기' : '음성 메시지'} title={voice.recording ? '녹음 끝내고 보내기' : '음성 메시지 녹음'}
              onClick={() => (voice.recording ? voice.stop(true) : voice.start())}>
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="7.5" y="2.5" width="5" height="9" rx="2.5" /><path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v3" /></svg>
            </button>
            {voice.recording && <span className="recinfo">녹음 중 {Math.floor(voice.sec / 60)}:{String(voice.sec % 60).padStart(2, '0')} <button type="button" className="link" onClick={() => voice.stop(false)}>취소</button></span>}
            <button type="button" className="ib" aria-label="일정 등록" title="일정 등록" onClick={onEvent}><CalIcon /></button>
            <span className="epwrap" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="ib" aria-label="이모지" title="이모지" onClick={() => setPicker(picker === 'emoji' ? null : 'emoji')}><SmileIcon /></button>
              {picker === 'emoji' && <span className="epick">{EMOJIS.map((em) => <button type="button" key={em} onClick={() => insertEmoji(em)}>{em}</button>)}</span>}
            </span>
            <textarea
              id="chat-input" ref={ta} rows={1} value={text} placeholder={`${title}에 메시지 보내기 (@이름으로 언급)`}
              onChange={onType}
              onPaste={(e) => { const fs = [...e.clipboardData.files]; if (fs.length) { e.preventDefault(); sendFiles(fs) } }}
              onKeyDown={(e) => {
                if (suggest.length && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pickMention(suggest[0]); return }
                if (e.key === 'Escape') { setMention(null); setReply(null) }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e)
              }}
            />
            <button className="ib send" aria-label="보내기"><SendIcon /></button>
          </form>
        ) : <p className="locked">공지방은 경영지원부와 방을 만든 사람만 글을 쓸 수 있어요.</p>}
      </div>
      {cap && <CaptureDialog src={cap} onClose={() => setCap(null)} onSend={(f) => sendFiles([f])} />}
      {lb !== null && lb >= 0 && <Lightbox items={photos} index={lb} onClose={() => setLb(null)} />}
    </section>
  )
}
