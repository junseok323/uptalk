// 화면 위쪽에 '프로그램 꿀팁'이 한 줄씩 흘러간다. × 를 누르면 앱을 다시 켤 때까지 숨김 (더보기 › 꿀팁 다시 보기로 바로 켤 수 있다)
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
let pos = null // 흐르는 순번 (다시 그려져도 이어서)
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
      out.push({ id: m.id, at: m.created_at, text: (n.important ? '[중요] ' : '') + n.title + (n.body ? ` · ${n.body.replace(/\s+/g, ' ').slice(0, 80)}` : ''), onClick: () => onOpen?.(r.id) })
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5)
}

export default function TipTicker({ tips, notices = [] }) {
  // 공지 → 꿀팁 → 꿀팁 → 공지 → 꿀팁 → 꿀팁 … (공지가 없으면 꿀팁만)
  const items = []
  for (let k = 0, n = 0; k < tips.length; k++) {
    if (notices.length && k % 2 === 0) items.push({ ...notices[n++ % notices.length], notice: true })
    items.push({ text: tips[k] })
  }
  if (!tips.length) notices.forEach((x) => items.push({ ...x, notice: true }))
  // 화면을 오가며 줄이 새로 그려져도(대화방 들어갔다 나오기 등) 이어서 흐르게, 순번은 밖에 둔다
  const [i, setRaw] = useState(() => (pos ??= Math.floor(Math.random() * Math.max(1, items.length))))
  const setI = (f) => setRaw((x) => (pos = f(x)))
  const [hide, setHide] = useState(() => hidden)
  useEffect(() => { const on = () => setHide(false); window.addEventListener('qm-tips-show', on); return () => window.removeEventListener('qm-tips-show', on) }, [])
  // 화면 폭과 글 길이에 맞춰 늘 같은 느린 속도(초당 40px)로 흐른다. 마우스를 올리면 멈춘다
  const win = useRef(null)
  const [dur, setDur] = useState(20)
  const it = items.length ? items[i % items.length] : null
  const t = it?.text || ''
  useLayoutEffect(() => {
    const w = win.current
    if (!w) return
    const span = w.firstChild
    const dist = (span?.scrollWidth || 0) + 0 // padding-left(창 폭) + 글 폭
    setDur(Math.max(14, dist / 40))
  }, [i, t, hide])
  if (hide || !items.length) return null
  return (
    <div className="tipbar" role="note">
      <b className={it.notice ? 'nt' : ''}>{it.notice ? '공지' : '꿀팁'}</b>
      <div className={`tipwin ${it.onClick ? 'link' : ''}`} ref={win} onClick={it.onClick}>
        <span key={i + ':' + t} style={{ animationDuration: `${dur}s` }} onAnimationEnd={() => setI((x) => x + 1)}>{t}</span>
      </div>
      <button type="button" aria-label="흐르는 글 숨기기" onClick={() => { hidden = true; setHide(true) }}>×</button>
    </div>
  )
}
