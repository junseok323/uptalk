import { isPerson } from './config.js'
import { useState } from 'react'
import { DEPTS } from './config.js'
import Avatar from './Avatar.jsx'

// 부서별로 묶은 직원 선택 목록. multiple=false 면 한 명만 고른다.
export default function PeoplePicker({ profiles, exclude = [], value, onChange, multiple = true }) {
  const [q, setQ] = useState('')
  const people = Object.values(profiles)
    .filter((p) => isPerson(p) && !exclude.includes(p.id))
    .filter((p) => !q || p.name.includes(q.trim()))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const toggle = (id) => {
    if (!multiple) return onChange([id])
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  }
  const toggleDept = (ids) => {
    const all = ids.every((id) => value.includes(id))
    onChange(all ? value.filter((x) => !ids.includes(x)) : [...new Set([...value, ...ids])])
  }
  return (
    <div className="picker">
      <input id="pick-q" className="f" placeholder="이름 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="plist">
        {DEPTS.map((d) => {
          const ps = people.filter((p) => p.color === d.color)
          if (!ps.length) return null
          const ids = ps.map((p) => p.id)
          return (
            <div key={d.name}>
              <div className="pdept">
                <span><i style={{ background: d.color }} />{d.name} <small>{ps.length}명</small></span>
                {multiple && <button type="button" className="link" onClick={() => toggleDept(ids)}>
                  {ids.every((id) => value.includes(id)) ? '모두 해제' : '모두 선택'}
                </button>}
              </div>
              {ps.map((p) => (
                <label key={p.id} className="prow">
                  <input type={multiple ? 'checkbox' : 'radio'} name="pick" checked={value.includes(p.id)} onChange={() => toggle(p.id)} />
                  <Avatar p={p} /><span>{p.name}</span>
                </label>
              ))}
            </div>
          )
        })}
        {!people.length && <p className="empty">고를 수 있는 사람이 없어요.</p>}
      </div>
      {multiple && <p className="muted small">{value.length}명 선택됨</p>}
    </div>
  )
}
