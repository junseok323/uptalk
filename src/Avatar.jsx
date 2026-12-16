import { deptOf } from './config.js'

export default function Avatar({ p }) {
  const d = deptOf(p)
  return <span className="av" title={d ? `${p.name} · ${d.name}` : p?.name} style={{ background: d?.color || '#999', color: d?.ink || '#fff' }}>{(p?.name || '?')[0]}</span>
}
