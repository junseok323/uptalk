// 한국어 ↔ 중국어 번역 (구글 Cloud Translation API v2).
// API 키는 관리자가 '가입자 관리'에서 넣고 서버 app_settings(google_translate_key)에 저장된다 (016).
// 번역 결과는 기기에 저장해서 같은 문장은 다시 요청하지 않는다.
import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'

export const KEY_NAME = 'google_translate_key'
const HANGUL = /[가-힣]/
const HAN = /[\u4e00-\u9fff]/
export const hasKo = (s) => HANGUL.test(s || '')
export const hasZh = (s) => HAN.test(s || '') && !HANGUL.test(s || '')

// ── 내 언어 (로그인 계정에 저장, 기기에도 바로 반영) ──
const LANG = 'qm-lang'
export const myLang = () => { try { return localStorage.getItem(LANG) === 'zh' ? 'zh' : 'ko' } catch { return 'ko' } }
const subs = new Set()
export async function setMyLang(l) {
  try { localStorage.setItem(LANG, l) } catch { /* 무시 */ }
  subs.forEach((f) => f(l))
  await supabase.auth.updateUser({ data: { lang: l } }).catch(() => {})
}
export function syncLangFromAccount(user) {
  const l = user?.user_metadata?.lang
  if ((l === 'zh' || l === 'ko') && l !== myLang()) { try { localStorage.setItem(LANG, l) } catch { /* 무시 */ } subs.forEach((f) => f(l)) }
}
export function useLang() {
  const [l, setL] = useState(myLang)
  useEffect(() => { subs.add(setL); return () => subs.delete(setL) }, [])
  return l
}

// ── API 키 ──
let keyP = null
export function apiKey(force) {
  if (!keyP || force) keyP = supabase.from('app_settings').select('value').eq('key', KEY_NAME).maybeSingle()
    .then(({ data, error }) => (error ? null : data?.value || null)).catch(() => null)
  return keyP
}
export async function saveApiKey(v) {
  const r = await supabase.from('app_settings').upsert({ key: KEY_NAME, value: v.trim() || null, updated_at: new Date().toISOString() })
  apiKey(true)
  return r.error
}

// ── 캐시 ──
const CK = 'qm-tr:'
const mem = new Map()
const ck = (s, to) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return CK + to + ':' + h.toString(36) + ':' + s.length }
export function cached(s, to) {
  const k = ck(s, to)
  if (mem.has(k)) return mem.get(k)
  try { const v = localStorage.getItem(k); if (v != null) { mem.set(k, v); return v } } catch { /* 무시 */ }
  return null
}
function put(s, to, v) {
  const k = ck(s, to); mem.set(k, v)
  try { localStorage.setItem(k, v) } catch {
    try { for (const x of Object.keys(localStorage)) if (x.startsWith(CK)) localStorage.removeItem(x); localStorage.setItem(k, v) } catch { /* 무시 */ }
  }
}

// ── 묶어서 요청 (짧은 시간에 들어온 것을 한 번에) ──
let queue = [], timer = null
const decode = (s) => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value }
async function flush() {
  timer = null
  const jobs = queue; queue = []
  const key = await apiKey()
  if (!key) { jobs.forEach((j) => j.res(null)); return }
  const by = {}
  for (const j of jobs) (by[j.to] ||= []).push(j)
  for (const [to, list] of Object.entries(by)) {
    const uniq = [...new Set(list.map((j) => j.s))]
    for (let i = 0; i < uniq.length; i += 100) {
      const part = uniq.slice(i, i + 100)
      try {
        const r = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(key)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ q: part, target: to === 'zh' ? 'zh-CN' : 'ko', format: 'text' })
        })
        const j = await r.json()
        const out = j?.data?.translations || []
        part.forEach((s, n) => { if (out[n]) put(s, to, decode(out[n].translatedText)) })
        if (!r.ok) console.warn('번역 실패', j?.error?.message)
      } catch (e) { console.warn('번역 실패', e) }
    }
    for (const j of list) j.res(cached(j.s, to))
  }
}
export function translate(s, to) {
  const c = cached(s, to)
  if (c != null) return Promise.resolve(c)
  return new Promise((res) => { queue.push({ s, to, res }); if (!timer) timer = setTimeout(flush, 250) })
}

// 채팅 글 한 줄 번역: 내 언어가 중국어면 한국어 글을, 한국어면 중국어 글을 번역해 아래에 보여준다
export function useMsgTranslation(text, lang) {
  const to = lang === 'zh' ? (hasKo(text) ? 'zh' : null) : (hasZh(text) ? 'ko' : null)
  const [v, setV] = useState(() => (to ? cached(text, to) : null))
  useEffect(() => {
    if (!to || !text) { setV(null); return }
    let live = true
    translate(text, to).then((x) => live && setV(x && x !== text ? x : null))
    return () => { live = false }
  }, [text, to])
  return v
}

// ── 화면 글자 전체를 중국어로 (DOM 의 한국어 글자를 번역해서 바꿔 끼운다) ──
// 입력칸·채팅 본문(data-notr)은 건드리지 않는다. 원문은 기억해 두고 한국어로 돌아가면 되돌린다.
const orig = new WeakMap()
let obs = null, pending = new Set(), ptimer = null
const SKIP = 'textarea,input,script,style,[data-notr],[contenteditable="true"]'
function want(node) {
  const p = node.parentElement
  if (!p || p.closest(SKIP)) return false
  return hasKo(node.nodeValue)
}
function visit(node) {
  if (node.nodeType === 3) { if (want(node)) pending.add(node); return }
  if (node.nodeType !== 1 || node.matches?.(SKIP)) return
  const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) if (want(n)) pending.add(n)
  for (const a of ['placeholder', 'title', 'aria-label']) node.querySelectorAll?.(`[${a}]`).forEach((el) => attr(el, a))
}
const origAttr = new WeakMap()
function attr(el, a) {
  const v = el.getAttribute(a)
  if (!hasKo(v)) return
  const m = origAttr.get(el) || {}; m[a] = v; origAttr.set(el, m)
  const c = cached(v.trim(), 'zh')
  if (c) el.setAttribute(a, c)
  else translate(v.trim(), 'zh').then((x) => { if (x && obs && el.getAttribute(a) === v) el.setAttribute(a, x) })
}
function run() {
  ptimer = null
  const nodes = [...pending]; pending = new Set()
  for (const n of nodes) {
    const src = n.nodeValue
    const t = src.trim()
    if (!t || !hasKo(t)) continue
    orig.set(n, src)
    const done = (x) => { if (x && obs && n.nodeValue === src) n.nodeValue = src.replace(t, x) }
    const c = cached(t, 'zh')
    if (c) done(c); else translate(t, 'zh').then(done)
  }
}
export function startUiTranslation() {
  if (obs) return
  obs = new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'characterData') { if (want(m.target)) pending.add(m.target) }
      else if (m.type === 'attributes') attr(m.target, m.attributeName)
      else m.addedNodes.forEach(visit)
    }
    if (pending.size && !ptimer) ptimer = setTimeout(run, 60)
  })
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label'] })
  visit(document.body); run()
}
export function stopUiTranslation() {
  if (!obs) return
  obs.disconnect(); obs = null
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) { const o = orig.get(n); if (o != null) n.nodeValue = o }
  document.querySelectorAll('[placeholder],[title],[aria-label]').forEach((el) => { const m = origAttr.get(el); if (m) for (const [a, v] of Object.entries(m)) el.setAttribute(a, v) })
}
