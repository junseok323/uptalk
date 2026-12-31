import { isPhoto } from './filetype.js'
import { autoType } from './keypad.js'
import { useLang, useMsgTranslation } from './translate.js'
import { viewClick, canView } from './viewer.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import Avatar from './Avatar.jsx'
import { CalIcon, SendIcon, UsersIcon, SearchIcon, PinIcon, TrashIcon, MegaIcon, HashIcon, ClipIcon, SmileIcon, ReplyIcon, ForwardIcon, EditIcon, CopyIcon } from './Icons.jsx'
import { ds, fmt, hm, pd, today } from './util.js'
import { deptOf } from './config.js'
import { uploadMany, sizeText } from './files.js'
import { Thumb } from './Photo.jsx'
import FileLink from './FileLink.jsx'
import { AudioMsg, LinkCard, VideoMsg, firstUrl } from './LinkPreview.jsx'
import { canForward } from './Forward.jsx'
import { useTalkScroll, useFind, useRefs } from './history.js'
import { galleries } from './gallery.js'
import Gallery from './Gallery.jsx'
import { CaptureDialog, useVoice, Lightbox } from './Media.jsx'
import { desktop } from './util.js'
import { draftFromText } from './EventDialog.jsx'
import { Modal } from './Dialogs.jsx'
import TimePicker, { timeText } from './TimePicker.jsx'
import { useSched, addSched, cancelSched } from './sched.js'

const ClockIcon = () => <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 6v4l3 2" /></svg>
const TYPE_LABEL = { notice: '공지방', open: '전체 대화방', project: '프로젝트·현장', dm: '1:1 대화' }
const REACTS = ['👍', '❤️', '😂', '😮', '🙏', '✅']
const EMOJIS = ['😀', '😂', '😊', '😍', '🤔', '😅', '😭', '😡', '👍', '👏', '🙏', '💪', '🔥', '🎉', '✅', '❌', '⚠️', '📌', '📎', '📅', '☕', '🚗', '🏗️', '📏']

// ── 투표 (폰과 같은 형식) ── 본문 첫 줄 '📊 투표: 질문', 다음 줄부터 '- 항목'. 표는 반응 1️⃣~8️⃣, 한 사람 한 표
export const HIDE = '⌫' // 나에게서만 삭제 표시 (반응으로 저장, 화면에는 안 보임)
export const VOTE = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣']
export const POLL_HEAD = '📊 투표:'
export function parsePoll(body) {
  if (!body?.startsWith(POLL_HEAD)) return null
  const [head, ...rest] = body.split('\n')
  const options = rest.filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim()).filter(Boolean).slice(0, 8)
  return options.length >= 2 ? { q: head.slice(POLL_HEAD.length).trim(), options } : null
}
export const pollBody = (q, options) => `${POLL_HEAD} ${q.trim()}\n` + options.map((o) => `- ${o.trim()}`).join('\n')
// 내 표를 바꾼다: 다른 번호에 찍은 표는 지우고 새 번호를 찍는다 (같은 번호를 또 누르면 취소)
export function castVote(mid, emoji, rx, meId, onReact) {
  const mine = (rx || []).filter((r) => r.user_id === meId && VOTE.includes(r.emoji)).map((r) => r.emoji)
  mine.filter((e) => e !== emoji).forEach((e) => onReact(mid, e))
  onReact(mid, emoji)
}
export function Poll({ poll, mid, rx, me, profiles, onReact }) {
  const votes = VOTE.slice(0, poll.options.length).map((e) => (rx || []).filter((r) => r.emoji === e).map((r) => r.user_id))
  const total = new Set(votes.flat()).size
  const max = Math.max(1, ...votes.map((v) => v.length))
  return (
    <div className="poll">
      <div className="pq"><span className="ptag">투표</span>{poll.q}</div>
      {poll.options.map((o, i) => {
        const mine = votes[i].includes(me.id)
        return (
          <button key={i} type="button" className={`popt ${mine ? 'on' : ''}`} onClick={() => castVote(mid, VOTE[i], rx, me.id, onReact)}
            title={votes[i].map((u) => profiles[u]?.name).filter(Boolean).join(', ') || '아직 아무도 안 골랐어요'}>
            <i style={{ width: `${(votes[i].length / max) * 100}%` }} />
            <span className="pchk">{mine ? '✓' : ''}</span><span className="pt">{o}</span><b>{votes[i].length}</b>
          </button>
        )
      })}
      <small className="muted">{total}명 참여 · 누르면 고르고, 다시 누르면 취소돼요</small>
    </div>
  )
}

