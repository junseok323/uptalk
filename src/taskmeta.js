// 업무 마감 시각과 긴급 여부.
// DB 의 tasks 테이블은 마감을 날짜(due)로만 가지므로, 시각이 필요한 긴급 업무는
// title 마지막 줄에 "⏱<ISO 시각>!" 를 붙여 저장한다 (! = 긴급). 날짜만 있는 업무는 그날 18시 마감으로 본다.
import { pd, fmt } from './util.js'

// 진행 상태는 마지막 줄 "⁂a=<수락시각>,c=<완료시각>,f=1(보완 요청),k=1(지시자 확인)" 에 둔다 (시각은 초 단위 36진수)
const STATE = /\n⁂([^\n]*)$/
const META = /\n?⏱(\S+?)(!?)$/
export const END_HOUR = 18
export const FAIL_AFTER = 24 * 3600e3 // 기한 뒤 이만큼 지나면 실패
const enc = (d) => Math.floor(d / 1000).toString(36)
const safeDec = (v) => { try { return decodeURIComponent(v) } catch { return v } }
const dec = (v) => (v && v !== '1' ? new Date(parseInt(v, 36) * 1000) : null)

function split(raw) {
  let rest = raw || '', st = {}
  const sm = rest.match(STATE)
  if (sm) { rest = rest.slice(0, sm.index); for (const kv of sm[1].split(',')) { const [k, v] = kv.split('='); if (k) st[k] = v ?? '1' } }
  const m = rest.match(META)
  const text = m ? rest.slice(0, m.index) : rest
  return { text, due: m ? m[0].replace(/^\n/, '') : '', st }
}

export function parseTask(t) {
  const { text, due, st } = split(t.title)
  const m = due.match(/⏱(\S+?)(!?)$/)
  const [title, ...rest] = text.split('\n')
  let dueAt = null
  if (m && !isNaN(Date.parse(m[1]))) dueAt = new Date(m[1])
  else if (t.due) { dueAt = pd(t.due); dueAt.setHours(END_HOUR, 0, 0, 0) }
  const self = !t.created_by || t.created_by === t.assignee
  const acceptedAt = dec(st.a) || (self ? new Date(t.created_at || Date.now()) : null)
  const cancelled = st.x === '1', rejected = !!st.r && !acceptedAt
  // 실패: 지시받은 업무가 기한 하루가 지나도록 안 끝났거나, 지시자·관리자가 [실패]를 눌렀을 때 (z=0 은 실패 취소)
  // 서버(017)가 30분마다 z 를 붙이고 담당자에게 알린다. 붙기 전에도 화면에는 실패로 보인다
  const failedAt = st.z && st.z !== '0' ? dec(st.z) : null
  const failed = !t.done && !cancelled && !rejected && (st.z ? st.z !== '0'
    : !self && !!dueAt && Date.now() - dueAt.getTime() > FAIL_AFTER)
  return {
    title, memo: rest.join(' '), dueAt, urgent: !!(m && m[2]),
    self, acceptedAt, completedAt: dec(st.c), rework: st.f === '1', checked: st.k === '1',
    rejectedAt: dec(st.r), rejectReason: st.m ? safeDec(st.m) : '', cancelled,
    failed, failedAt, failMarked: !!st.z && st.z !== '0', failAcked: dec(st.y), // y = 담당자가 [실패 인정]을 누른 시각
    group: st.g || '', team: st.tm ? safeDec(st.tm) : '', // 팀 업무: 같은 묶음(g)의 팀원 몫 중 한 명이 수락하면 나머지는 서버(019)가 지운다
    status: t.done ? 'done' : st.r && !acceptedAt ? 'rejected' : acceptedAt ? 'doing' : 'wait'
  }
}

// 상태 바꾸기: patch = { a: Date|null, c: Date|null, f: bool, k: bool, r: Date|null(거절), m: string|null(거절 사유), x: bool(지시자가 취소), z: Date|'0'|null(실패), y: Date|null(실패 인정) }
export function withState(t, patch) {
  const { text, due, st } = split(t.title)
  const n = { ...st }
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === false || v === undefined) delete n[k]
    else n[k] = v === true ? '1' : typeof v === 'string' ? encodeURIComponent(v.slice(0, 200)) : enc(v)
  }
  const line = Object.entries(n).map(([k, v]) => `${k}=${v}`).join(',')
  return text + (due ? `\n${due}` : '') + (line ? `\n⁂${line}` : '')
}

// 할 일·설명만 바꾸기 (마감 시각·진행 상태 줄은 그대로 둔다)
export function withText(t, title, memo) {
  const { due, st } = split(t.title)
  const line = Object.entries(st).map(([k, v]) => `${k}=${v}`).join(',')
  return title + (memo ? `\n${memo}` : '') + (due ? `\n${due}` : '') + (line ? `\n⁂${line}` : '')
}

