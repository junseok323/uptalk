// 사진 묶음: 같은 사람이 잇달아 보낸 사진(글·답장 없이)은 카톡처럼 한 말풍선 격자로 보여준다.
// DB 는 그대로 (사진 한 장 = 메시지 하나). 보여줄 때만 묶어서, 예전 사진·PC·폰·아이폰 모두 똑같이 묶인다.
import { isPhoto } from './filetype.js'
const GAP = 3 * 60e3 // 앞 사진과 3분 안에 온 것만 같은 묶음
const MAX = 30
export const isPlainImg = (m) => !!m?.file_url && isPhoto(m.file_type, m.file_name) && !m.body && !m.reply_to && !m.event_id
// heads: 묶음 첫 메시지 id -> [묶음 메시지들], skip: 첫 메시지가 대신 보여주는 나머지 id
export function galleries(list) {
  const heads = new Map(), skip = new Set()
  let cur = null
  for (let i = 0; i < (list || []).length; i++) {
    const m = list[i], p = list[i - 1]
    const join = cur && isPlainImg(m) && p && isPlainImg(p) && p.user_id === m.user_id && cur.length < MAX &&
      new Date(m.created_at) - new Date(p.created_at) < GAP && new Date(m.created_at).toDateString() === new Date(p.created_at).toDateString()
    if (join) { cur.push(m); skip.add(m.id); continue }
    cur = isPlainImg(m) ? [m] : null
    if (cur) heads.set(m.id, cur)
  }
  for (const [id, g] of heads) if (g.length < 2) heads.delete(id)
  return { heads, skip }
}
