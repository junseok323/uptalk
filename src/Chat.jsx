import { useEffect, useMemo, useRef, useState } from 'react'
import Avatar from './Avatar.jsx'
import { CalIcon, SendIcon, UsersIcon, SearchIcon, PinIcon, TrashIcon, MegaIcon, HashIcon } from './Icons.jsx'
import { ds, fmt, hm, pd, today } from './util.js'
import { deptOf } from './config.js'

const TYPE_LABEL = { notice: '공지방', open: '전체 대화방', project: '프로젝트·현장', dm: '1:1 대화' }

export default function Chat({ me, room, title, msgs, profiles, events, members, memberCount, canPost, canManage, onMenu, onPanel, onSend, onDelete, onPin, onEvent, onOpenEvent }) {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)
  const box = useRef(null)
  const ta = useRef(null)

  useEffect(() => { if (box.current && !q) box.current.scrollTop = box.current.scrollHeight }, [msgs?.length, q])

  const submit = (e) => {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    onSend(v)
    setText('')
    if (ta.current) ta.current.style.height = ''
  }

  // 안 읽은 사람 수 (프로젝트·1:1 방만): 내 메시지 뒤에 노란 숫자로 표시
  const showReads = room.type === 'project' || room.type === 'dm'
  const unreadBy = (m) => members.filter((x) => x.user_id !== m.user_id && new Date(x.last_read_at) < new Date(m.created_at)).length

  const list = useMemo(() => {
    const all = msgs || []
    const k = q.trim()
    return k ? all.filter((m) => m.body?.includes(k) || profiles[m.user_id]?.name?.includes(k)) : all
  }, [msgs, q, profiles])

  const pinned = room.pinned_message_id && (msgs || []).find((m) => m.id === room.pinned_message_id)

  let last = ''
  const T = today()
  return (
    <section className="chat">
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
            ? <input id="chat-search" className="f search" autoFocus placeholder="대화 검색" value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); setSearching(false) } }} onBlur={() => { if (!q) setSearching(false) }} />
            : <button className="ib" aria-label="대화 검색" title="대화 검색" onClick={() => setSearching(true)}><SearchIcon /></button>}
          <button className="ib wide" onClick={onPanel} aria-label="멤버와 방 설정" title="멤버와 방 설정"><UsersIcon /><span>{memberCount}</span></button>
        </div>
      </header>
      {pinned && (
        <div className="pinned">
          <PinIcon /><span><b>{profiles[pinned.user_id]?.name}</b> {pinned.body}</span>
          {canManage && <button className="link" onClick={() => onPin(null)}>고정 해제</button>}
        </div>
      )}
      <div className="msgs" ref={box}>
        <div className="wrap">
          {!msgs && <p className="empty">불러오는 중…</p>}
          {msgs && !msgs.length && <p className="empty">{room.type === 'notice' ? '아직 공지가 없어요.' : '첫 메시지를 보내보세요.'}</p>}
          {q && <p className="empty">"{q}" 검색 결과 {list.length}건</p>}
          {list.map((m) => {
            const dk = ds(new Date(m.created_at))
            const sep = dk !== last && !q ? <div className="day"><span>{dk === T ? '오늘' : fmt(dk)}</span></div> : null
            last = dk
            const p = profiles[m.user_id]
            const ev = m.event_id && events.find((e) => e.id === m.event_id)
            const mine = m.user_id === me.id
            const n = showReads && mine ? unreadBy(m) : 0
            return (
              <div key={m.id}>
                {sep}
                <div className={`m ${mine ? 'mine' : ''} ${room.type === 'notice' ? 'notice' : ''}`}>
                  <Avatar p={p} />
                  <div className="mb">
                    <div className="mh">
                      <b>{p?.name ?? '알 수 없음'}</b>{deptOf(p) && <span className="dp">{deptOf(p).name}</span>}
                      <time>{q ? `${fmt(dk)} ` : ''}{hm(m.created_at)}</time>
                      {n > 0 && <span className="rd" title={`${n}명이 아직 안 읽음`}>{n}</span>}
                      <span className="tools">
                        {canManage && m.body && <button className="ib xs" aria-label="상단 고정" title="상단 고정" onClick={() => onPin(m.id)}><PinIcon /></button>}
                        {mine && <button className="ib xs" aria-label="삭제" title="삭제" onClick={() => onDelete(m.id)}><TrashIcon /></button>}
                      </span>
                    </div>
                    {m.body && <p>{m.body}</p>}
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
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="comp">
        {canPost ? (
          <form className="box" onSubmit={submit}>
            <button type="button" className="ib" aria-label="일정 등록" title="일정 등록" onClick={onEvent}><CalIcon /></button>
            <textarea
              id="chat-input" ref={ta} rows={1} value={text} placeholder={`${title}에 메시지 보내기`}
              onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px' }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e) }}
            />
            <button className="ib send" aria-label="보내기"><SendIcon /></button>
          </form>
        ) : <p className="locked">공지방은 경영지원부와 방을 만든 사람만 글을 쓸 수 있어요.</p>}
      </div>
    </section>
  )
}
