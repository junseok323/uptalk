import { useEffect, useState } from 'react'
import { desktop } from './util.js'

// 새 버전을 받는 중이거나 다 받았을 때만 위에 얇은 띠를 보여준다
export default function UpdateBar() {
  const [u, setU] = useState(null)
  useEffect(() => desktop?.onUpdate(setU), [])
  if (!u || !['downloading', 'ready'].includes(u.state)) return null
  return (
    <div className="update">
      {u.state === 'downloading'
        ? <span>새 버전 받는 중{u.percent != null ? ` ${u.percent}%` : ''}…</span>
        : <>
            <span>새 버전 {u.version} 준비 완료</span>
            <button className="btn small" onClick={() => desktop.installUpdate()}>지금 재시작해서 업데이트</button>
          </>}
    </div>
  )
}
