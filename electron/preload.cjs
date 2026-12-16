// 화면(React)에서 쓸 수 있는 데스크톱 기능만 골라서 열어준다
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktop', {
  notify: (title, body) => ipcRenderer.invoke('notify', { title, body }),
  badge: (count) => ipcRenderer.invoke('badge', count),
  version: () => ipcRenderer.invoke('app:version'),
  createShortcut: () => ipcRenderer.invoke('shortcut:create'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => {
    const h = (_e, data) => cb(data)
    ipcRenderer.on('update', h)
    return () => ipcRenderer.removeListener('update', h)
  }
})
