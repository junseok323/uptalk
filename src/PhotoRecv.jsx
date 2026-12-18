// PC: '현장 사진 받는 PC' 켜기·폴더 바꾸기. 켜 둔 PC가 휴대폰에서 찍은 재하시험·계측기기 사진을 날짜 폴더에 넣는다
import { useEffect, useState } from 'react'
import { Modal } from './Dialogs.jsx'
import { CameraIcon } from './Icons.jsx'
import { desktop } from './util.js'
import { supabase } from './supabase.js'
import { PHOTO_KINDS, recvConf, setRecvConf, canReceive } from './photos.js'

export function PhotoRecvButton({ isManager }) {
  const [open, setOpen] = useState(false)
  const [conf, setConf] = useState(recvConf)
  const [wait, setWait] = useState(0)
  useEffect(() => { const h = () => setConf(recvConf()); window.addEventListener('qm-photo-recv', h); return () => window.removeEventListener('qm-photo-recv', h) }, [])
  useEffect(() => {
    if (!canReceive() || !(isManager || conf?.on)) return
    const load = async () => { const r = await supabase.from('site_photos').select('id', { count: 'exact', head: true }).is('saved_at', null); if (!r.error) setWait(r.count || 0) }
    load()
    const c = supabase.channel('qm-photo-count').on('postgres_changes', { event: '*', schema: 'public', table: 'site_photos' }, load).subscribe()
    return () => { supabase.removeChannel(c) }
  }, [isManager, conf?.on])
  if (!canReceive() || !(isManager || conf?.on)) return null
  return (
    <>
      <button className={`tb ${conf?.on ? 'on' : ''}`} onClick={() => setOpen(true)} title="휴대폰에서 찍은 현장 사진을 이 PC 폴더로 받아요">
        <CameraIcon />사진 받기 {conf?.on ? (wait ? `· 대기 ${wait}` : '켜짐') : '꺼짐'}
      </button>
      {open && <PhotoRecvDialog onClose={() => setOpen(false)} />}
    </>
  )
}

function PhotoRecvDialog({ onClose }) {
  const c0 = recvConf() || {}
  const [on, setOn] = useState(!!c0.on)
  const [dirs, setDirs] = useState({ load: c0.dirs?.load || PHOTO_KINDS.load.dir, gear: c0.dirs?.gear || PHOTO_KINDS.gear.dir })
  const pick = async (k) => { const d = await desktop.pickFolder?.(dirs[k]); if (d) setDirs({ ...dirs, [k]: d }) }
  return (
    <Modal title="현장 사진 받는 PC" ok="저장" onClose={onClose} onSubmit={() => setRecvConf({ on, dirs })}>
      <label className="inline"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> 이 PC로 현장 사진 받기</label>
      <p className="muted small" style={{ margin: 0 }}>휴대폰 업무 탭의 [재하시험 사진]·[계측기기 사진]으로 찍은 사진이 아래 폴더의 날짜 폴더(예: 2026-12-18)에 들어가요. 회사에서 한 PC만 켜 두세요. 이 PC가 꺼져 있던 동안 찍은 사진은 켜질 때 들어와요.</p>
      {Object.entries(PHOTO_KINDS).map(([k, v]) => (
        <label key={k}>{v.label} 폴더
          <span className="phonerow"><input className="f" value={dirs[k]} onChange={(e) => setDirs({ ...dirs, [k]: e.target.value })} />
            {desktop?.pickFolder && <button type="button" className="btn ghost small" onClick={() => pick(k)}>고르기</button>}</span>
        </label>
      ))}
    </Modal>
  )
}
