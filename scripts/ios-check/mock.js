// 위치 권한 시험: 앱과 같은 방법(navigator.geolocation)으로 위치를 한 번 물어본다
addEventListener('load', () => setTimeout(() => {
  const out = (t) => { console.log('QMCHECK ' + t); const d = document.createElement('div'); d.textContent = t; d.style.cssText = 'position:fixed;left:8px;right:8px;bottom:60px;z-index:99999;background:#fff;color:#000;font:16px sans-serif;padding:8px'; document.body.append(d) }
  out('start ' + location.origin + ' secure=' + isSecureContext + ' geo=' + !!navigator.geolocation)
  navigator.geolocation.getCurrentPosition((p) => out('ok ' + p.coords.latitude + ',' + p.coords.longitude + ' acc=' + p.coords.accuracy), (e) => out('err ' + e.code + ' ' + e.message), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 })
}, 4000))
