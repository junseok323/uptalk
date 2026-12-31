// 업무 탭 맨 위: [재하시험 사진] [계측기기 사진]. 여러 장 찍고(sitecam.jsx) 저장을 누르면 한꺼번에 갤러리 저장 + 서버로 보내고, PC 폴더에 들어갔는지까지 보여 준다
import { useEffect, useState } from 'react'
import { PHOTO_KINDS, sendSitePhoto, photoName, useMyPhotos, OWN, photoOwn } from '../photos.js'
import { saveToGallery } from '../platform.js'
import { Thumb } from '../Photo.jsx'
import { CameraIcon } from '../Icons.jsx'
import SiteCam from './sitecam.jsx'
import PhotoShortcuts from './photoshortcuts.jsx'

// 이번 실행에서 찍은 것. 화면(탭)을 옮겨도 보내기와 '못 보냈어요'가 사라지지 않게 화면 밖에 둔다
// {id, kind, file, at, src, state:'up'|'fail'|'sent', error, gallery, row}
let seq = 0
let queue = []
const subs = new Set()
const setQueue = (q) => { queue = q; subs.forEach((f) => f(q)) }
const patch = (id, f) => setQueue(queue.map((x) => (x.id === id ? { ...x, ...f } : x)))
// 서버로 보내기: 한꺼번에 많이 찍어도 3장씩 나눠 보낸다
const waiting = []
let running = 0
function pump() {
  while (running < 3 && waiting.length) {
    const { it, me, who } = waiting.shift()
    running++
    sendSitePhoto(it.kind, it.file, me, who, it.at)
      .then((row) => patch(it.id, { state: 'sent', row }))
      .catch((e) => { patch(it.id, { state: 'fail', error: e?.message || String(e) }); navigator.vibrate?.([80, 60, 80]) })
      .finally(() => { running--; pump() })
  }
}
// 갤러리 저장은 사진을 통째로 메모리에 올리므로 한 장씩
let gallery = Promise.resolve()

