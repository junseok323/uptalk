export default function Avatar({ p }) {
  return <span className="av" style={{ background: p?.color || '#777' }}>{(p?.name || '?')[0]}</span>
}
