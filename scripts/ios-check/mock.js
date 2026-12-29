// 가상 아이폰 시험용: 서버 대신 가짜 자료로 로그인된 화면을 띄우고, 채팅방에 들어가 입력칸을 누른 뒤 크기를 화면에 적는다.
// scripts/ios-check/run.sh 가 시험용 앱의 index.html 에만 넣는다. 직원 앱에는 들어가지 않는다
(() => {
  const uid = (n) => `00000000-0000-4000-8000-00000000000${n}`
  const now = Date.now(), iso = (min) => new Date(now + min * 60e3).toISOString()
  const people = ['시험직원', '가나다', '라마바', '사아자']
  const profiles = people.map((name, i) => ({ id: uid(i + 1), name, color: "#ffc000", phone: '010-0000-0000', created_at: iso(-9999) }))
  const rooms = [{ id: uid(8), name: '전체채팅방', type: 'open', created_by: uid(2), created_at: iso(-9000) }]
  const members = profiles.map((p, i) => ({ room_id: uid(8), user_id: p.id, role: 'member', last_read_at: iso(i < 2 ? 0 : -14.5) }))
  const messages = Array.from({ length: 16 }, (_, i) => ({ id: `10000000-0000-4000-8000-0000000000${10 + i}`, room_id: uid(8), user_id: uid(i % 3 === 0 ? 1 : 2), body: `시험 메시지 ${i + 1}`, created_at: iso(i - 20) }))
  const user = { id: uid(1), aud: 'authenticated', role: 'authenticated', email: 'test@qm.local', user_metadata: {}, app_metadata: {} }
  const b = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '')
  const session = { access_token: `${b({ alg: 'HS256' })}.${b({ sub: uid(1), exp: 9999999999 })}.x`, refresh_token: 'x', token_type: 'bearer', expires_in: 9e6, expires_at: 9999999999, user }
  localStorage.setItem('sb-tscojyhbyrzmnyvbpmyi-auth-token', JSON.stringify(session))
  localStorage.setItem('qm-seen-version', '99.0.0')
  const tables = { profiles, rooms, room_members: members, messages: [...messages].reverse() }
  const real = window.fetch.bind(window)
  window.fetch = async (u, o) => {
    const url = new URL(typeof u === 'string' ? u : u.url, location.href)
    if (!url.host.includes('supabase.co')) return real(u, o)
    const one = new Headers(o?.headers || {}).get('accept')?.includes('pgrst.object')
    const d = url.pathname.startsWith('/auth') ? user : tables[url.pathname.split('/').pop()] ?? []
    return new Response(JSON.stringify(one ? d[0] ?? null : d), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/*' } })
  }
  window.WebSocket = class { constructor() { this.readyState = 0 } send() {} close() {} addEventListener() {} removeEventListener() {} }
  // 알림 허락 창이 화면을 가리지 않게 '이미 허용됨' 으로 답한다
  const cap = window.Capacitor
  if (cap?.nativePromise) {
    const np = cap.nativePromise.bind(cap)
    cap.nativePromise = (plugin, method, opts) => (plugin === 'LocalNotifications' ? Promise.resolve({ display: 'granted' }) : np(plugin, method, opts))
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const find = async (f) => { for (let i = 0; i < 60; i++) { const x = f(); if (x) return x; await wait(300) } throw new Error('못 찾음 ' + f) }
  window.addEventListener('load', async () => {
    const tag = document.createElement('pre')
    tag.id = 'mock-tag'
    tag.style.cssText = 'position:fixed;left:4px;top:110px;z-index:9999;margin:0;padding:4px 6px;background:#0a0c;color:#fff;font:11px/1.35 monospace;pointer-events:none;white-space:pre-wrap;max-width:70%'
    try {
      await wait(2500)
      for (const x of [...document.querySelectorAll('.mob .tabs button')]) if (x.textContent.includes('채팅')) x.click()
      ;(await find(() => [...document.querySelectorAll('.row-room')].find((x) => x.textContent.includes('전체채팅방')))).click()
      const ta = await find(() => document.querySelector('.comp-m textarea'))
      await wait(1000)
      const before = Math.round(ta.getBoundingClientRect().bottom)
      ta.focus()
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, '입력하는 글이 보이나요')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      document.body.append(tag)
      setInterval(() => {
        const vv = window.visualViewport, r = ta.getBoundingClientRect()
        const vis = vv.offsetTop + vv.height
        tag.textContent = `screen ${screen.height} inner ${innerHeight} vv ${Math.round(vv.height)}+${Math.round(vv.offsetTop)}\ninput ${Math.round(r.top)}~${Math.round(r.bottom)} (before ${before})\nkb-open ${document.documentElement.classList.contains('kb-open')} scrollY ${scrollY}\n읽음숫자 ${[...document.querySelectorAll('.meta i')].map((x) => x.textContent).join(',')}\n${document.activeElement === ta && innerHeight < screen.height - 150 || vis < screen.height - 150 ? (r.bottom <= vis + 1 ? 'OK' : 'HIDDEN') : 'NO KEYBOARD'}`
        document.title = tag.textContent
        console.log('QMCHECK ' + tag.textContent.replace(/\n/g, ' | '))
      }, 1000)
    } catch (e) { tag.textContent = 'ERR ' + e.message; document.body.append(tag); console.log('QMCHECK ERR ' + e.message) }
  })
})()
