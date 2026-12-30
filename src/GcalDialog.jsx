import { autoType } from './keypad.js'
import { useState } from 'react'
import { Modal } from './Dialogs.jsx'
import { PALETTE } from './EventDialog.jsx'
import { looksLikeGcal } from './gcal.js'

// 구글 캘린더 연결 창: 연결된 캘린더 목록 + 새로 연결
export default function GcalDialog({ me, gcal, onClose }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [color, setColor] = useState(PALETTE[5])
  const [shared, setShared] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const mine = (gcal.feeds || []).filter((f) => f.created_by === me.id)
  const others = (gcal.feeds || []).filter((f) => f.created_by !== me.id)

  const submit = () => {
    if (busy) return false
    if (!looksLikeGcal(url)) { setErr('구글 캘린더의 "iCal 형식의 비공개 주소"를 붙여 넣어 주세요. https://calendar.google.com/calendar/ical/… 로 시작하고 basic.ics 로 끝나요.'); return false }
    setBusy(true); setErr('')
    gcal.add({ name: name.trim() || '구글 캘린더', color, url, shared })
      .then(onClose)
      .catch((e) => setErr(e.message || String(e)))
      .finally(() => setBusy(false))
    return false
  }

  return (
    <Modal title="구글 캘린더 연결" ok={busy ? '확인하는 중…' : '연결'} onClose={onClose} onSubmit={submit}>
      {mine.length > 0 && <>
        <span className="lbl">내가 연결한 캘린더</span>
        {mine.map((f) => (
          <div key={f.id} className="cat">
            <span className="inline"><i style={{ background: f.color }} /> {f.name}{f.shared ? ' · 회사 공용' : ''}</span>
            <button type="button" className="link xs" onClick={() => gcal.remove(f.id).catch((e) => setErr(e.message))}>연결 끊기</button>
          </div>
        ))}
      </>}
      {others.length > 0 && <p className="muted small">회사 공용으로 연결된 캘린더: {others.map((f) => f.name).join(', ')}</p>}

      <details>
        <summary className="small">비공개 주소는 어디서 찾나요?</summary>
        <ol className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
          <li>PC 브라우저에서 구글 캘린더(calendar.google.com)를 엽니다.</li>
          <li>오른쪽 위 톱니바퀴 → 설정.</li>
          <li>왼쪽 "내 캘린더의 설정"에서 가져올 캘린더를 누릅니다.</li>
          <li>"캘린더 통합"의 <b>iCal 형식의 비공개 주소</b>를 복사해 아래에 붙여 넣습니다.</li>
        </ol>
      </details>
      <label>비공개 주소<input className="f" required autoFocus={autoType} value={url} onChange={(e) => setUrl(e.target.value)}
        placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" inputMode="url" autoComplete="off" spellCheck={false} /></label>
      <label>이름<input className="f" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 내 구글 캘린더, 회사 행사" /></label>
      <span className="lbl">색</span>
      <div className="swatches" role="radiogroup" aria-label="색">
        {PALETTE.map((c) => (
          <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={c}
            className={`sw ${color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
        ))}
      </div>
      <label className="inline"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> 회사 모두에게 보이기 (끄면 나만 봐요)</label>
      <p className="muted small">구글에서 일정을 고치거나 새로 만들면 10분 안에 큐엠톡에도 들어와요. 구글 일정은 큐엠톡에서 고칠 수 없어요.</p>
      {err && <p className="err small" role="alert">{err}</p>}
    </Modal>
  )
}
