#!/bin/bash
# 아이폰 앱을 빌드해서 TestFlight 에 올리고, 처리되면 '직원' 그룹에 넣어 베타 심사에 제출한다.
# 맥에서 실행한다 (Codemagic 등). 깃허브 Actions 의 ios.yml 과 같은 방식이다.
# 필요한 환경 변수: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 (p8 내용), APPLE_TEAM_ID, IOS_BUILD_NUMBER (매번 커지는 수)
set -euo pipefail
cd "$(dirname "$0")/.."

: "${ASC_KEY_ID:?}" "${ASC_ISSUER_ID:?}" "${ASC_KEY_P8:?}" "${APPLE_TEAM_ID:?}" "${IOS_BUILD_NUMBER:?}"
V=$(node -p "require('./package.json').version")
TMP=$(mktemp -d)
export UI_BUILD=$(git log -1 --format=%ct)

npm ci
npx vite build
npx cap sync ios

KEY="$TMP/AuthKey_$ASC_KEY_ID.p8"
# 머리줄(-----BEGIN PRIVATE KEY-----) 없이 본문만 넣었어도 되게 맞춘다
if printf '%s' "$ASC_KEY_P8" | grep -q 'BEGIN PRIVATE KEY'; then printf '%s\n' "$ASC_KEY_P8" > "$KEY"
else { echo '-----BEGIN PRIVATE KEY-----'; printf '%s' "$ASC_KEY_P8" | tr -d ' \r\n' | fold -w 64; echo; echo '-----END PRIVATE KEY-----'; } > "$KEY"; fi
AUTH=(-allowProvisioningUpdates -authenticationKeyPath "$KEY" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")

# 아카이브는 서명 없이 만들고, 내보낼 때 애플 클라우드 배포 인증서로 서명한다
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$TMP/App.xcarchive" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
  MARKETING_VERSION="$V" CURRENT_PROJECT_VERSION="$IOS_BUILD_NUMBER" \
  archive | tail -n 40
./scripts/ios-entitlements.sh "$TMP/App.xcarchive"
cp ios/ci/ExportOptions.plist "$TMP/ExportOptions.plist"
/usr/libexec/PlistBuddy -c "Add :teamID string $APPLE_TEAM_ID" "$TMP/ExportOptions.plist"
# 애플 서버가 가끔 엉뚱한 답을 줘서 (The data couldn't be read ...) 두 번 더 해 본다. 실패하면 까닭을 로그에 남긴다
for try in 1 2 3; do
  if xcodebuild -exportArchive -archivePath "$TMP/App.xcarchive" \
    -exportOptionsPlist "$TMP/ExportOptions.plist" -exportPath "$TMP/export" \
    "${AUTH[@]}" 2>&1 | tee "$TMP/export.log" | tail -n 40; then break; fi
  LOGS=$(sed -n 's/.*Created bundle at path "\(.*\)".*/\1/p' "$TMP/export.log" | tail -n 1)
  if [ -d "$LOGS" ]; then
    grep -rhiE 'error|denied|forbidden|status code|statusCode|<html|resultString|userString' "$LOGS" 2>/dev/null \
      | sed -E 's/(Bearer|Authorization|token)[^,;]*/\1 (가림)/Ig' | cut -c1-400 | sort -u | tail -n 60 || true
  fi
  # 이미 올라갔는데 뒤에서 실패한 것이면 다시 올리지 않는다
  if [ "$try" = 3 ] || grep -qi 'upload' "$TMP/export.log"; then rm -f "$KEY"; exit 70; fi
  echo "내보내기 실패 ($try 번째). 30초 뒤에 다시 해 봐요."
  sleep 30
done
rm -f "$KEY"
echo "TestFlight 에 $V ($IOS_BUILD_NUMBER) 를 올렸어요."

VERSION="$V" BUILD_NUMBER="$IOS_BUILD_NUMBER" node scripts/testflight-distribute.mjs
