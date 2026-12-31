// 큐엠톡 메시지(글·사진·파일, 사진 묶음은 모두)를 카톡으로 내보내기 (PC·휴대폰 공용)
// 휴대폰은 카톡이나 공유 목록을 바로 연다. PC 카톡에는 바로 보내는 길이 없어서, 파일을 복사하고 카톡을 연 뒤 직원이 대화방에 붙여넣는다
import { desktop } from './util.js'
import { openableAll } from './fileurl.js'
import { isAndroid, shareOut } from './platform.js'

export const canKakao = (ms) => ms.some((m) => m.body || m.file_url)
const NEED = '큐엠톡 프로그램이 새 버전으로 바뀌면 돼요. 잠시 뒤 맨 위 [업데이트]를 눌러 주세요.'

// 결과 { ok, note }. note 는 직원에게 보여 줄 말 (없을 수 있다)
export async function toKakao(ms) {
  const text = ms.map((x) => x.body).filter(Boolean).join('\n')
  const files = ms.filter((x) => x.file_url).map((x) => ({ url: x.file_url, name: x.file_name, type: x.file_type }))
  if (desktop) {
    if (!files.length) {
      try { await navigator.clipboard.writeText(text) } catch { return { ok: false, note: '복사하지 못했어요. 다시 눌러 주세요.' } }
      const r = await desktop.openKakao?.().catch(() => null)
      return { ok: true, note: paste('글', r?.kakao) }
    }
    if (!desktop.copyFiles) return { ok: false, note: NEED }
    const urls = await openableAll(files.map((f) => f.url))
    const r = await desktop.copyFiles({ files: files.map((f, i) => ({ url: urls[i], name: f.name })) }).catch((e) => ({ ok: false, error: e?.message }))
    if (!r?.ok) return { ok: false, note: `${r?.error || '파일을 복사하지 못했어요'}. 다시 눌러 주세요.` }
    return { ok: true, note: paste(files.length > 1 ? `파일 ${files.length}개` : '파일', r.kakao) }
  }
  const r = await shareOut({ text, files })
  if (r.how === 'chooser') return { ok: true, note: '카톡이 없어서 공유 목록을 띄웠어요.' }
  if (r.how === 'copied') return { ok: true, note: isAndroid ? '복사했어요. 카톡에 붙여넣어 주세요. (앱을 업데이트하면 카톡으로 바로 보내져요)' : '복사했어요. 카톡에 붙여넣어 주세요.' }
  if (!r.ok) return { ok: false, note: r.error ? '카톡으로 보내지 못했어요: ' + r.error : '' }
  return { ok: true, note: '' }
}
const paste = (what, opened) => `${what}${what === '글' ? '을' : '를'} 복사했어요. ${opened ? '' : '카톡을 열고 '}보낼 대화방에서 Ctrl+V를 누르세요.`
