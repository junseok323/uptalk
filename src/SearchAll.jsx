// 전체 검색: 내가 들어가 있는 모든 방의 글과 파일 이름을 서버에서 찾는다. 결과를 누르면 그 방의 그 대화로 간다 (PC·휴대폰 공용)
import { useEffect, useRef, useState } from 'react'
import Avatar from './Avatar.jsx'
import { ds, fmt, hm } from './util.js'
import { useFind } from './history.js'

// 찾은 낱말 둘레만 잘라서 굵게 보여 준다
function Hit({ text, k }) {
  const t = text.replace(/\s+/g, ' ')
  const i = t.toLowerCase().indexOf(k.toLowerCase())
  if (i < 0) return t.slice(0, 120)
  const from = i > 40 ? i - 25 : 0
  return <>{from > 0 && '…'}{t.slice(from, i)}<mark>{t.slice(i, i + k.length)}</mark>{t.slice(i + k.length, i + k.length + 90)}</>
}

export default function SearchAll({ rooms, roomName, profiles, onOpen, onClose }) {
  const ref = useRef(null)
  const [q, setQ] = useState('')
  const find = useFind(null, q)
  useEffect(() => { ref.current?.showModal() }, [])
  const list = find.list ? [...find.list].reverse() : [] // 새 글부터
  const day = (iso) => { const d = ds(new Date(iso)); return `${d.slice(0, 4)}년 ${fmt(d)} ${hm(iso)}` }
  return (
    <dialog ref={ref} className="wide searchall" onClose={onClose}>
      <div className="sa-h">
        <input id="search-all" className="f" autoFocus value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} placeholder="모든 방에서 글·파일 이름 찾기" />
        <button type="button" className="btn ghost" onClick={() => ref.current?.close()}>닫기</button>
      </div>
      <div className="sa-l">
        {!find.k && <p className="empty">내가 들어가 있는 모든 방에서 찾아요. 오래된 대화도 나와요.</p>}
        {find.k && !find.ready && <p className="empty">찾는 중…</p>}
        {find.error && <p className="empty">찾지 못했어요. 잠시 뒤 다시 해 주세요. ({find.error})</p>}
        {find.ready && !find.error && !list.length && <p className="empty">“{find.k}”이(가) 들어간 대화가 없어요.</p>}
        {list.map((m) => {
          const r = rooms.find((x) => x.id === m.room_id)
          const inBody = m.body?.toLowerCase().includes(find.k.toLowerCase())
          return (
            <button key={m.id} type="button" className="sa-r" disabled={!r} onClick={() => { ref.current?.close(); onOpen(m) }}>
              <Avatar p={profiles[m.user_id]} />
              <span className="sa-b">
                <span className="sa-m"><b>{r ? roomName(r) : ''}</b><span>{profiles[m.user_id]?.name ?? '알 수 없음'}</span><time>{day(m.created_at)}</time></span>
                <span className="sa-t" data-notr>{!inBody && m.file_name ? <>파일: <Hit text={m.file_name} k={find.k} /></> : <Hit text={m.body || ''} k={find.k} />}</span>
              </span>
            </button>
          )
        })}
        {find.hasMore && <button type="button" className="histbtn" onClick={find.more}>더 오래된 결과 보기</button>}
      </div>
    </dialog>
  )
}
