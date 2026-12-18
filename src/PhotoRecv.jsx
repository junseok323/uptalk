// PC: '현장 사진 받는 PC' 켜기·폴더 바꾸기. 켜 둔 PC가 휴대폰에서 찍은 재하시험·계측기기 사진을 날짜 폴더에 넣는다
import { useEffect, useState } from 'react'
import { Modal } from './Dialogs.jsx'
import { CameraIcon } from './Icons.jsx'
import { desktop } from './util.js'
import { supabase } from './supabase.js'
import { PHOTO_KINDS, recvConf, setRecvConf, canReceive, recvMode, pendingQuery, photoOwn, setPhotoOwn } from './photos.js'

export function PhotoRecvButton({ isManager, me }) {
  const [open, setOpen] = useState(false)
  const [conf, setConf] = useState(recvConf)
  const [wait, setWait] = useState(0)
  useEffect(() => { const h = () => setConf(recvConf()); window.addEventListener('qm-photo-recv', h); return () => window.removeEventListener('qm-photo-recv', h) }, [])
  const mode = recvMode(conf)
  useEffect(() => {
    if (!canReceive() || mode === 'off' || !me?.id) return
    const load = async () => { const r = await pendingQuery(supabase.from('site_photos').select('id', { count: 'exact', head: true }), mode, me.id); if (!r.error) setWait(r.count || 0) }
    load()
    const c = supabase.channel('qm-photo-count').on('postgres_changes', { event: '*', schema: 'public', table: 'site_photos' }, load).subscribe()
    return () => { supabase.removeChannel(c) }
  }, [mode, me?.id])
  if (!canReceive()) return null
  const label = mode === 'all' ? '사진 받기' : mode === 'own' ? '개별 저장' : isManager ? '사진 받기' : '개별 저장'
  return (
    <>
      <button className={`tb ${mode !== 'off' ? 'on' : ''}`} onClick={() => setOpen(true)} title="휴대폰에서 찍은 현장 사진을 이 PC 폴더로 받아요">
        <CameraIcon />{label} {mode !== 'off' ? (wait ? `· 대기 ${wait}` : '켜짐') : '꺼짐'}
      </button>
      {open && <PhotoRecvDialog isManager={isManager} onClose={() => setOpen(false)} />}
    </>
  )
}

function PhotoRecvDialog({ isManager, onClose }) {
  const c0 = recvConf() || {}
  const [mode, setMode] = useState(recvMode(c0))
  const [err, setErr] = useState('')
  const def = (k) => (c0.on || c0.dirs?.[k] ? c0.dirs?.[k] || PHOTO_KINDS[k].dir : isManager ? PHOTO_KINDS[k].dir : '')
  const [dirs, setDirs] = useState({ load: def('load'), gear: def('gear') })
  useEffect(() => { photoOwn().then((o) => { if (o && recvMode(c0) === 'off') setMode('own') }) }, []) // eslint-disable-line
  const [recent, setRecent] = useState(null)
  useEffect(() => { supabase.from('site_photos').select('id,kind,file_name,shot_at,saved_at,saved_path,error').order('shot_at', { ascending: false }).limit(12).then((r) => setRecent(r.data || [])) }, [])
  const pick = async (k) => { const d = await desktop.pickFolder?.(dirs[k] || undefined); if (d) setDirs({ ...dirs, [k]: d }) }
  const save = () => {
    if (mode !== 'off' && (!dirs.load || !dirs.gear)) { setErr('사진을 넣을 폴더 두 곳을 골라 주세요.'); return false }
    // 계정에 개별 저장 여부를 적는다 (휴대폰이 사진을 올릴 때 이걸 보고 내 PC로 보낸다).
    setPhotoOwn(mode === 'own').then((r) => r?.error && alert('개별 저장 설정을 서버에 저장하지 못했어요. 다시 시도해 주세요.'))
    setRecvConf({ on: mode === 'all', own: mode === 'own', dirs })
  }
  return (
    <Modal title="현장 사진 받는 PC" ok="저장" onClose={onClose} onSubmit={save}>
      <div className="recvmode">
        {isManager && <label className="inline"><input type="radio" name="recvmode" checked={mode === 'all'} onChange={() => setMode('all')} /> <b>이 PC로 모든 직원 사진 받기</b> (회사 PC, 기본)</label>}
        <label className="inline"><input type="radio" name="recvmode" checked={mode === 'own'} onChange={() => setMode('own')} /> <b>개별 저장</b>: 내가 찍은 사진만 이 PC로 받기</label>
        <label className="inline"><input type="radio" name="recvmode" checked={mode === 'off'} onChange={() => setMode('off')} /> 받지 않기{!isManager && ' (내 사진은 회사 PC로 가요)'}</label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        {mode === 'own' ? '개별 저장을 켜면 내가 휴대폰으로 찍은 사진은 회사 PC가 아니라 이 PC의 아래 폴더로 들어가요. 이 PC에서 큐엠톡이 켜져 있을 때 들어오고, 꺼져 있던 동안 찍은 사진은 켜질 때 들어와요.'
          : '휴대폰 업무 탭의 [재하시험 사진]·[계측기기 사진]으로 찍은 사진이 아래 폴더의 날짜 폴더(예: 2026-12-18)에 들어가요. 개별 저장을 켠 직원의 사진은 빼고 받아요. 회사에서 한 PC만 켜 두세요.'}
      </p>
      {mode !== 'off' && Object.entries(PHOTO_KINDS).map(([k, v]) => (
        <label key={k}>{v.label} 폴더
          <span className="phonerow"><input className="f" value={dirs[k]} placeholder="[고르기]로 폴더를 골라 주세요" onChange={(e) => setDirs({ ...dirs, [k]: e.target.value })} />
            {desktop?.pickFolder && <button type="button" className="btn ghost small" onClick={() => pick(k)}>고르기</button>}</span>
        </label>
      ))}
      {recent?.length > 0 && <div className="recvlog">
        <b className="small">최근 사진</b>
        {recent.map((r) => (
          <div key={r.id} className="small" title={r.saved_path || r.error || ''}>
            <span>{PHOTO_KINDS[r.kind]?.short || r.kind}</span> <span className="muted">{r.file_name}</span>{' '}
            {r.saved_at ? <span style={{ color: '#2e9e5b' }}>저장됨: {r.saved_path}</span> : r.error ? <span style={{ color: '#e5534b' }}>실패: {r.error}</span> : r.saved_path === '@own' ? <span className="muted">개별 저장 대기</span> : <span className="muted">대기 중</span>}
          </div>
        ))}
      </div>}
      {err && <p className="small" style={{ margin: 0, color: '#e5534b' }}>{err}</p>}
    </Modal>
  )
}
