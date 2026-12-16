import { useState } from 'react'
import { supabase } from './supabase.js'
import { desktop } from './util.js'
import { useTheme } from './theme.js'
import { Modal } from './Dialogs.jsx'
import { SunIcon, MoonIcon, DesktopIcon, SparkIcon } from './Icons.jsx'
import mark from './qm-mark.png'

export const REQUEST_ROOM = '업데이트 요구사항'

// 창 맨 위 얇은 막대: 업데이트 요청, 바탕화면 바로가기, 화면 모드
export default function TopBar({ me, rooms, version }) {
  const [theme, toggleTheme] = useTheme()
  const [toast, setToast] = useState('')
  const [asking, setAsking] = useState(false)
  const say = (t) => { setToast(t); setTimeout(() => setToast(''), 3500) }

  const shortcut = async () => say((await desktop.createShortcut()).message)

  // 요청은 "업데이트 요구사항" 전체방에 "[업데이트 요청] ..." 메시지로 남긴다 (없으면 방을 만든다)
  const sendRequest = async (text) => {
    let room = rooms.find((r) => r.name === REQUEST_ROOM && r.type === 'open')
    if (!room) {
      const { data, error } = await supabase.from('rooms')
        .insert({ name: REQUEST_ROOM, type: 'open', description: '큐엠톡 개선 요청을 남겨 주세요', created_by: me.id }).select().single()
      if (error) return say('요청을 보내지 못했어요: ' + error.message)
      room = data
    }
    const { error } = await supabase.from('messages').insert({ room_id: room.id, user_id: me.id, body: `[업데이트 요청] ${text}` })
    say(error ? '요청을 보내지 못했어요: ' + error.message : '요청을 보냈어요. 정리해서 반영할게요.')
  }

  return (
    <div className="topbar">
      <span className="tb-brand"><img src={mark} alt="" />큐엠톡{version && <small>v{version}</small>}</span>
      {toast && <span className="tb-toast" role="status">{toast}</span>}
      <span className="sp" />
      <button className="tb" onClick={() => setAsking(true)}><SparkIcon />업데이트 요청하기</button>
      {desktop?.createShortcut && <button className="tb" onClick={shortcut}><DesktopIcon />바탕화면 바로가기</button>}
      <button className="tb icon" onClick={toggleTheme} aria-label={theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'} title={theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'}>
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </button>
      {asking && <RequestDialog onClose={() => setAsking(false)} onSend={sendRequest} />}
    </div>
  )
}

function RequestDialog({ onClose, onSend }) {
  const [text, setText] = useState('')
  return (
    <Modal title="업데이트 요청하기" ok="보내기" onClose={onClose} onSubmit={() => (text.trim() ? onSend(text.trim()) : false)}>
      <p className="muted small" style={{ margin: 0 }}>바꾸고 싶은 점, 불편한 점, 새로 있었으면 하는 기능을 적어 주세요. 모아서 정리한 뒤 업데이트에 반영해요.</p>
      <textarea id="req-text" className="f" rows={5} autoFocus maxLength={1000} value={text} onChange={(e) => setText(e.target.value)}
        placeholder="예: 캘린더에서 현장별로 색을 따로 보고 싶어요" />
    </Modal>
  )
}
