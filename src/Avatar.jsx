import { deptOf } from './config.js'

export default function Avatar({ p, small, online }) {
  const d = deptOf(p)
  return (
    <span data-notr className={`av ${small ? 'sm' : ''}`} title={d ? `${p.name} · ${d.name}` : p?.name}
      style={{ background: d?.color || '#999', color: d?.ink || '#fff' }}>
      {p?.avatar_url ? <img src={p.avatar_url} alt="" /> : (p?.name || '?')[0]}
      {online && <i className="on" aria-label="접속 중" />}
    </span>
  )
}
