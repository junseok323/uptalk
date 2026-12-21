// 계측 점검: 회사 계측 사이트(qms.synology.me) 페이지 안에서 돌리는 조회 스크립트.
// GET 조회만 한다. 아무 버튼도 누르지 않고 아무것도 바꾸지 않는다.
// 현장 목록(/site-list) → 현장마다 좌측 채널 목록 + sidebar-values(관리기준 상태) → 채널마다 최근 26시간 측정 시각.
// 진행 상황은 window.__qmMeas 에 적어 두고, 큐엠톡이 2초마다 읽어 간다.
async function measCheck() {
  const P = (s) => { window.__qmMeas = s }
  const pad = (n) => String(n).padStart(2, '0')
  const fmt = (t) => `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:00:00`
  const parse = (s) => new Date(String(s).replace(' ', 'T')).getTime()
  const get = async (u, json) => {
    const r = await fetch(u, { credentials: 'same-origin', cache: 'no-store' })
    if (!r.ok) throw new Error(r.status + ' ' + u)
    return json ? r.json() : r.text()
  }
  const pool = async (items, n, fn) => {
    let i = 0
    await Promise.all(Array.from({ length: n }, async () => {
      while (i < items.length) { const k = i++; try { await fn(items[k]) } catch (e) { items[k].err = String(e?.message || e).slice(0, 120) } }
    }))
  }
  // 끊김: 1시간 간격 기준 3번 넘게 연속으로 빠짐 (3.5시간 넘게 빔). 원래 몇 시간 간격인 센서는 그 간격의 2.5배 넘게 비어야 끊김
  const GAP = 3.5 * 3600e3
  const gapOf = (t) => {
    const d = []
    for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1])
    d.sort((a, b) => a - b)
    return Math.max(GAP, (d[Math.floor(d.length / 2)] || 0) * 2.5)
  }
  const now = Date.now()
  const from = fmt(new Date(now - 26 * 3600e3)), to = fmt(new Date(now + 3600e3))

  // 1) 현장 목록
  P({ step: 'sites' })
  const sites = []
  const seen = new Set()
  for (const a of document.querySelectorAll('a[href*="/site/"]')) {
    const m = (a.getAttribute('href') || '').match(/\/site\/(\d+)\//)
    if (!m || seen.has(m[1])) continue
    seen.add(m[1])
    sites.push({ id: m[1], name: a.textContent.trim().split('\n')[0].trim() || '현장 ' + m[1] })
  }
  if (!sites.length) throw new Error('현장 목록이 비어 있어요 (로그인이 풀렸을 수 있어요)')

  // 2) 현장마다 채널 목록과 관리기준 상태
  const chans = []
  let si = 0
  await pool(sites, 4, async (s) => {
    const html = await get(`/site/${s.id}/workspace`)
    const d = new DOMParser().parseFromString(html, 'text/html')
    const sv = await get(`/site/${s.id}/workspace/sidebar-values`, true).catch(() => ({ channels: {} }))
    s.ch = []
    for (const a of d.querySelectorAll('a.ws-nav-leaf[data-channel-id]')) {
      const id = a.getAttribute('data-channel-id')
      const v = sv.channels?.[id] || {}
      const c = { site: s.id, id, code: (a.querySelector('.ws-nav-leaf-code')?.textContent || id).trim(), kind: a.getAttribute('data-kind') || '', status: v.status || '', value: v.value ?? null }
      s.ch.push(c)
      if (c.status !== 'ended') chans.push(c)
    }
    P({ step: 'sites', done: ++si, total: sites.length })
  })

  // 3) 채널마다 최근 26시간 측정 시각
  let ci = 0
  await pool(chans, 8, async (c) => {
    try {
      const j = await get(`/legacy/api/measurements/series-bundle?sensor_channel_id=${c.id}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, true)
      const pts = (j.channels || []).find((x) => String(x.sensor_channel_id ?? '') === String(c.id)) || (j.channels || [])[0]
      c.t = (pts?.points || []).map((p) => parse(p.observed_at)).filter((x) => x && x <= now + 3600e3).sort((a, b) => a - b)
    } finally { if (++ci % 20 === 0 || ci === chans.length) P({ step: 'series', done: ci, total: chans.length }) }
  })

  // 4) 현장별 정리
  const out = []
  for (const s of sites) {
    const live = (s.ch || []).filter((c) => c.status !== 'ended')
    const lasts = live.map((c) => c.t?.[c.t.length - 1]).filter(Boolean)
    const latest = lasts.length ? Math.max(...lasts) : null
    const r = { id: s.id, name: s.name, channels: (s.ch || []).length, latest, err: s.err || null, over: [], gaps: [] }
    r.noData = !!live.length && (!latest || now - latest > GAP)
    for (const c of live) {
      if (/^mgmt[123]$/.test(c.status)) r.over.push({ code: c.code, kind: c.kind, lv: +c.status.slice(4), value: c.value })
      if (r.noData || c.err || !c.t) continue
      const t = c.t
      if (!t.length) { r.gaps.push({ code: c.code, since: null, hours: 26, open: true }); continue }
      // 지금도 안 들어오는 채널: 현장 최신 수신보다 3시간 넘게 뒤처짐
      const last = t[t.length - 1]
      const g = gapOf(t)
      if (latest - last > g) r.gaps.push({ code: c.code, since: last, hours: Math.round((now - last) / 3600e3), open: true })
      // 최근 24시간 안에 3시간 넘게 비었다가 다시 들어온 구간 (복구)
      for (let i = 1; i < t.length; i++) {
        if (t[i] < now - 24 * 3600e3) continue
        if (t[i] - t[i - 1] > g) r.gaps.push({ code: c.code, since: t[i - 1], until: t[i], hours: Math.round((t[i] - t[i - 1]) / 3600e3), open: false })
      }
    }
    r.over.sort((a, b) => b.lv - a.lv || a.code.localeCompare(b.code))
    r.failed = (s.ch || []).filter((c) => c.err).length
    out.push(r)
  }
  P({ step: 'done' })
  return { at: now, sites: out, channels: out.reduce((n, s) => n + s.channels, 0) }
}

module.exports = { measCheck }
