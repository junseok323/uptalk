; 항상 "현재 사용자"로 설치 (AppData\Local\Programs). 관리자 허용 창 없이 업데이트된다.
; 화면 있는 설치: 설치 대상 고르는 단계를 건너뛰고 내 계정으로
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
; 조용한 자동 업데이트: 예전에 "모든 사용자"로 깔린 PC라도 관리자 권한을 요청하지 않고 내 계정 위치에 설치
!macro customInit
  StrCpy $hasPerMachineInstallation "0"
  StrCpy $hasPerUserInstallation "1"
  !insertmacro setInstallModePerUser
!macroend
