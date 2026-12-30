import { isPhoto } from './filetype.js'
import Avatar from './Avatar.jsx'
import { viewClick } from './viewer.js'
import { deptOf } from './config.js'
import { useMemo, useState } from 'react'
import { Lightbox } from './Media.jsx'
import { sizeText } from './files.js'
import { Thumb } from './Photo.jsx'

// 오른쪽 방 정보: 멤버 목록, 초대, 내보내기, 이름 변경, 나가기, 삭제
// 탭: 멤버 / 사진 / 파일 / 링크 (폰도 같은 화면을 쓴다). 고정·알림 끄기 버튼은 pinned/muted 와 onTogglePin/onToggleMute 가 있을 때만
export default function RoomPanel({ online, me, room, title, profiles, members, msgs = [], isOwner, canManage, memberCount, onClose, onInvite, onKick, onEdit, onLeave, onDeleteRoom, pinned, muted, onTogglePin, onToggleMute }) {
  const [tab, setTab] = useState('people')
  const [lb, setLb] = useState(null)
  const media = useMemo(() => {
    const newest = [...(msgs || [])].reverse()
    return {
      photos: newest.filter((m) => m.file_url && isPhoto(m.file_type, m.file_name)),
      files: newest.filter((m) => m.file_url && !isPhoto(m.file_type, m.file_name)),
      links: newest.flatMap((m) => (m.body?.match(/https?:\/\/[^\s]+/g) || []).map((u, i) => ({ id: m.id + ':' + i, url: u, m })))
    }
  }, [msgs])
  const day = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}` }
  const everyone = room.type === 'notice' || room.type === 'open'
  const list = everyone
    ? Object.values(profiles).filter(deptOf).map((p) => ({ user_id: p.id, role: p.id === room.created_by ? 'owner' : 'member' }))
    : members
  const sorted = [...list].sort((a, b) => (b.role === 'owner') - (a.role === 'owner') || (profiles[a.user_id]?.name || '').localeCompare(profiles[b.user_id]?.name || '', 'ko'))

  return (
    <aside className="panel" aria-label="방 정보">
      <div className="ph">
        <h3>{title}</h3>
        <button className="ib" onClick={onClose} aria-label="닫기">×</button>
      </div>
      {room.description && <p className="muted small">{room.description}</p>}
      <div className="pacts">
        {room.type === 'project' && <button className="btn" onClick={onInvite}>초대하기</button>}
        {canManage && room.type !== 'dm' && <button className="btn ghost" onClick={onEdit}>이름·설명 바꾸기</button>}
        {onTogglePin && <button className={`btn ghost ${pinned ? 'on' : ''}`} onClick={onTogglePin}>{pinned ? '📌 고정 풀기' : '📌 맨 위에 고정'}</button>}
        {onToggleMute && <button className={`btn ghost ${muted ? 'on' : ''}`} onClick={onToggleMute}>{muted ? '🔔 알림 켜기' : '🔕 알림 끄기'}</button>}
      </div>
      <div className="ptabs" role="tablist">
        {[['people', `멤버 ${memberCount}`], ['photos', `사진 ${media.photos.length}`], ['files', `파일 ${media.files.length}`], ['links', `링크 ${media.links.length}`]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'photos' && (media.photos.length ? (
        <div className="pgrid">{media.photos.map((m, i) => <button key={m.id} type="button" onClick={() => setLb(i)} title={`${profiles[m.user_id]?.name || ''} · ${day(m.created_at)}`}><Thumb url={m.file_url} alt={m.file_name || '사진'} /></button>)}</div>
      ) : <p className="empty">이 방에서 주고받은 사진이 아직 없어요.</p>)}
      {tab === 'files' && (media.files.length ? (
        <div className="mlist">{media.files.map((m) => (
          <a key={m.id} className="frow" href={m.file_url} target="_blank" rel="noreferrer" onClick={viewClick(m.file_url, m.file_name)}>
            <b>{m.file_name}</b><small>{sizeText(m.file_size)} · {profiles[m.user_id]?.name} · {day(m.created_at)}</small>
          </a>))}</div>
      ) : <p className="empty">이 방에서 주고받은 파일이 아직 없어요.</p>)}
      {tab === 'links' && (media.links.length ? (
        <div className="mlist">{media.links.map((l) => (
          <a key={l.id} className="frow" href={l.url} target="_blank" rel="noreferrer">
            <b>{l.url.replace(/^https?:\/\//, '')}</b><small>{profiles[l.m.user_id]?.name} · {day(l.m.created_at)}</small>
          </a>))}</div>
      ) : <p className="empty">이 방에서 주고받은 링크가 아직 없어요.</p>)}
      {lb !== null && <Lightbox items={media.photos} index={lb} profiles={profiles} onClose={() => setLb(null)} />}
      {tab === 'people' && <>
      <h4>멤버 {memberCount}명{everyone && <small> · 모든 직원</small>}</h4>
      <div className="mlist">
        {sorted.map((m) => {
          const p = profiles[m.user_id]
          if (!p) return null
          return (
            <div key={m.user_id} className="mrow">
              <Avatar p={p} online={online.has(m.user_id)} />
              <span>{p.name}{m.user_id === me.id && ' (나)'}<small>{deptOf(p)?.name}{m.role === 'owner' && room.type !== 'dm' ? ' · 방장' : ''}</small></span>
              {isOwner && !everyone && room.type !== 'dm' && m.user_id !== me.id && <button className="link" onClick={() => onKick(m.user_id)}>내보내기</button>}
            </div>
          )
        })}
      </div>
      </>}
      <div className="pfoot">
        {!everyone && <button className="btn ghost" onClick={onLeave}>{room.type === 'dm' ? '대화 나가기' : '방 나가기'}</button>}
        {canManage && room.type !== 'dm' && <button className="btn danger" onClick={onDeleteRoom}>방 삭제</button>}
      </div>
    </aside>
  )
}
