#!/bin/sh
# Xcode Cloud (애플 빌드 서버)가 저장소를 받은 직후 실행한다.
# 화면(웹) 빌드를 만들고 Capacitor 로 ios 프로젝트에 복사한 뒤, 버전 번호를 넣는다.
set -e
cd "$CI_PRIMARY_REPOSITORY_PATH"

export HOMEBREW_NO_AUTO_UPDATE=1
export HOMEBREW_NO_INSTALL_CLEANUP=1
brew install node@24
export PATH="$(brew --prefix node@24)/bin:$PATH"
node -v

npm ci
npx vite build
npx cap sync ios

# 앱 버전 = package.json 의 version, 빌드 번호 = 1000 + Xcode Cloud 빌드 번호
# (깃허브에서 올리던 빌드 번호와 겹치지 않게 1000 부터 쓴다)
V=$(node -p "require('./package.json').version")
B=$((1000 + ${CI_BUILD_NUMBER:-0}))
sed -i '' -e "s/MARKETING_VERSION = [^;]*;/MARKETING_VERSION = $V;/" \
          -e "s/CURRENT_PROJECT_VERSION = [^;]*;/CURRENT_PROJECT_VERSION = $B;/" \
          ios/App/App.xcodeproj/project.pbxproj
echo "version $V ($B)"
