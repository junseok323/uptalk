#!/bin/bash
# 맥에서 가상 아이폰을 띄워 채팅 입력칸이 키보드에 가려지는지 본다 (Codemagic 의 ios-check, 손으로 시작).
# 서버 대신 가짜 자료를 쓴다 (mock.js). 결과는 check/*.png. 서명도 업로드도 안 한다
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="$PWD/check"; mkdir -p "$OUT"
npm ci
npx vite build
npx cap sync ios
node -e "
const fs = require('fs'), f = 'ios/App/App/public/index.html', mock = fs.readFileSync('scripts/ios-check/mock.js', 'utf8')
fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('<head>', () => '<head><script>' + mock + '</script>'))"

ID=$(xcrun simctl list devices available -j | node -e "
const d = JSON.parse(require('fs').readFileSync(0)).devices
const all = Object.keys(d).filter((k) => /iOS/.test(k)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  .flatMap((os) => d[os].filter((x) => /^iPhone/.test(x.name)).map((x) => ({ ...x, os: os.split('.').pop() })))
const x = all.find((x) => /^iPhone \d+( Pro)?$/.test(x.name)) || all[0] // 접는 아이폰 말고 보통 아이폰
require('fs').writeFileSync('/tmp/device', x.name + ' ' + x.os + ' (있는 것: ' + all.map((x) => x.name).join(', ') + ')')
console.log(x.udid)")
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool NO
xcrun simctl boot "$ID" || true
xcrun simctl bootstatus "$ID" -b
open -a "$(xcode-select -p)/Applications/Simulator.app" --args -CurrentDeviceUDID "$ID" || true

shot() { # 이름
  xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -sdk iphonesimulator \
    -destination "id=$ID" -derivedDataPath /tmp/dd CODE_SIGNING_ALLOWED=NO build > "$OUT/$1-build.log" 2>&1 \
    || { grep -E 'error:' "$OUT/$1-build.log" | sort -u | head -40; exit 1; }
  xcrun simctl uninstall "$ID" com.qm.uptalk || true
  xcrun simctl install "$ID" /tmp/dd/Build/Products/Debug-iphonesimulator/App.app
  xcrun simctl launch --console-pty "$ID" com.qm.uptalk > "$OUT/$1-app.log" 2>&1 &
  sleep 35
  xcrun simctl io "$ID" screenshot "$OUT/$1.png" || xcrun simctl io "$ID" screenshot --display=1 "$OUT/$1.png"
}
# 결과를 로그에도 남긴다: 크기 한 줄과 작은 사진 (Codemagic 화면에서 파일을 안 받고 볼 수 있게)
say() {
  echo "$1: $(grep -a QMCHECK "$OUT/$1-app.log" | tail -n 1)"
  sips -s format jpeg -s formatOptions 45 -Z 900 "$OUT/$1.png" --out "/tmp/$1.jpg" > /dev/null
  echo "IMG:$1:$(base64 -i "/tmp/$1.jpg" | tr -d '\n')"
}
# 위치 권한 시험 (이 브랜치에서만): 1) 처음 누르면 묻는지 2) 허용하면 위치가 오는지
xcrun simctl location "$ID" set 37.5000,126.6700
shot ask
xcrun simctl terminate "$ID" com.qm.uptalk || true
xcrun simctl privacy "$ID" grant location com.qm.uptalk
xcrun simctl launch --console-pty "$ID" com.qm.uptalk > "$OUT/granted-app.log" 2>&1 &
sleep 30
xcrun simctl io "$ID" screenshot "$OUT/granted.png"
cat /tmp/device; echo
say ask
say granted