export default function SitePhotos({ me, profiles, req, onReq }) {
  const [, redraw] = useState(0)
  useEffect(() => { const f = () => redraw((x) => x + 1); subs.add(f); return () => { subs.delete(f) } }, [])
  const [rows, reload, ready] = useMyPhotos(me, true)
  const [open, setOpen] = useState(false)
  const [own, setOwn] = useState(false) // 개별 저장(내 PC로) 켜짐?
  useEffect(() => { photoOwn().then(setOwn) }, [])
  const [cam, setCam] = useState(null) // 찍는 중인 종류
  // 바탕화면 바로가기로 들어왔으면 바로 카메라. 다른 종류를 찍던 중이면 찍은 사진을 저장하고 바꾼다 (SiteCam 의 key)
  useEffect(() => { if (req) { if (PHOTO_KINDS[req.kind]) setCam(req.kind); onReq() } }, [req]) // eslint-disable-line
  const who = profiles?.[me.id]?.name || ''
  const sentCount = queue.filter((x) => x.state === 'sent').length
  useEffect(() => { if (sentCount) reload() }, [sentCount, reload])
  const send = (it) => { patch(it.id, { state: 'up', error: '' }); waiting.push({ it, me, who }); pump() }
  // 찍은 묶음을 한 번에: 갤러리 저장 + 서버로 보내기
  const saveAll = (kind, shots) => {
    if (!shots.length) return
    const items = shots.map((x) => ({ id: ++seq, kind, file: x.file, at: x.at, src: x.src, state: 'up', gallery: null }))
    setQueue([...items.slice().reverse(), ...queue])
    setOpen(true)
    items.forEach((it) => {
      gallery = gallery.then(() => saveToGallery(it.file, PHOTO_KINDS[kind].album, photoName(kind, who, it.at)))
        .catch((e) => ({ ok: false, error: e?.message || String(e) })).then((g) => patch(it.id, { gallery: g }))
      send(it)
    })
  }
  const fails = queue.filter((x) => x.state === 'fail')
  const rowOf = (it) => (it.row && rows.find((r) => r.id === it.row.id)) || it.row
  // 서버에 있는 오늘 사진 중 이번 실행에서 찍지 않은 것도 상태를 보여 준다
  const mine = new Set(queue.map((x) => x.row?.id).filter(Boolean))
  const today = new Date().toDateString()
  const older = rows.filter((r) => !mine.has(r.id) && new Date(r.shot_at).toDateString() === today)
  const waitPc = [...queue.map(rowOf).filter(Boolean), ...older].filter((r) => !r.saved_at).length
  const st = (r, it) => {
    if (it?.state === 'up') return <span className="sp-st up">보내는 중…</span>
    if (it?.state === 'fail') return <span className="sp-st bad">못 보냈어요</span>
    if (r?.saved_at) return <span className="sp-st ok">PC 폴더에 저장됨 ✓</span>
    if (r?.error) return <span className="sp-st bad">PC 저장 실패: {r.error}</span>
    return <span className="sp-st wait">서버 도착 · {r?.saved_path === OWN ? '내 PC' : '회사 PC'} 저장 기다리는 중</span>
  }
  return (
    <div className="sitephotos">
      {cam && <SiteCam key={cam} title={PHOTO_KINDS[cam].label} onSave={(shots) => saveAll(cam, shots)} onClose={() => setCam(null)} />}
      <div className="sp-btns">
        {Object.entries(PHOTO_KINDS).map(([k, v]) => (
          <button key={k} className={`sp-btn ${k}`} disabled={ready === false} onClick={() => setCam(k)}><CameraIcon />{v.label}</button>
        ))}
      </div>
      {ready !== false && <p className="sp-note">{own ? '개별 저장: 내 PC 큐엠톡으로 들어가요' : '찍은 사진은 회사 PC 폴더로 들어가요'}</p>}
      {ready === false && <p className="sp-note bad">서버 준비(SQL 실행)가 끝나면 쓸 수 있어요.</p>}
      <PhotoShortcuts />
      {fails.length > 0 && (
        <div className="sp-alert" role="alert">
          <b>사진 {fails.length}장을 못 보냈어요.</b>{fails.every((x) => x.gallery?.ok) && ' 갤러리에는 저장돼 있어요.'}
          <button onClick={() => fails.forEach(send)}>다시 보내기</button>
        </div>
      )}
      {(queue.length > 0 || older.length > 0) && (
        <button className="sp-sum" onClick={() => setOpen((x) => !x)}>
          오늘 찍은 사진 {queue.length + older.length}장{waitPc > 0 ? ` · PC 저장 대기 ${waitPc}장` : ' · 모두 PC에 저장됨 ✓'} <span>{open ? '접기' : '보기'}</span>
        </button>
      )}
      {open && (
        <div className="sp-list">
          {queue.map((it) => {
            const r = rowOf(it)
            return (
              <div key={'q' + it.id} className="sp-item">
                <img src={it.src} alt="" />
                <span>
                  <b>{PHOTO_KINDS[it.kind].short}</b> {it.at.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
                  {st(r, it)}
                  {it.error && <small className="bad">{it.error}</small>}
                  {it.gallery && !it.gallery.ok && <small className="warn">갤러리 저장 안 됨: {it.gallery.error}</small>}
                  {it.gallery?.ok && <small>갤러리 저장됨</small>}
                </span>
                {it.state === 'fail' && <button className="ta pri" onClick={() => send(it)}>다시 보내기</button>}
              </div>
            )
          })}
          {older.map((r) => (
            <div key={'r' + r.id} className="sp-item">
              <Thumb url={r.url} alt="" />
              <span><b>{PHOTO_KINDS[r.kind]?.short}</b> {new Date(r.shot_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}{st(r)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