// 저장용 title 만들기 (긴급이거나 시각을 정했으면 시각을 붙인다)
export function buildTitle(title, memo, dueAt, urgent) {
  let s = title + (memo ? `\n${memo}` : '')
  if (dueAt) s += `\n⏱${dueAt.toISOString()}${urgent ? '!' : ''}` // 긴급이거나 오후 6시가 아닌 시각을 정한 업무
  return s
}
// 수정: 할 일·설명·마감 시각을 새로 쓰고 진행 상태 줄은 그대로 둔다
export function rebuildTitle(t, title, memo, dueAt, urgent) {
  const { st } = split(t.title)
  const line = Object.entries(st).map(([k, v]) => `${k}=${v}`).join(',')
  return buildTitle(title, memo, dueAt, urgent) + (line ? `\n⁂${line}` : '')
}

const MIN = 60000, HOUR = 60 * MIN
// 마감이 얼마나 다가왔나: null(여유) → warm → hot → fire → over(지남)
export function urgency(t, now = Date.now()) {
  if (t.done) return null
  const { dueAt, urgent } = parseTask(t)
  if (!dueAt) return null
  const ms = dueAt - now
  if (ms < 0) return 'over'
  if (urgent) return ms <= 30 * MIN ? 'fire' : 'hot'
  if (ms <= 2 * HOUR) return 'fire'
  if (ms <= 6 * HOUR) return 'hot'
  if (ms <= 24 * HOUR) return 'warm'
  return null
}

// 업무 색깔 (styles.css 의 .t-*): wait 수락 전(검정) · go 진행 중(초록) · soon 마감 24시간 안·긴급·기한 지남(빨강)
// · fix 보완 요청(주황) · fin 완료, 확인 전(파랑) · end 확인됨·취소(회색) · rej 거절 · fail 실패 (둘 다 색 없음)
export function tone(t, now = Date.now()) {
  const p = parseTask(t)
  if (p.failed || p.failMarked) return 'fail'
  if (t.done) return p.checked || p.cancelled || p.self ? 'end' : 'fin'
  if (p.status === 'rejected') return 'rej'
  if (urgency(t, now)) return 'soon'
  return p.status === 'wait' ? 'wait' : p.rework ? 'fix' : 'go'
}

const dur = (ms) => {
  const m = Math.max(1, Math.round(ms / MIN))
  if (m < 60) return `${m}분`
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 ? `${h}시간 ${m % 60}분` : `${h}시간`
  return `${Math.floor(h / 24)}일`
}
const pad = (n) => String(n).padStart(2, '0')
// "2시간 10분 남음", "15분 지남", "12월 18일 (금)"
export function dueLabel(t, now = Date.now()) {
  const { dueAt } = parseTask(t)
  if (!dueAt) return ''
  const ms = dueAt - now
  if (t.done) return fmt(t.due || `${dueAt.getFullYear()}-${pad(dueAt.getMonth() + 1)}-${pad(dueAt.getDate())}`)
  if (ms < 0) return `${dur(-ms)} 지남`
  if (ms < 24 * HOUR) return `${dur(ms)} 남음`
  return fmt(`${dueAt.getFullYear()}-${pad(dueAt.getMonth() + 1)}-${pad(dueAt.getDate())}`)
}

// 알림 시점 (마감 몇 분 전). 지난 뒤에는 긴급 30분, 보통 3시간마다 최대 4번 더 알린다
const BEFORE = { urgent: [60, 30, 10, 0], normal: [24 * 60, 120, 30, 0] }
const AFTER = { urgent: 30, normal: 180 }
// 지금 시점에 해당하는 가장 최근 알림 단계 (없으면 null)
export function alertStep(t, now = Date.now()) {
  if (t.done) return null
  const { dueAt, urgent } = parseTask(t)
  if (!dueAt) return null
  const left = (dueAt - now) / MIN
  const kind = urgent ? 'urgent' : 'normal'
  if (left < 0) {
    const n = Math.floor(-left / AFTER[kind])
    // 지난 뒤: 몇 번 더 알리고, 그 뒤로도 안 끝내면 하루에 한 번씩 계속 알린다
    return n === 0 ? { key: 'due', left } : n <= 4 ? { key: `o${n}`, left } : { key: `d${Math.floor(-left / (24 * 60))}`, left }
  }
  const passed = BEFORE[kind].filter((b) => b > 0 && left <= b)
  return passed.length ? { key: `b${Math.min(...passed)}`, left } : null
}
export const leftText = (left) => (left < 0 ? `마감이 ${dur(-left * MIN)} 지났어요` : `마감까지 ${dur(left * MIN)} 남았어요`)

// 실패 포인트: 내가 담당이었고 실패 처리된(z) 업무 수. 실패 취소(z=0)하면 빠진다
export const failPoints = (tasks, uid) => (tasks || []).filter((t) => t.assignee === uid && parseTask(t).failMarked).length

// 지시한 사람 화면용: 아직 아무도 안 맡은 팀 업무 몫(같은 g, 수락 전)은 한 줄로 합친다. 줄마다 _team = 팀원 수
export function foldTeam(list) {
  const seen = new Map(), out = []
  for (const t of list) {
    const p = parseTask(t)
    if (p.group && p.status === 'wait') {
      const k = t.created_by + ':' + p.group
      if (seen.has(k)) { seen.get(k)._team++; continue }
      const row = { ...t, _team: 1 }
      seen.set(k, row); out.push(row); continue
    }
    out.push(t)
  }
  return out
}
