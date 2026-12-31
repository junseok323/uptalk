// 화면(React)에서 쓸 수 있는 데스크톱 기능만 골라서 열어준다 (큐엠톡)
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktop', {
  // notify({ title, body, roomId, initial, color, ink }) → 우측 하단 팝업. 예전 방식 notify(title, body) 도 된다
  notify: (a, b) => ipcRenderer.invoke('notify', typeof a === 'string' ? { title: a, body: b } : a),
  clearNotify: (o) => ipcRenderer.invoke('notify:clear', o), // 알림 센터에서 지우기 { reads: { 방 id: 읽은 시각 }, keys: [업무 알림], view }
  onOpenRoom: (cb) => {
    const h = (_e, id) => cb(id)
    ipcRenderer.on('open-room', h)
    return () => ipcRenderer.removeListener('open-room', h)
  },
  badge: (count) => ipcRenderer.invoke('badge', count),
  jumpList: (list) => ipcRenderer.invoke('jumplist', list), // 작업표시줄 아이콘 오른쪽 클릭 채팅 목록 [{ id, title, unread }]
  version: () => ipcRenderer.invoke('app:ui-version'),
  createShortcut: () => ipcRenderer.invoke('shortcut:create'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  updateNow: () => ipcRenderer.invoke('update:now'),
  frameless: true, // 맨 위 막대가 제목 표시줄 (오른쪽 138px 에 창 버튼)
  setWindow: (o) => ipcRenderer.invoke('win:set', o), // { opacity, dim, pin }
  setOverlay: (o) => ipcRenderer.invoke('win:overlay', o),
  popout: (roomId) => ipcRenderer.invoke('win:popout', roomId), // 채팅방을 따로 띄우기
  getAutoChats: () => ipcRenderer.invoke('autochats:get'), // 새 메시지 온 방을 작업표시줄에 따로 띄우기 켜짐 여부
  setAutoChats: (v) => ipcRenderer.invoke('autochats:set', v),
  getNoSleep: () => ipcRenderer.invoke('power:get'), // PC 절전 막기 켜짐 여부
  setNoSleep: (v) => ipcRenderer.invoke('power:set', v),
  saveFile: (o) => ipcRenderer.invoke('file:save', o), // { dir, name, url } → { ok, path } | { ok:false, error }
  copyFiles: (o) => ipcRenderer.invoke('kakao:files', o), // { files:[{url,name}] } 클립보드에 파일로 넣고 카톡을 연다 → { ok, kakao } | { ok:false, error }
  openKakao: () => ipcRenderer.invoke('kakao:open'), // → { kakao: 열렸는지 }
  pickFolder: (defaultPath) => ipcRenderer.invoke('folder:pick', defaultPath), // 고른 폴더 경로 또는 null
  openPhotos: (o) => ipcRenderer.invoke('photo:open', o), // 사진 보기 창 { items:[{url,name,who,at}], index }
  // 공지 확인 창: showNotice({id, roomId, title, body, author, at, important}), 창에서 [읽음]을 누르면 onNoticeAck(id)
  captureScreen: () => ipcRenderer.invoke('capture:screen'), // 화면 전체 PNG dataURL
  onMarkRead: (cb) => {
    const h = (_e, id) => cb(id)
    ipcRenderer.on('mark-read', h)
    return () => ipcRenderer.removeListener('mark-read', h)
  },
  showNotice: (n) => ipcRenderer.invoke('notice:show', n),
  closeNotice: (id) => ipcRenderer.invoke('notice:close', id),
  onNoticeAck: (cb) => {
    const h = (_e, id) => cb(id)
    ipcRenderer.on('notice-ack', h)
    return () => ipcRenderer.removeListener('notice-ack', h)
  },
  // 계측 점검 PC: measCheck() → { ok, result } | { ok:false, login?, error }, measLogin() 은 로그인 창을 띄운다
  measCheck: () => ipcRenderer.invoke('meas:check'),
  measLogin: () => ipcRenderer.invoke('meas:login'),
  measStatus: () => ipcRenderer.invoke('meas:status'),
  onMeasProgress: (cb) => {
    const h = (_e, p) => cb(p)
    ipcRenderer.on('meas-progress', h)
    return () => ipcRenderer.removeListener('meas-progress', h)
  },
  onUpdate: (cb) => {
    const h = (_e, data) => cb(data)
    ipcRenderer.on('update', h)
    return () => ipcRenderer.removeListener('update', h)
  }
})
