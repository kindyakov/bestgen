Unicode true
RequestExecutionLevel user
!include "LogicLib.nsh"
Name "Bestgen Update Fixture"
OutFile "${WORK}\Bestgen-windows-x64-setup.exe"
!define MAINBINARYSRCPATH "${WORK}\Bestgen Тест\bestgen.exe"
!define MAINBINARYNAME "bestgen"
!define PRODUCTNAME "Bestgen Update Fixture"
!define BESTGEN_DOWNLOAD_SCRIPT "${TAURI}\download-runtime.ps1"
!define BESTGEN_RUNTIME_BYTES 0
!define BESTGEN_RUNTIME_URL "https://127.0.0.1:55335/offline"
!macro CheckIfAppIsRunning TARGET NAME
  Abort "Unexpected recovery"
!macroend
!include "${TAURI}\installer-hooks.nsh"
Section
  ReadEnvStr $0 "BESTGEN_UPDATE_TARGET"
  ${If} $0 == ""
  ${OrIf} $0 != $INSTDIR
    SetErrorLevel 1
    Abort "Unexpected fixture directory"
  ${EndIf}
  !insertmacro BestgenLockInstallation
  SetOutPath $INSTDIR
  !insertmacro NSIS_HOOK_PREINSTALL
  !insertmacro BestgenInstallPayload
SectionEnd