function PollDialog({ onClose, onSend }) {
  const [q, setQ] = useState('')
  const [opts, setOpts] = useState(['', ''])
  return (
    <Modal title="투표 만들기" ok="투표 올리기" onClose={onClose} onSubmit={() => {
      const o = opts.map((x) => x.trim()).filter(Boolean)
      if (!q.trim() || o.length < 2) return false
      onSend(pollBody(q, o))
    }}>
      <label>질문<input id="poll-q" className="f" autoFocus={autoType} value={q} onChange={(e) => setQ(e.target.value)} placeholder="예) 회식 날짜 언제가 좋아요?" required maxLength={100} /></label>
      <div className="popts">
        {opts.map((o, i) => (
          <div key={i} className="poptrow">
            <input id={`poll-o${i}`} className="f" value={o} placeholder={`항목 ${i + 1}`} maxLength={60}
              onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value.replace(/\n/g, ' ') : x)))} />
            {opts.length > 2 && <button type="button" className="ib xs" aria-label="항목 빼기" onClick={() => setOpts(opts.filter((_, j) => j !== i))}>×</button>}
          </div>
        ))}
        {opts.length < 8 && <button type="button" className="link" onClick={() => setOpts([...opts, ''])}>+ 항목 추가</button>}
      </div>
    </Modal>
  )
}

