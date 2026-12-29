#!/bin/bash
# 서명 없이 만든 아카이브에는 권한(entitlements)이 비어 있어서, 그대로 내보내면 앱 그룹 권한이 조용히 빠진다.
# 내보내기 전에 임시 서명(ad hoc)으로 권한을 심어 둔다. 내보낼 때 애플 배포 인증서로 다시 서명된다.
# 쓰는 법: ios-entitlements.sh <App.xcarchive>
set -euo pipefail
cd "$(dirname "$0")/.."
APP="$1/Products/Applications/App.app"
EXT="$APP/PlugIns/ShareExtension.appex"
test -d "$EXT" # 공유 확장이 앱에 안 들어갔으면 여기서 멈춘다
if [ -d "$APP/Frameworks" ]; then
  find "$APP/Frameworks" -maxdepth 1 \( -name '*.framework' -o -name '*.dylib' \) -print0 | while IFS= read -r -d '' f; do codesign --force --sign - "$f"; done
fi
codesign --force --sign - --generate-entitlement-der --entitlements ios/App/ShareExtension/ShareExtension.entitlements "$EXT"
codesign --force --sign - --generate-entitlement-der --entitlements ios/App/App/App.entitlements "$APP"
for x in "$EXT" "$APP"; do
  got=$(codesign -d --entitlements - --xml "$x" 2>/dev/null || true)
  [[ "$got" == *group.com.qm.uptalk* ]] || { echo "앱 그룹 권한이 빠졌어요: $x"; exit 1; }
done
[[ "$(codesign -d --entitlements - --xml "$APP" 2>/dev/null || true)" == *aps-environment* ]] || { echo "푸시 알림 권한이 빠졌어요"; exit 1; }
