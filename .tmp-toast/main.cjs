const { app, Notification, shell } = require('electron'), path = require('path'), { execFileSync } = require('child_process')
const { createToastBook, cleanHistory } = require('../electron/toastbook.cjs')
const ID = 'com.company.uptalk', phase = process.argv[process.argv.length - 1]
app.setAppUserModelId(ID)
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000))
const hist = () => { try { return execFileSync('powershell.exe', ['-NoProfile', '-Command', `$h=[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]::History;($h.GetHistory('${ID}')|%{$_.Tag}) -join ','`]).toString().trim() } catch (e) { return 'ERR ' + e.message.slice(0, 300) } }
app.whenReady().then(async () => {
  const lnk = path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/qm.lnk')
  console.log('lnk', shell.writeShortcutLink(lnk, 'create', { target: process.execPath, appUserModelId: ID }))
  await wait(3)
  const book = createToastBook({ file: path.join(process.env.RUNNER_TEMP, 'toasts.json'), removeByTag: (t) => cleanHistory(ID, t), clearAll: () => cleanHistory(ID) })
  await wait(4)
  const show = (tag, d) => { const n = new Notification({ id: tag, title: tag, body: 'x', silent: true, toastXml: `<toast launch="qmtalk://open/1" activationType="protocol"><visual><binding template="ToastGeneric"><text>${tag}</text></binding></visual></toast>` }); book.add(n, tag, d); n.on('close', (e) => { console.log('close', tag, e && e.reason); if (e?.reason === 'userCanceled') book.forget(tag) }); n.on('show', () => console.log('show', tag)); n.on('failed', (_e, m) => console.log('FAILED', tag, m)); n.show() }
  if (phase === 'one') {
    show('a1', { roomId: 'A', at: 1000 }); show('b1', { roomId: 'B', at: 1000 }); show('c1', { roomId: 'C', at: 1000 })
    await wait(3); console.log('H just shown:', hist())
    await wait(25); console.log('H after popup gone:', hist())
    book.clear({ reads: { A: 2000 } }); await wait(2); console.log('H read A (want b1,c1):', hist())
    show('d1', { roomId: 'D', at: 1000 }); await wait(2); book.clear({ reads: { D: 2000 } }); await wait(2); console.log('H read D at once (want b1,c1):', hist())
  } else {
    console.log('H restart, book', book.size(), ':', hist())
    book.clear({ reads: { B: 2000 } }); await wait(6); console.log('H read B after restart (want c1):', hist())
    cleanHistory(ID); await wait(6); console.log('H clear all (want empty):', hist())
  }
  app.exit(0)
})
