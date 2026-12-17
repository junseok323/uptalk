// 화면 위쪽에 '프로그램 꿀팁'이 한 줄씩 흘러간다. × 를 누르면 7일 동안 숨김
import { useState } from 'react'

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
  '휴대폰 홈 화면에 일정 위젯을 추가하면 오늘 일정과 날씨를 바로 봐요'
]

const KEY = 'qm-tips-hide'
export default function TipTicker({ tips }) {
  const [i, setI] = useState(() => Math.floor(Math.random() * tips.length))
  const [hide, setHide] = useState(() => Date.now() < +(localStorage.getItem(KEY) || 0))
  if (hide || !tips.length) return null
  const t = tips[i % tips.length]
  return (
    <div className="tipbar" role="note">
      <b>꿀팁</b>
      <div className="tipwin">
        <span key={i} style={{ animationDuration: `${Math.max(9, t.length * 0.32)}s` }} onAnimationEnd={() => setI((x) => x + 1)}>{t}</span>
      </div>
      <button type="button" aria-label="꿀팁 숨기기" onClick={() => { localStorage.setItem(KEY, String(Date.now() + 7 * 86400e3)); setHide(true) }}>×</button>
    </div>
  )
}
