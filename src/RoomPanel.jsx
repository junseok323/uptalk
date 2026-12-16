import Avatar from './Avatar.jsx'
import { deptOf } from './config.js'

// 오른쪽 방 정보: 멤버 목록, 초대, 내보내기, 이름 변경, 나가기, 삭제
export default function RoomPanel({ online, me, room, title, profiles, members, isOwner, canManage, memberCount, onClose, onInvite, onKick, onEdit, onLeave, onDeleteRoom }) {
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
      </div>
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
      <div className="pfoot">
        {!everyone && <button className="btn ghost" onClick={onLeave}>{room.type === 'dm' ? '대화 나가기' : '방 나가기'}</button>}
        {canManage && room.type !== 'dm' && <button className="btn danger" onClick={onDeleteRoom}>방 삭제</button>}
      </div>
    </aside>
  )
}
