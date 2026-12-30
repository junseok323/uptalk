// 지난 꿀팁 모아 보기. 휴대폰은 더보기 › 꿀팁 다시 보기, PC는 위쪽 꿀팁 줄을 누르면 열린다
import { useEffect, useRef, useState } from 'react'
import { today } from './util.js'
import { Modal } from './Dialogs.jsx'
import { GuardSheet } from './mobile/person.jsx'
import { todayTips, tipsHidden } from './Tips.jsx'

// 날짜별 꿀팁: tips.json 이 바뀔 때마다 scripts/tips-history.mjs 가 쌓는다
const URL_ = 'https://raw.githubusercontent.com/junseok323/uptalk/main/tips/history.json'

// 여러 날 나온 꿀팁은 가장 최근 날짜에 한 번만 보여 준다
function byDay(days, which) {
  const seen = new Set()
  return days.filter((d) => d?.date && Array.isArray(d[which])).sort((a, b) => b.date.localeCompare(a.date))
    .map((d) => ({ date: d.date, tips: d[which].filter((t) => typeof t === 'string' && t.trim() && !seen.has(t) && seen.add(t)) }))
    .filter((d) => d.tips.length)
}
const dayName = (d) => new Date(d + 'T00:00').toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' }) + (d === today() ? ' · 오늘' : '')

const NOTE = '여러 날 나온 꿀팁은 가장 최근 날짜에 한 번만 보여요.'

// 검색: 띄어쓰기와 대소문자를 가리지 않고, 적은 낱말이 모두 든 꿀팁만 찾는다
const flat = (t) => t.toLowerCase().replace(/\s+/g, '')
const esc = (w) => [...w].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*')
function Marked({ text, words }) {
  if (!words.length) return text
  return text.split(new RegExp(`(${[...words].sort((a, b) => b.length - a.length).map(esc).join('|')})`, 'gi')).map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x))
}

function TipDays({ which, focus }) {
  const [q, setQ] = useState('')
  const box = useRef(null)
  // 창이 열린 다음 검색칸에 커서를 둔다 (PC만. 휴대폰은 키보드가 바로 올라와 목록을 가린다)
  useEffect(() => { if (!focus) return; const t = setTimeout(() => box.current?.focus(), 50); return () => clearTimeout(t) }, [focus])
  const [days, setDays] = useState(null)
  const [err, setErr] = useState(false)
  const [n, setN] = useState(0)
  useEffect(() => {
    let live = true
    setErr(false)
    fetch(URL_, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j) => { if (live) setDays(Array.isArray(j?.days) ? j.days : []) })
      .catch(() => { if (live) setErr(true) })
    return () => { live = false }
  }, [n])
  // 방금 바뀐 오늘 꿀팁이 모음에 아직 없을 수 있어서 함께 넣는다
  const now = todayTips()
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const all = byDay([...(now && !days?.some((d) => d.date === now.date) ? [now] : []), ...(days || [])], which)
  const list = words.length ? all.map((d) => ({ ...d, tips: d.tips.filter((t) => words.every((w) => flat(t).includes(w))) })).filter((d) => d.tips.length) : all
  const found = list.reduce((a, d) => a + d.tips.length, 0)
  return (
    <>
    {/* 엔터로 창이 닫히지 않게 막는다 (PC 창은 폼이라 엔터가 [닫기]가 된다) */}
    <input className="f" type="search" ref={box} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} placeholder="꿀팁 검색 (예: 사진, 현장가기)" aria-label="지난 꿀팁 검색" enterKeyHint="search" />
    <small className="muted" role="status">{words.length ? `찾은 꿀팁 ${found}개` : NOTE}</small>
    <div className="tiphist" key={words.length ? 'q' : 'all'}>
      {err ? <p>지난 꿀팁을 불러오지 못했어요. <button type="button" onClick={() => setN(n + 1)}>다시 시도</button></p>
        : !days ? <p>불러오는 중…</p> : !list.length && <p>{words.length ? '맞는 꿀팁이 없어요. 다른 말로 찾아보세요.' : '아직 모인 꿀팁이 없어요.'}</p>}
      {list.map((d) => (
        <section key={d.date}>
          <h4>{dayName(d.date)}</h4>
          <ul>{d.tips.map((t) => <li key={t}><Marked text={t} words={words} /></li>)}</ul>
        </section>
      ))}
    </div>
    </>
  )
}

export function TipHistoryDialog({ onClose }) {
  return (
    <Modal title="지난 꿀팁" ok="닫기" hideCancel wide onClose={onClose} onSubmit={() => true}>
      <TipDays which="pc" focus />
    </Modal>
  )
}

// onShow: ×로 닫은 꿀팁 줄을 다시 켠다 (닫았을 때만 버튼이 보인다)
export function TipHistorySheet({ onClose, onShow }) {
  return (
    <GuardSheet onClose={onClose}>
      <div className="sheet req mtips" onClick={(e) => e.stopPropagation()}>
        <b>지난 꿀팁</b>
        <TipDays which="mobile" />
        <div className="acts">
          {tipsHidden() && <button type="button" className="btn ghost" onClick={onShow}>꿀팁 줄 다시 켜기</button>}
          <button type="button" className="btn" onClick={onClose}>닫기</button>
        </div>
      </div>
    </GuardSheet>
  )
}
