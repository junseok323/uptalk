// 화면 위쪽에 '프로그램 꿀팁'이 한 줄씩 흘러간다. × 를 누르면 앱을 다시 켤 때까지 숨김 (휴대폰은 더보기 › 꿀팁 다시 보기에서 바로 켤 수 있다). 지난 꿀팁은 TipHistory.jsx
import { isPhoto } from './filetype.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { parseNotice } from './Notice.jsx'

export const MOBILE_TIPS = [
  '대화방에서 프로필을 길게 누르면 바로 전화를 걸 수 있어요~',
  '카톡에서 사진을 공유하고 큐엠톡을 고르면 바로 보내져요',
  '채팅 탭을 한 번 더 누르면 안 읽은 방만 모아 볼 수 있어요',
  '메시지를 길게 눌러 "일정으로 등록"하면 날짜와 시간을 알아서 읽어요',
  '@이름으로 부르면 알림을 끈 방에서도 그 사람에게 알림이 가요',
  '입력창을 꾹 누르면 캡처한 사진도 붙여넣을 수 있어요',
  '홈 화면 위젯을 꾹 누르면 크기를 바꿀 수 있고, 날씨를 누르면 주간 날씨가 보여요'
]
export const PC_TIPS = [
  '휴대폰 앱에서 프로필을 길게 누르면 바로 전화를 걸 수 있어요~',
  '@이름으로 부르면 알림을 끈 방에서도 그 사람에게 알림이 가요',
  '일정은 하루 전과 3시간 전에 참석자 모두에게 알림이 가요',
  '휴대폰에서 카톡 사진을 공유하고 큐엠톡을 고르면 바로 보내져요',
  '휴대폰 홈 화면에 일정 위젯을 추가하면 오늘 일정과 날씨를 바로 봐요',
  '왼쪽 방 이름을 오른쪽 클릭하면 맨 위 고정, 알림 끄기, 따로 띄우기를 할 수 있어요',
  '방 이름을 두 번 누르면 그 방이 작은 창으로 따로 떠요',
  '메시지에 마우스를 올리고 달력 버튼을 누르면 "내일 오후 2시" 같은 글로 일정을 바로 만들어요',
  '입력칸의 시계 버튼으로 정한 시간에 메시지를 보낼 수 있어요',
  '내 업무 옆 [발주] 버튼으로 현장·품목·수량을 적어 담당자에게 바로 보낼 수 있어요',
  '사진을 붙여넣기(Ctrl+V)하거나 끌어다 놓으면 바로 보내져요'
]

const KEY = 'qm-tips-hide'
try { localStorage.removeItem(KEY) } catch {} // 예전 7일 숨김은 지운다
let hidden = false // 이번 실행에서만 숨김
export const tipsHidden = () => hidden
export const showTips = () => { hidden = false; window.dispatchEvent(new Event('qm-tips-show')) }
// 전체 공지도 같은 줄에 흐른다: 최근 14일 안의 공지(최신 5개)를 꿀팁 사이사이에 끼운다
export function recentNotices(rooms, msgs, onOpen) {
  const since = Date.now() - 14 * 864e5
  const out = []
  for (const r of rooms || []) {
    if (r.type !== 'notice') continue
    for (const m of msgs?.[r.id] || []) {
      if (new Date(m.created_at).getTime() < since) continue
      const n = parseNotice(m)
      out.push({ id: m.id, at: m.created_at, text: (n.important ? '[중요] ' : '') + (m.body?.trim() ? n.title + (n.body ? ` · ${n.body.replace(/\s+/g, ' ').slice(0, 80)}` : '') : isPhoto(m.file_type, m.file_name) ? '📷 사진 공지가 올라왔어요 · 눌러서 보기' : m.file_name ? `📎 ${m.file_name}` : '새 공지가 올라왔어요'), onClick: () => onOpen?.(r.id) })
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5)
}

// 오늘의 꿀팁: 저장소의 tips/tips.json을 매일 아침 새로 바꾼다 (앱 재배포 없이). 못 받으면 위의 기본 꿀팁
const TIPS_URL = 'https://raw.githubusercontent.com/junseok323/uptalk/main/tips/tips.json'
const DKEY = 'qm-tips-daily'
let daily = (() => { try { return JSON.parse(localStorage.getItem(DKEY)) } catch { return null } })()
let fetching = null
export const todayTips = () => daily
function useDailyTips(which, fallback) {
  const [d, setD] = useState(daily)
  useEffect(() => {
    if (daily && Date.now() - (daily.fetched || 0) < 3 * 36e5) return
    fetching ??= fetch(TIPS_URL, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!j || !Array.isArray(j.mobile) || !Array.isArray(j.pc)) return
      daily = { ...j, fetched: Date.now() }
      try { localStorage.setItem(DKEY, JSON.stringify(daily)) } catch {}
    }).catch(() => {}).finally(() => { fetching = null })
    fetching.then(() => setD(daily))
  }, [])
  const list = d?.[which]?.filter((x) => typeof x === 'string' && x.trim())
  return list?.length ? list : fallback
}

