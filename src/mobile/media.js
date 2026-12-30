// 휴대폰 채팅: 사진 원본, 위치, 음성 녹음
// 사진은 줄이지 않고 원본 그대로 보낸다 (채팅방에는 files.js 의 저용량 미리보기가 보인다).
// 아이폰 HEIC 처럼 PC·안드로이드에서 안 열리는 사진만 같은 크기의 JPEG 로 바꾼다
const OPENS = /^image\/(jpeg|jpg|png|gif|webp|bmp|avif|svg\+xml)$/
const MAX_PX = 16777216 // 아이폰 캔버스 한도 (1600만 화소). 넘으면 빈 사진이 나온다
export async function originalImage(f) {
  if (!f.type?.startsWith('image/') || OPENS.test(f.type)) return f
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' })
    const k = Math.min(1, Math.sqrt(MAX_PX / (bmp.width * bmp.height)))
    const c = document.createElement('canvas')
    c.width = Math.floor(bmp.width * k); c.height = Math.floor(bmp.height * k)
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close?.()
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95))
    return blob ? new File([blob], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : f
  } catch { return f }
}

// 위치 메시지: 첫 줄 '📍 위치 공유', 둘째 줄 카카오맵 링크 (PC 에서는 그냥 링크로 보인다)
export const LOC_HEAD = '📍 위치 공유'
export function getLocation({ maximumAge = 30000 } = {}) {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('이 기기는 위치를 지원하지 않아요'))
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      (e) => no(new Error(e.code === 1 ? '위치 권한을 허용해 주세요 (설정 > 앱 > 큐엠톡 > 권한)' : '위치를 찾지 못했어요')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge })
  })
}
export const locBody = ({ lat, lng }) => `${LOC_HEAD}\nhttps://map.kakao.com/link/map/공유한 위치,${lat.toFixed(6)},${lng.toFixed(6)}`
export function parseLoc(body) {
  if (!body?.startsWith(LOC_HEAD)) return null
  const m = body.match(/https:\/\/map\.kakao\.com\/link\/map\/[^,]*,(-?[\d.]+),(-?[\d.]+)/)
  return m ? { url: m[0], lat: +m[1], lng: +m[2] } : null
}

// 음성 메시지 녹음 (PC 와 같은 규칙: audio/webm, 파일명 음성메시지-시각.webm)
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || ''
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
  const chunks = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  rec.start(250)
  const t0 = Date.now()
  const stopAll = () => stream.getTracks().forEach((t) => t.stop())
  return {
    started: t0,
    cancel: () => { try { rec.stop() } catch {} stopAll() },
    finish: () => new Promise((ok) => {
      rec.onstop = () => {
        stopAll()
        const base = (rec.mimeType || 'audio/webm').split(';')[0]
        const ext = base.includes('mp4') ? 'm4a' : 'webm'
        const d = new Date(), p = (n) => String(n).padStart(2, '0')
        const name = `음성메시지-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`
        ok({ file: new File(chunks, name, { type: base }), secs: Math.round((Date.now() - t0) / 1000) })
      }
      rec.stop()
    })
  }
}
