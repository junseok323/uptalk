import { deptOf } from './config.js'

export default function Avatar({ p, small }) {
  const d = deptOf(p)
  return (
    <span className={`av ${small ? 'sm' : ''}`} title={d ? `${p.name} · ${d.name}` : p?.name}
      style={{ background: d?.color || '#999', color: d?.ink || '#fff' }}>{(p?.name || '?')[0]}</span>
  )
}