// 꿀팁 줄과 공지 줄을 따로 (공지가 있을 때만 공지 줄이 하나 더 생긴다)
export default function TipTicker({ tips: fallback, which, notices = [], onTips }) {
  const tips = useDailyTips(which, fallback)
  return (
    <>
      {notices.length > 0 && <Ticker kind="nt" label="공지" items={notices} />}
      <Ticker kind="tip" label="꿀팁" items={tips.map((text) => ({ text }))} onBar={onTips} />
    </>
  )
}

const posOf = {} // 줄마다 흐르는 순번 (화면을 오가며 다시 그려져도 이어서)
const hideOf = {} // 줄마다 이번 실행에서 숨김
const heldOf = {} // 눌러서 본 줄: 돌아오면 5초 멈췄다가 다시 흐른다
// onBar 가 있으면 줄 아무 데나 눌러도 열린다 (PC 꿀팁 줄: 지난 꿀팁)
function Ticker({ kind, label, items, onBar }) {
  // 글들을 줄줄이 이어서 끊김 없이 흘린다: 화면이 넓으면 여러 개가 함께 보이고, 좁으면 하나씩 지나간다
  const [start] = useState(() => (posOf[kind] ??= kind === 'nt' ? 0 : Math.floor(Math.random() * Math.max(1, items.length))))
  const [hide, setHide] = useState(() => (kind === 'tip' ? hidden : !!hideOf[kind]))
  useEffect(() => { if (kind !== 'tip') return; const on = () => setHide(false); window.addEventListener('qm-tips-show', on); return () => window.removeEventListener('qm-tips-show', on) }, [kind])
  const train = useRef(null)
  const [dur, setDur] = useState(30)
  const [held, setHeld] = useState(() => !!heldOf[kind])
  useEffect(() => {
    if (!held) return
    // 눌러서 본 뒤: 앱이 화면에 다시 보일 때부터 5초 멈췄다가 다시 흐른다
    let t
    const go = () => { clearTimeout(t); if (!document.hidden) t = setTimeout(() => { heldOf[kind] = false; setHeld(false) }, 5000) }
    go()
    document.addEventListener('visibilitychange', go)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', go) }
  }, [held, kind])
  const open = (it) => () => { heldOf[kind] = true; setHeld(true); it.onClick() }
  const seq = items.length ? [...items.slice(start % items.length), ...items.slice(0, start % items.length)] : []
  const sig = seq.map((x) => x.text).join('\u0001')
  // 공지는 초당 55px, 꿀팁은 초당 32px. 두 줄이 따로 흐르게 속도를 다르게 둔다. 같은 줄을 두 번 이어 붙여 절반만큼 움직이면 이음매 없이 돈다
  useLayoutEffect(() => {
    const el = train.current
    if (el) setDur(Math.max(12, el.scrollWidth / 2 / (kind === 'nt' ? 55 : 32)))
  }, [sig, hide, kind])
  if (hide || !seq.length) return null
  const row = (copy) => seq.map((it, k) => (
    <em key={copy + ':' + k} className={it.onClick ? 'link' : ''} onClick={it.onClick ? open(it) : undefined} aria-hidden={copy ? true : undefined}>{it.text}</em>
  ))
  return (
    <div className={`tipbar ${kind}${onBar ? ' link' : ''}`} role="note" title={onBar ? '눌러서 지난 꿀팁 보기' : undefined} onClick={onBar}>
      <b className={kind === 'nt' ? 'nt' : ''} {...(onBar && { role: 'button', tabIndex: 0, 'aria-label': '지난 꿀팁 보기', onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onBar() } } })}>{label}</b>
      <div className="tipwin">
        <div className="train" ref={train} key={sig} style={{ animationDuration: `${dur}s`, animationPlayState: held ? 'paused' : undefined }}>{row(0)}{row(1)}</div>
      </div>
      <button type="button" aria-label={`${label} 줄 숨기기`} onClick={(e) => { e.stopPropagation(); if (kind === 'tip') hidden = true; else hideOf[kind] = true; setHide(true) }}>×</button>
    </div>
  )
}
