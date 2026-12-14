Unicode true
RequestExecutionLevel user
!include "LogicLib.nsh"
Name "Bestgen UI Test"
OutFile "${WORK}\probe.exe"
AutoCloseWindow true
Page instfiles
!define MAINBINARYSRCPATH "${LAUNCHER}"
!define MAINBINARYNAME "bestgen"
!define PRODUCTNAME "Bestgen UI Test"
!define BESTGEN_DOWNLOAD_SCRIPT "${TAURI}\download-runtime.ps1"
!define BESTGEN_RUNTIME_URL "https://127.0.0.1/offline"
!macro CheckIfAppIsRunning TARGET NAME
  Abort "Unexpected recovery"
!macroend
!include "${TAURI}\installer-hooks.nsh"
Section
  StrCpy $INSTDIR "$EXEDIR\installed"
  SetOutPath "$INSTDIR"
  !insertmacro NSIS_HOOK_PREINSTALL
  !insertmacro BestgenInstallPayload
  ; Read back the Unicode list in the installer process (LVM_GETITEMTEXTW).
  FindWindow $1 "#32770" "" $HWNDPARENT
  GetDlgItem $2 $1 1016
  SendMessage $2 0x1004 0 0 $3
  System::Alloc 2048
  Pop $4
  System::Call '*(&i4 0, i 0, i 0, i 0, i 0, p r4, i 1024, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0).p r5'
  FileOpen $6 "$EXEDIR\details.txt" w
  StrCpy $7 0
  ${While} $7 < $3
    SendMessage $2 0x1073 $7 $5
    System::Call '*$4(&w1024 .r8)'
    FileWrite $6 "$8$\r$\n"
    IntOp $7 $7 + 1
  ${EndWhile}
  FileClose $6
  System::Free $5
  System::Free $4
  SetErrorLevel 0
  Quit
SectionEnd
