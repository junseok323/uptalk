import { Thumb } from './Photo.jsx'

// 묶음 사진 격자 (2장 2칸, 3장 3칸, 4장 2×2, 5장부터 3칸). 9장 넘으면 마지막 칸에 +N
export default function Gallery({ items, onOpen, className = '' }) {
  const n = items.length
  const cols = n === 2 || n === 4 ? 2 : 3
  const shown = n > 9 ? items.slice(0, 9) : items
  return (
    <div className={`gal ${className}`} style={{ '--gc': cols }}>
      {shown.map((m, i) => (
        <button key={m.id} type="button" className="gi" onClick={(e) => { e.stopPropagation(); onOpen(m) }} title="크게 보기">
          <Thumb url={m.file_url} alt={m.file_name} />
          {i === 8 && n > 9 && <span className="more">+{n - 9}</span>}
        </button>
      ))}
    </div>
  )
}