// 예약 메시지: 날짜·시간을 고르면 그때 보낸다 (이 PC 의 큐엠톡이 켜져 있어야 함)
function SchedDialog({ text, onClose, onSave }) {
  const soon = new Date(Date.now() + 60 * 60000)
  const pad = (n) => String(n).padStart(2, '0')
  const [body, setBody] = useState(text)
  const [date, setDate] = useState(`${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}`)
  const [time, setTime] = useState(`${pad(soon.getHours())}:${pad(Math.ceil(soon.getMinutes() / 5) * 5 % 60)}`)
  const [err, setErr] = useState('')
  return (
    <Modal title="예약 메시지" ok="예약하기" onClose={onClose} onSubmit={() => {
      const at = new Date(`${date}T${time}:00`)
      if (!body.trim()) { setErr('보낼 내용을 적어 주세요.'); return false }
      if (!(at > new Date())) { setErr('지금보다 뒤의 시간을 골라 주세요.'); return false }
      onSave(body.trim(), at)
    }}>
      <label>내용<textarea id="sched-body" className="f" rows={3} value={body} onChange={(e) => setBody(e.target.value)} autoFocus={autoType} /></label>
      <div className="row">
        <label>날짜<input id="sched-date" type="date" className="f" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>시간<TimePicker id="sched-time" value={time} onChange={(e) => setTime(e.target.value)} clearable={false} /></label>
      </div>
      {err && <p className="note">{err}</p>}
      <p className="muted small" style={{ margin: 0 }}>그 시간에 이 컴퓨터의 큐엠톡이 켜져 있어야 보내져요. 꺼져 있었다면 다음에 켤 때 바로 보내요.</p>
    </Modal>
  )
}
const whenText = (iso) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()} ${timeText(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)}`
}

// 본문 안의 링크와 @멘션을 표시
function Body({ text, names, myName }) {
  const parts = text.split(/(https?:\/\/[^\s]+|@[^\s@]+)/g)
  return parts.map((p, i) => {
    if (/^https?:\/\//.test(p)) return <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a>
    if (p.startsWith('@') && names.has(p.slice(1))) return <span key={i} className={`mention ${p.slice(1) === myName ? 'tome' : ''}`}>{p}</span>
    return p
  })
}

// 내가 보낸 글의 전송 상태: 보내는 중 / 전송 실패 [다시 보내기] [지우기]
// 번역 한 줄: 내 언어가 중국어면 한국어 글 아래에 중국어, 한국어면 중국어 글 아래에 한국어
export function MsgTr({ text }) {
  const lang = useLang()
  const v = useMsgTranslation(text, lang)
  return v ? <p className="mtr" data-notr>{v}</p> : null
}

export function SendState({ m, actions }) {
  if (m._pending) return <span className="sendst">보내는 중…</span>
  if (!m._failed) return null
  return (
    <span className="sendst bad">전송 실패
      <button onClick={() => actions.resend?.(m)}>다시 보내기</button>
      <button onClick={() => actions.dropFailed?.(m)}>지우기</button>
    </span>
  )
}

export default function Chat({ hist, me, room, title, msgs, profiles, events, members, memberCount, canPost, canManage, reactions, onMenu, onPanel, onSend, onEdit, onDelete, onPin, onReact, onEvent, onOpenEvent, onNudge, onPopout, isManager, onSplit, split, onResend, onDrop, onForward }) {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)
  const [reply, setReply] = useState(null)
  const [editing, setEditing] = useState(null) // {id, text}
  const [picker, setPicker] = useState(null) // 'emoji' | message id (반응)
  const [mention, setMention] = useState(null) // 입력 중인 @검색어
  const [upload, setUpload] = useState(null) // 올리는 중인 파일 이름
  const [drag, setDrag] = useState(false)
  const dragT = useRef(null)
  useEffect(() => () => clearTimeout(dragT.current), [])
  const [note, setNote] = useState('')
  const [readers, setReaders] = useState(null) // 읽음 현황을 펼친 메시지 id
  const [cap, setCap] = useState(null) // 캡처한 화면 dataURL
  const [lb, setLb] = useState(null) // 크게 보는 사진 번호
  const [pollOpen, setPollOpen] = useState(false)
  const [del, setDel] = useState(null) // { m, all } 삭제 방식 고르기
  const [schedOpen, setSchedOpen] = useState(false)
  const [schedList, setSchedList] = useState(false) // 예약 목록 펼침
  const scheds = useSched(room.id).filter((x) => !x.user_id || x.user_id === me.id)
  const box = useRef(null)
  const ta = useRef(null)
  const fileIn = useRef(null)

  const myName = profiles[me.id]?.name
  const names = useMemo(() => new Set(Object.values(profiles).map((p) => p.name)), [profiles])
  const refOf = useRefs(room, msgs) // 답장한 원래 글·고정한 글 (화면에 없으면 서버에서 받아 온다)
  const find = useFind(room.id, q, hist.addReactions)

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
    if (!files.length) return
    const rt = reply?.id ?? null
    setUpload(files.length > 1 ? `${files.length}개 파일` : files[0].name)
    const res = await uploadMany(files, me.id, (f) => f, (d, n) => n > 1 && setUpload(`${n}개 중 ${d}개`))
    for (const [i, r] of res.entries()) {
      if (r.error) { flash(`${r.file.name}: ${r.error.message || r.error}`); continue }
      try { await onSend({ ...r.meta, reply_to: i === 0 ? rt : null }) } catch (err) { flash('파일을 보내지 못했어요: ' + (err.message || err)) }
    }
    setReply(null); setUpload(null)
  }

  // 화면 캡처 → 자르기 → 보내기
  const capture = async () => {
    const url = await desktop?.captureScreen?.()
    if (url) setCap(url); else flash('화면을 캡처하지 못했어요.')
  }
  const voice = useVoice((f) => sendFiles([f]), flash)
  const photos = useMemo(() => ((find.k ? find.list : msgs) || []).filter((m) => m.file_url && isPhoto(m.file_type, m.file_name)), [msgs, find.k, find.list])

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

  // '나에게서만 삭제'한 메시지는 반응 HIDE 로 표시해 두고 이 사람 화면에서만 뺀다 (PC·폰 같이)
  const list = useMemo(() => {
    const shown = (l) => (l || []).filter((m) => !(reactions[m.id] || []).some((r) => r.emoji === HIDE && r.user_id === me.id))
    const k = q.trim()
    if (!k) return shown(msgs)
    if (!find.error) return shown(find.list)
    return shown(msgs).filter((m) => m.body?.includes(k) || m.file_name?.includes(k) || profiles[m.user_id]?.name?.includes(k)) // 서버에서 못 찾으면 화면에 있는 글에서
  }, [msgs, q, profiles, reactions, me.id, find.list, find.error])

  const pinned = room.pinned_message_id && refOf(room.pinned_message_id)
  const talk = useTalkScroll({ box, pre: 'm', rid: room.id, list, hist, finding: !!find.k, find, meId: me.id })
  // 그 글로 가기: 화면에 있으면 바로, 없으면 그 글 앞뒤를 받아서
  const jump = (m) => {
    if (!m) return
    if (!find.k && talk.show(m.id)) return
    setQ(''); setSearching(false)
    hist.jumpTo(m)
  }
  const snippet = (m) => m ? (m.body || (m.file_name ? `파일: ${m.file_name}` : m.event_id ? '일정' : '')) : m === null ? '볼 수 없는 대화예요' : '…'

  let last = ''
  let prevU = '', prevT = 0
  const gal = galleries(find.k ? [] : list)
  const T = today()
  return (
    <section className="chat"
      onDragOver={(e) => {
        if (canPost && e.dataTransfer.types.includes('Files')) {
          e.preventDefault(); setDrag(true)
          // 다른 방으로 빠르게 지나가 dragleave 를 놓쳐도 테두리가 남지 않게: 끌기가 멈추면 곧 지운다
          clearTimeout(dragT.current); dragT.current = setTimeout(() => setDrag(false), 600)
        }
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { clearTimeout(dragT.current); setDrag(false) } }}
      onDrop={(e) => { e.preventDefault(); clearTimeout(dragT.current); setDrag(false); if (canPost) sendFiles([...e.dataTransfer.files]) }}>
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
          {onSplit && <button className={`ib ${split ? 'on' : ''}`} onClick={onSplit} aria-label="화면 2분할" title={split ? '2분할 끄기' : '2분할: 왼쪽에 전체 채팅방을 함께 띄워요'}>
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2.5" y="3.5" width="15" height="13" rx="1.5" /><path d="M9 3.5v13" /></svg>
          </button>}
          <button className="ib wide" onClick={onPanel} aria-label="멤버와 방 설정" title="멤버와 방 설정"><UsersIcon /><span>{memberCount}</span></button>
        </div>
      </header>
      {pinned && (
        <div className="pinned" onClick={() => jump(pinned)} role="button" tabIndex={0}>
          <PinIcon /><span><b>{profiles[pinned.user_id]?.name}</b> {snippet(pinned)}</span>
          {canManage && <button className="link" onClick={(e) => { e.stopPropagation(); onPin(null) }}>고정 해제</button>}
        </div>
      )}
      <div className="msgs" ref={box} onScroll={talk.onScroll}>
        <div className="wrap">
          {!msgs && <p className="empty">불러오는 중…</p>}
          {msgs && !msgs.length && <p className="empty">{room.type === 'notice' ? '아직 공지가 없어요.' : '첫 메시지를 보내보세요. 파일은 끌어다 놓아도 돼요.'}</p>}
          {find.k && <p className="empty">{find.ready ? `"${find.k}" 검색 결과 ${list.length}건${find.hasMore ? ' 이상' : ''}${find.error ? ' (지금은 화면에 있는 대화에서만 찾았어요)' : ''}` : '찾는 중…'}</p>}
          {(find.k ? find.hasMore : hist.up(room.id)) && <button type="button" className="histbtn" disabled={!find.k && hist.busy === 'up'} onClick={() => (find.k ? find.more() : hist.loadOlder(room.id))}>{find.k ? '더 오래된 결과 보기' : hist.busy === 'up' ? '불러오는 중…' : '지난 대화 더 보기'}</button>}
          {list.map((m) => {
            if (gal.skip.has(m.id)) { prevU = m.user_id; prevT = new Date(m.created_at).getTime(); return <span key={m.id} id={'m' + m.id} /> }
            const group = gal.heads.get(m.id)
            const tail = group ? group[group.length - 1] : m
            const dk = ds(new Date(m.created_at))
            const sep = dk !== last && !find.k ? <div className="day"><span>{dk === T ? '오늘' : (dk.slice(0, 4) !== T.slice(0, 4) ? `${dk.slice(0, 4)}년 ` : '') + fmt(dk)}</span></div> : null
            last = dk
            const p = profiles[m.user_id]
            const ev = m.event_id && events.find((e) => e.id === m.event_id)
            const mine = m.user_id === me.id
            const n = unreadBy(tail)
            const rx = reactions[m.id] || []
            const poll = parsePoll(m.body)
            const grouped = REACTS.concat([...new Set(rx.map((r) => r.emoji))].filter((e) => !REACTS.includes(e) && e !== HIDE && !(poll && VOTE.includes(e))))
              .map((e) => ({ e, who: rx.filter((r) => r.emoji === e).map((r) => r.user_id) })).filter((g) => g.who.length)
            const isImg = m.file_url && isPhoto(m.file_type, m.file_name)
            const mentioned = myName && m.body?.includes('@' + myName)
            const t = new Date(m.created_at).getTime()
            const cont = !find.k && !sep && prevU === m.user_id && t - prevT < 5 * 60e3 && !m.reply_to
            prevU = m.user_id; prevT = t
            return (
              <div key={m.id}>
                {sep}
                <div id={'m' + m.id} className={`m ${mine ? 'mine' : ''} ${room.type === 'notice' ? 'notice' : ''} ${mentioned ? 'ment' : ''} ${cont ? 'cont' : ''}`}>
                  <Avatar p={p} />
                  <div className="mb">
                    <div className="mh">
                      <b>{p?.name ?? '알 수 없음'}</b>{deptOf(p) && <span className="dp">{deptOf(p).name}</span>}
                      <time>{find.k ? `${dk.slice(0, 4)}년 ${fmt(dk)} ` : ''}{hm(m.created_at)}</time>
                      {find.k && <button type="button" className="link goto" onClick={() => jump(m)}>앞뒤 대화 보기</button>}
                      {m.edited_at && <span className="dp">(수정됨)</span>}
                      {n > 0 && !m._pending && !m._failed && <button className="rd" title={`${n}명이 아직 안 읽음 · 눌러서 누가 안 읽었는지 보기`} onClick={(e) => { e.stopPropagation(); setReaders(readers === m.id ? null : m.id) }}>{n}</button>}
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
                      <SendState m={m} actions={{ resend: onResend, dropFailed: onDrop }} />
                      {!m._pending && !m._failed && <span className="tools" onClick={(e) => e.stopPropagation()}>
                        {canPost && <button className="ib xs" aria-label="답장" title="답장" onClick={() => { setReply(m); ta.current?.focus() }}><ReplyIcon /></button>}
                        <button className="ib xs" aria-label="반응" title="반응" onClick={() => setPicker(picker === m.id ? null : m.id)}><SmileIcon /></button>
                        {m.body && <button className="ib xs" aria-label="복사" title="복사" onClick={() => navigator.clipboard.writeText(m.body).then(() => flash('복사했어요.'), () => {})}><CopyIcon /></button>}
                        {onForward && canForward(m) && <button className="ib xs" aria-label="전달" title={group ? `다른 방으로 전달 (사진 ${group.length}장 모두)` : '다른 방으로 전달'} onClick={() => onForward(group || [m], flash)}><ForwardIcon /></button>}
                        {m.body && !poll && <button className="ib xs" aria-label="일정으로 등록" title="이 메시지로 일정 등록" onClick={() => onEvent(draftFromText(m.body, new Date(m.created_at)))}><CalIcon /></button>}
                        {mine && m.body && !poll && <button className="ib xs" aria-label="수정" title="수정" onClick={() => setEditing({ id: m.id, text: m.body })}><EditIcon /></button>}
                        {canManage && <button className="ib xs" aria-label="상단 고정" title="상단 고정" onClick={() => onPin(m.id)}><PinIcon /></button>}
                        <button className="ib xs" aria-label="삭제" title="삭제" onClick={() => setDel({ m, all: mine || isManager })}><TrashIcon /></button>
                        {picker === m.id && (
                          <span className="rpick">{REACTS.map((e) => <button key={e} onClick={() => { onReact(m.id, e); setPicker(null) }}>{e}</button>)}</span>
                        )}
                      </span>}
                    </div>
                    {m.reply_to && (
                      <button className="quote" onClick={() => jump(refOf(m.reply_to))}>
                        <b>{profiles[refOf(m.reply_to)?.user_id]?.name ?? ''}</b> {snippet(refOf(m.reply_to))}
                      </button>
                    )}
                    {editing?.id === m.id ? (
                      <form className="editbox" onSubmit={(e) => { e.preventDefault(); if (editing.text.trim()) onEdit(m.id, editing.text.trim()); setEditing(null) }}>
                        <textarea id="edit-input" className="f" autoFocus={autoType} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form.requestSubmit() } }} />
                        <div><button className="btn small">저장</button> <button type="button" className="link" onClick={() => setEditing(null)}>취소</button></div>
                      </form>
                    ) : m.body?.startsWith('📍 위치 공유\n') && /https:\/\/map\.kakao\.com\S+/.test(m.body) ? (
                      <a className="loc" href={m.body.match(/https:\/\/map\.kakao\.com\S+/)[0]} target="_blank" rel="noreferrer">
                        <span className="pin">📍</span><span><b>위치 공유</b><small>카카오맵에서 열기</small></span>
                      </a>
                    ) : poll ? <Poll poll={poll} mid={m.id} rx={rx} me={me} profiles={profiles} onReact={onReact} />
                      : m.body && <><p data-notr><Body text={m.body} names={names} myName={myName} /></p><MsgTr text={m.body} />{!m.file_url && firstUrl(m.body) && <LinkCard url={firstUrl(m.body)} />}</>}
                    {group ? <Gallery items={group} onOpen={(x) => setLb(photos.findIndex((y) => y.id === x.id))} />
                      : isImg && <button type="button" className="img" onClick={() => setLb(photos.findIndex((x) => x.id === m.id))} title="크게 보기"><Thumb url={m.file_url} alt={m.file_name} /></button>}
                    {m.file_url && m.file_type?.startsWith('audio/') && <div className="voice"><span>음성 메시지</span><AudioMsg preload="metadata" url={m.file_url} /></div>}
                    {m.file_url && m.file_type?.startsWith('video/') && <VideoMsg url={m.file_url} name={m.file_name} />}
                    {m.file_url && !isImg && !m.file_type?.startsWith('audio/') && !m.file_type?.startsWith('video/') && (
                      <FileLink className="file" url={m.file_url} onView={viewClick(m.file_url, m.file_name)}>
                        <ClipIcon /><span><b>{m.file_name}</b><small>{sizeText(m.file_size)} · {canView(m.file_name) ? '눌러서 바로 보기' : '열기·받기'}</small></span>
                      </FileLink>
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
      {!find.k && (!talk.atEnd || hist.down(room.id)) && (
        <div className="godown-wrap"><button type="button" className={`godown ${talk.fresh ? 'new' : ''}`} onClick={talk.goEnd}>{talk.fresh ? `새 메시지 ${talk.fresh}` : '최근 대화로'} ↓</button></div>
      )}
      {drag && <div className="drop">여기에 놓으면 파일을 보내요</div>}
      <div className="comp">
        {note && <p className="cnote">{note}</p>}
        {upload && <p className="cnote">"{upload}" 올리는 중…</p>}
        {scheds.length > 0 && (
          <div className="scheds">
            <button type="button" className="schedhead" onClick={() => setSchedList(!schedList)}>
              <ClockIcon /> 예약 메시지 {scheds.length}건 · 다음 {whenText(scheds.map((x) => x.at).sort()[0])} <span className="muted">{schedList ? '접기' : '보기'}</span>
            </button>
            {schedList && scheds.slice().sort((a, b) => a.at.localeCompare(b.at)).map((x) => (
              <div key={x.id} className="schedrow"><time>{whenText(x.at)}</time><span>{x.body}</span>
                <button type="button" className="link" onClick={() => cancelSched(x.id)}>취소</button></div>
            ))}
          </div>
        )}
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
            <span className="epwrap" onClick={(e) => e.stopPropagation()}>
              <button type="button" className={`ib ${picker === 'more' ? 'on' : ''} ${voice.recording ? 'rec' : ''}`} aria-label="더보기" title="더보기: 음성 녹음, 일정 등록, 투표, 예약 메시지" onClick={() => setPicker(picker === 'more' ? null : 'more')}>
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10 4v12M4 10h12" /></svg>
              </button>
              {picker === 'more' && <span className="morepick" role="menu">
                <button type="button" role="menuitem" onClick={() => { setPicker(null); voice.recording ? voice.stop(true) : voice.start() }}>
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="7.5" y="2.5" width="5" height="9" rx="2.5" /><path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v3" /></svg>{voice.recording ? '녹음 끝내고 보내기' : '음성 메시지 녹음'}</button>
                <button type="button" role="menuitem" onClick={() => { setPicker(null); onEvent() }}><CalIcon />일정 등록</button>
                <button type="button" role="menuitem" onClick={() => { setPicker(null); setPollOpen(true) }}>
                  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 16V9M10 16V4M16 16v-5M2.5 16.5h15" /></svg>투표 만들기</button>
                <button type="button" role="menuitem" onClick={() => { setPicker(null); setSchedOpen(true) }}><ClockIcon />예약 메시지</button>
              </span>}
            </span>
            {voice.recording && <span className="recinfo">녹음 중 {Math.floor(voice.sec / 60)}:{String(voice.sec % 60).padStart(2, '0')} <button type="button" className="link" onClick={() => voice.stop(true)}>보내기</button> <button type="button" className="link" onClick={() => voice.stop(false)}>취소</button></span>}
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
      {del && (
        <Modal title="메시지 삭제" ok="닫기" hideCancel onClose={() => setDel(null)} onSubmit={() => true}>
          <p className="muted small" style={{ margin: 0 }}>{snippet(del.m).slice(0, 80)}</p>
          <div className="delopts">
            {del.all && <button type="button" className="btn danger" onClick={() => { onDelete(del.m.id); setDel(null) }}>모두에게서 삭제<small>{del.m.user_id === me.id ? '이 방 모든 사람의 화면에서 지워져요' : '관리자 권한으로 모든 사람 화면에서 지워요'}</small></button>}
            <button type="button" className="btn ghost" onClick={() => { onReact(del.m.id, HIDE); setDel(null) }}>나에게서만 삭제<small>내 화면(PC·휴대폰)에서만 안 보여요</small></button>
          </div>
        </Modal>
      )}
      {pollOpen && <PollDialog onClose={() => setPollOpen(false)} onSend={(body) => onSend({ body })} />}
      {schedOpen && <SchedDialog text={text} onClose={() => setSchedOpen(false)}
        onSave={(body, at) => { addSched(me.id, room.id, body, at); if (body === text.trim()) { setText(''); if (ta.current) ta.current.style.height = '' } flash(`${whenText(at.toISOString())}에 보내도록 예약했어요.`) }} />}
      {lb !== null && lb >= 0 && <Lightbox items={photos} index={lb} profiles={profiles} onClose={() => setLb(null)} />}
    </section>
  )
}
