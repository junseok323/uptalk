// 동료에게 큐엠톡 설치 링크 보내기: PC용 / 안드로이드 / 아이폰 중 하나를 골라서 보낸다
import { useState } from 'react'
import { Modal } from './Dialogs.jsx'
import { REPO, APK_URL, IOS_URL, WEB_URL } from './platform.js'

// 릴리스마다 같은 이름으로 함께 올리는 PC 설치 파일 (.github/workflows/release.yml)
export const PC_URL = `https://github.com/${REPO}/releases/latest/download/uptalk-setup.exe`

const KINDS = [
  { id: 'pc', icon: '🖥️', name: 'PC용 (윈도우)', url: PC_URL,
    how: '링크를 눌러 받은 파일을 실행하세요. 파란 "PC 보호" 창이 뜨면 [추가 정보] → [실행]을 누르면 돼요.' },
  { id: 'android', icon: '📱', name: '휴대폰 앱 (안드로이드)', url: APK_URL,
    how: '휴대폰에서 링크를 눌러 받은 뒤 설치하세요. "출처를 알 수 없는 앱" 안내가 나오면 허용해 주세요.' },
  IOS_URL
    ? { id: 'ios', icon: '🍎', name: '휴대폰 앱 (아이폰)', url: IOS_URL, how: '아이폰에서 링크를 열어 설치하세요.' }
    : { id: 'ios', icon: '🍎', name: '아이폰 (홈 화면 앱)', url: WEB_URL, how: '아이폰 사파리로 링크를 연 뒤 [공유] → [홈 화면에 추가]를 누르세요.' },
]

export default function InstallShare({ onClose }) {
  const [done, setDone] = useState('')
  const send = async (k) => {
    const text = `큐엠톡 ${k.name} 설치 링크예요.\n${k.url}\n\n${k.how}`
    try {
      if (navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        await navigator.share({ title: `큐엠톡 ${k.name} 설치`, text })
        return setDone(`${k.name} 링크를 보냈어요.`)
      }
      await navigator.clipboard.writeText(text)
      setDone(`${k.name} 설치 안내를 복사했어요. 카톡이나 문자 창에 붙여 넣어(Ctrl+V) 보내 주세요.`)
    } catch (e) {
      if (e?.name === 'AbortError') return
      setDone(`복사하지 못했어요. 이 주소를 보내 주세요: ${k.url}`)
    }
  }
  return (
    <Modal title="동료에게 설치 링크 보내기" ok="닫기" hideCancel onClose={onClose} onSubmit={() => true}>
      <p className="muted small" style={{ margin: 0 }}>받을 사람이 쓸 기기를 골라 주세요.</p>
      <div className="instpick">
        {KINDS.map((k) => (
          <button type="button" key={k.id} className="instk" onClick={() => send(k)}>
            <span className="ik" aria-hidden>{k.icon}</span>
            <span className="it"><b>{k.name}</b><small>{k.how}</small></span>
            <span className="ia">보내기</span>
          </button>
        ))}
      </div>
      {done && <p className="small" role="status" style={{ margin: 0 }}>✓ {done}</p>}
    </Modal>
  )
}
