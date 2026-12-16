import { useEffect, useRef, useState } from 'react'
import Avatar from './Avatar.jsx'
import { CalIcon, SendIcon } from './Icons.jsx'
import { ds, fmt, hm, pd, today } from './util.js'
import { deptOf } from './config.js'

export default function Chat({ me, room, msgs, profiles, events, onSend, onEvent, onOpenEvent }) {
  const [text, setText] = useState('')
  const box = useRef(null)
  const ta = useRef(null)

  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight }, [msgs?.length, room.id])

  const submit = (e) => {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    onSend(v)
    setText('')
    if (ta.current) ta.current.style.height = ''
  }

  let last = ''
  const T = today()
  return (
    <section className="chat">
      <div className="msgs" ref={box}>
        <div className="wrap">
          {!msgs && <p className="empty">불러오는 중…</p>}
          {msgs && !msgs.length && <p className="empty">첫 메시지를 보내보세요.</p>}
          {msgs?.map((m) => {
            const dk = ds(new Date(m.created_at))
            const sep = dk !== last ? <div className="day">{dk === T ? '오늘' : fmt(dk)}</div> : null
            last = dk
            const p = profiles[m.user_id]
            const ev = m.event_id && events.find((e) => e.id === m.event_id)
            return (
              <div key={m.id}>
                {sep}
                <div className={`m ${m.user_id === me.id ? 'mine' : ''}`}>
                  <Avatar p={p} />
                  <div>
                    <b>{p?.name ?? '알 수 없음'}</b>{deptOf(p) && <span className="dp">{deptOf(p).name}</span>}<time>{hm(m.created_at)}</time>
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
        <form className="box" onSubmit={submit}>
          <button type="button" className="ib" aria-label="일정 등록" title="일정 등록" onClick={onEvent}><CalIcon /></button>
          <textarea
            id="chat-input" ref={ta} rows={1} value={text} placeholder={`# ${room.name}에 메시지 보내기`}
            onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px' }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e) }}
          />
          <button className="ib send" aria-label="보내기"><SendIcon /></button>
        </form>
      </div>
    </section>
  )
}
