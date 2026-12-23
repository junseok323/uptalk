import { supabase } from './supabase.js'

// 사진 미리보기(저용량): 채팅·사진 모음에는 이걸 보여주고, 눌러서 크게 볼 때만 원본을 받는다.
// 미리보기가 있는 사진은 원본을 '<내 id>/p/...' 에, 미리보기를 '<내 id>/t/....jpg' 에 올린다.
// 그래서 file_url 만 보고 미리보기 주소를 알 수 있다 (DB 를 바꾸지 않아도 된다).
// 예전 사진·작은 사진·GIF 는 미리보기가 없어서 원본을 그대로 보여준다.
const THUMB_SIDE = 480 // 긴 변 px (말풍선 240px × 화면 배율 2)
const THUMB_MIN = 120 * 1024 // 이보다 작은 사진은 원본이 곧 미리보기

async function makeThumb(file) {
  if (!file.type?.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml' || file.size < THUMB_MIN) return null
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const k = Math.min(1, THUMB_SIDE / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k))
    const g = c.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height) // 투명 PNG 가 검게 나오지 않게
    g.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close?.()
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.7))
    return blob && blob.size < file.size ? blob : null
  } catch { return null }
}

// 동영상 첫 화면 사진: 영상을 0.1초쯤으로 넘겨 그 장면을 jpg 로 만든다 (못 만들면 null, 그래도 영상은 보낸다)
function makeVideoThumb(file) {
  if (!file.type?.startsWith('video/')) return Promise.resolve(null)
  return new Promise((resolve) => {
    const v = document.createElement('video')
    const src = URL.createObjectURL(file)
    let done = false
    const end = (b) => { if (done) return; done = true; clearTimeout(timer); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(src); resolve(b) }
    const timer = setTimeout(() => end(null), 8000)
    v.muted = true; v.playsInline = true; v.preload = 'auto'
    v.onerror = () => end(null)
    v.onloadeddata = () => { try { v.currentTime = Math.min(0.1, (v.duration || 1) / 2) } catch { end(null) } }
    v.onseeked = () => {
      try {
        const k = Math.min(1, THUMB_SIDE / Math.max(v.videoWidth || 1, v.videoHeight || 1))
        const c = document.createElement('canvas')
        c.width = Math.max(1, Math.round(v.videoWidth * k)); c.height = Math.max(1, Math.round(v.videoHeight * k))
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
        c.toBlob((b) => end(b), 'image/jpeg', 0.7)
      } catch { end(null) }
    }
    v.src = src
  })
}

// 채팅 파일·사진 올리기 (PC·휴대폰 공용). messages 에 넣을 file_* 값을 돌려준다
export async function uploadFile(file, userId) {
  // 저장소 주소에는 한글 등 영문이 아닌 글자를 쓸 수 없다 (견적서.xlsx 같은 파일이 'Invalid key' 로 실패했다).
  // 주소에는 영문·숫자만 남기고, 원래 이름은 file_name 으로 메시지에 그대로 저장한다
  const dot = file.name.lastIndexOf('.')
  const ext = dot > 0 ? file.name.slice(dot + 1).replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toLowerCase() : ''
  const base = (dot > 0 ? file.name.slice(0, dot) : file.name).replace(/[^A-Za-z0-9._-]/g, '_').replace(/_+/g, '_').replace(/^[_.]+|[_.]+$/g, '').slice(-60)
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}${base ? '-' + base : ''}${ext ? '.' + ext : ''}`
  const bucket = supabase.storage.from('files')
  const thumb = file.type?.startsWith('video/') ? await makeVideoThumb(file) : await makeThumb(file)
  const path = thumb ? `${userId}/p/${name}` : `${userId}/${name}`
  const [up] = await Promise.all([
    bucket.upload(path, file, { contentType: file.type || 'application/octet-stream' }),
    thumb ? bucket.upload(`${userId}/t/${name}.jpg`, thumb, { contentType: 'image/jpeg' }) : null
  ])
  if (up.error) throw up.error
  // 미리보기만 실패하면 그대로 보낸다: 받는 쪽은 미리보기를 못 찾으면 원본을 보여준다
  return meta(file, bucket.getPublicUrl(path).data.publicUrl)
}
const meta = (file, url) => ({ file_url: url, file_name: file.name, file_size: file.size, file_type: file.type || 'application/octet-stream' })

// 사진 메시지의 미리보기 주소 (없으면 원본 주소)
const P_RE = /(\/storage\/v1\/object\/public\/files\/[^/?#]+)\/p\/([^?#]+)/
export const thumbUrl = (url) => (url && P_RE.test(url) ? url.replace(P_RE, '$1/t/$2.jpg') : url)
export const hasThumb = (url) => !!url && P_RE.test(url)

export const sizeText = (n) => {
  if (!n && n !== 0) return ''
  if (n < 1024) return `${n}B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)}KB`
  return `${(n / 1024 / 1024).toFixed(1)}MB`
}

// 여러 파일 한꺼번에: 3개씩 동시에 올리고, 다 올린 순서대로 돌려준다 (사진 묶음이 고른 순서대로 보이게)
// 결과: [{ file, meta } | { file, error }]
export async function uploadMany(files, userId, prep = (f) => f, onProgress) {
  const out = new Array(files.length)
  let next = 0, done = 0
  const work = async () => {
    while (next < files.length) {
      const i = next++
      try {
        const f = await prep(files[i])
        if (f.size > 50 * 1024 * 1024) throw new Error('50MB 보다 큰 파일은 보낼 수 없어요.')
        out[i] = { file: f, meta: await uploadFile(f, userId) }
      } catch (error) { out[i] = { file: files[i], error } }
      onProgress?.(++done, files.length)
    }
  }
  await Promise.all([work(), work(), work()])
  return out
}
