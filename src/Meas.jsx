// [현장 데이터 즉시 확인]: 누르면 바로 계측 점검을 요청하고, 계측 점검 PC가 전체 현장을 훑은 결과를 보여 준다.
// 결과는 전체채팅방에도 올라간다. PC에서는 '이 PC를 계측 점검 PC로 쓰기'와 계측 사이트 로그인도 여기서 한다.
import { useEffect, useState } from 'react'
import { Modal } from './Dialogs.jsx'
import { desktop } from './util.js'
import { openUrl } from './platform.js'
import { askMeas, useMeasRow, canMeasure, measPcOn, setMeasPc } from './meas.js'

const Gauge = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M3 15l4-5 3 3 4-6 3 4" /><path d="M3 3v14h14" /></svg>
)

export function MeasButton({ me, mobile, top, quick }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {top ? <button className="tb tb-meas" onClick={() => setOpen(true)} title="전체 현장 계측 데이터를 지금 바로 점검하고 전체채팅방에 올려요"><Gauge />현장 데이터 즉시 확인</button>
        : quick ? <button onClick={() => setOpen(true)}><Gauge />데이터 확인</button>
        : mobile
        ? <button className="measbtn" onClick={() => setOpen(true)}><Gauge /><b>현장 데이터 확인</b><small>지금 바로 점검</small></button>
        : <button className="btn ghost" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setOpen(true)} title="전체 현장을 지금 바로 점검하고 전체채팅방에 올려요"><Gauge /> 현장 데이터 즉시 확인</button>}
      {open && <MeasDialog me={me} onClose={() => setOpen(false)} />}
    </>
  )
}

// [계측기기 테스트]: 계측기기 테스트 사이트를 연다 (업무 화면, 현장 데이터 즉시 확인 옆)
export const GEAR_TEST_URL = 'https://qmcat.synology.me/'
const Tool = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><rect x="3" y="4" width="14" height="10" rx="1.5" /><path d="M7 17h6M10 14v3M6 9h2l1-2 2 4 1-2h2" /></svg>
)
export function GearTestButton({ mobile }) {
  if (mobile) return <button className="measbtn" onClick={() => openUrl(GEAR_TEST_URL)}><Tool /><b>계측기기 테스트</b><small>테스트 사이트 열기</small></button>
  return <a className="btn ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }} href={GEAR_TEST_URL} target="_blank" rel="noreferrer" title="계측기기 테스트 사이트를 브라우저로 열어요"><Tool /> 계측기기 테스트</a>
}

function MeasDialog({ me, onClose }) {
  const [id, setId] = useState(null)
  const [err, setErr] = useState('')
  const [waited, setWaited] = useState(0)
  const row = useMeasRow(id)
  const start = () => { setErr(''); setId(null); setWaited(0); askMeas(me).then((r) => setId(r.id), (e) => setErr(/meas_checks/.test(e?.message || '') ? '서버 설정(SQL)이 아직이에요. 관리자에게 알려 주세요.' : e?.message || String(e))) }
  useEffect(start, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (row?.status !== 'pending') return; const t = setInterval(() => setWaited((x) => x + 1), 1000); return () => clearInterval(t) }, [row?.status])
  const st = row?.status
  return (
    <Modal title="현장 데이터 즉시 확인" ok="닫기" hideCancel wide onClose={onClose} onSubmit={() => true}>
      {err ? <p className="small" style={{ margin: 0, color: '#e5534b' }}>{err}</p>
        : !row || st === 'pending' ? <div className="measwait">
            <span className="spin" aria-hidden />
            <p style={{ margin: 0 }}>계측 점검 PC에 점검을 요청했어요.</p>
            {waited >= 40 && <p className="small" style={{ margin: 0, color: '#c77700' }}>아직 아무 PC도 맡지 않았어요. 회사의 계측 점검 PC에서 큐엠톡이 켜져 있는지 한번 확인 부탁드려요. 켜지면 바로 점검해요.</p>}
          </div>
        : st === 'running' ? <div className="measwait">
            <span className="spin" aria-hidden />
            <p style={{ margin: 0 }}>전체 현장을 점검하고 있어요. 보통 30초쯤 걸려요.</p>
            {row.progress && <p className="muted small" style={{ margin: 0 }}>{row.progress}</p>}
          </div>
        : st === 'failed' ? <div>
            <p style={{ margin: '0 0 8px', color: '#e5534b' }}>점검을 못 했어요: {row.error || '알 수 없는 문제'}</p>
            <button type="button" className="btn ghost small" onClick={start}>다시 점검</button>
          </div>
        : <div>
            <pre className="measbody">{row.body}</pre>
            <p className="muted small" style={{ margin: '6px 0 0' }}>전체채팅방에도 올렸어요. <button type="button" className="btn ghost small" onClick={start}>다시 점검</button></p>
          </div>}
      {canMeasure() && <MeasPcSetting />}
    </Modal>
  )
}

// PC 전용: 이 PC를 계측 점검 PC로
function MeasPcSetting() {
  const [on, setOn] = useState(measPcOn)
  const [login, setLogin] = useState(null) // null: 확인 전, true/false
  useEffect(() => { if (on) desktop.measStatus?.().then((r) => setLogin(!!r?.ok)) }, [on])
  const toggle = (v) => { setMeasPc(v); setOn(v) }
  const doLogin = async () => { const r = await desktop.measLogin(); setLogin(!!r?.ok) }
  return (
    <details className="measpc" open={on && login === false}>
      <summary className="small">계측 점검 PC 설정 {on ? (login === false ? '· 로그인 필요' : '· 이 PC가 맡고 있어요') : ''}</summary>
      <label className="inline small"><input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} /> 이 PC를 계측 점검 PC로 쓰기 (회사에서 한 대만 켜 두세요)</label>
      <p className="muted small" style={{ margin: 0 }}>누가 [현장 데이터 즉시 확인]을 누르면 이 PC의 큐엠톡이 계측 사이트를 조회만 해서 결과를 전체채팅방에 올려요. 이 PC에서 큐엠톡이 켜져 있어야 하고, 계측 사이트에 한 번 로그인해 두어야 해요.</p>
      {on && <p className="small" style={{ margin: 0 }}>
        <button type="button" className="btn ghost small" onClick={doLogin}>계측 사이트 로그인</button>{' '}
        {login === true ? <span style={{ color: '#2e9e5b' }}>로그인돼 있어요</span> : login === false ? <span style={{ color: '#e5534b' }}>로그인이 필요해요. 버튼을 눌러 뜬 창에서 직접 로그인한 뒤 창을 닫아 주세요.</span> : null}
      </p>}
    </details>
  )
}
