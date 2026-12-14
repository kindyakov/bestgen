!macro BestgenRun COMMAND
  Push $R0
  Push $R1
  Push $R2
  nsExec::ExecToStack `${COMMAND}`
  Pop $0
  Pop $R0
  DetailPrint "$R0"
  ${If} $0 != 0
    ReadEnvStr $R1 "BESTGEN_INSTALLER_TEST_LOG"
    ${If} $R1 != ""
      ClearErrors
      FileOpen $R2 "$R1" a
      ${IfNot} ${Errors}
        FileWrite $R2 "$R0$\r$\n"
        FileClose $R2
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Pop $R2
  Pop $R1
  Pop $R0
!macroend

!define BestgenPowerShell '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\download-runtime.ps1"'

!macro BestgenStage STAGE
  nsExec::Exec '${BestgenPowerShell} -Stage ${STAGE}'
  Pop $0
!macroend

!macro BestgenFailure MESSAGE DONE
  ${IfNot} ${Silent}
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "${MESSAGE}$\r$\n$\r$\nCopy diagnostics to the clipboard? Only setup stages, timings, byte counts and error codes are included." IDNO ${DONE}
    !insertmacro BestgenStage copy
    ${If} $0 != 0
      MessageBox MB_OK "Could not copy diagnostics. Check %LOCALAPPDATA%\Bestgen-Installer."
    ${EndIf}
  ${EndIf}
  ${DONE}:
  SetErrorLevel 1
  Abort "${MESSAGE}"
!macroend

!macro NSIS_HOOK_PREINSTALL
  InitPluginsDir
  File "/oname=$PLUGINSDIR\download-runtime.ps1" "${BESTGEN_DOWNLOAD_SCRIPT}"
  File "/oname=$PLUGINSDIR\bestgen.exe" "${MAINBINARYSRCPATH}"
  ${If} ${FileExists} "$INSTDIR\runtime.installing\.bestgen-runtime"
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    !insertmacro BestgenRun '"$PLUGINSDIR\bestgen.exe" --recover-runtime "$INSTDIR"'
    ${If} $0 != 0
      !insertmacro BestgenStage recovery-failed
      !insertmacro BestgenFailure "Could not recover the previous Bestgen installation." bestgen_recovery_error
    ${EndIf}
  ${EndIf}
  DetailPrint "Downloading and verifying Bestgen Studio..."
  !define BestgenDownload '${BestgenPowerShell} -Setup -Url "${BESTGEN_RUNTIME_URL}" -Sha256 "${BESTGEN_RUNTIME_SHA256}" -Archive "$PLUGINSDIR\bestgen-runtime.tar.gz" -ExpectedBytes ${BESTGEN_RUNTIME_BYTES}'
  ${If} ${Silent}
    !insertmacro BestgenRun '${BestgenDownload}'
  ${Else}
    SetDetailsView show
    nsExec::ExecToLog '${BestgenDownload}'
    Pop $0
  ${EndIf}
  !undef BestgenDownload
  ${If} $0 != 0
    !insertmacro BestgenFailure "Could not download or verify Bestgen Studio. See the installation details and try again." bestgen_download_error
  ${EndIf}
!macroend

; Used in place of copying the main executable, before Tauri registers the app.
!macro BestgenInstallPayload
  DetailPrint "Preparing and installing Bestgen Studio..."
  !insertmacro BestgenStage installing
  !insertmacro BestgenRun '"$PLUGINSDIR\bestgen.exe" --install-runtime "$INSTDIR"'
  ${If} $0 != 0
    !insertmacro BestgenStage install-failed
    !insertmacro BestgenFailure "Could not install Bestgen Studio. See the installation details and try again." bestgen_install_error
  ${EndIf}
  !insertmacro BestgenStage installed
  Delete "$PLUGINSDIR\bestgen-runtime.tar.gz"
!macroend

!macro BestgenLockInstallation
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\dev.bestgen.desktop.installer") p.r1 ?e'
  Pop $0
  ${If} $1 == 0
  ${OrIf} $0 == 183
    SetErrorLevel 1
    Abort "Another Bestgen installation is in progress."
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  InitPluginsDir
  File "/oname=$PLUGINSDIR\bestgen-maintenance.exe" "${MAINBINARYSRCPATH}"
  !insertmacro BestgenRun '"$PLUGINSDIR\bestgen-maintenance.exe" --uninstall-runtime "$INSTDIR"'
  ${If} $0 != 0
    SetErrorLevel 1
    Abort "Could not remove the Bestgen Studio runtime. See the installation details."
  ${EndIf}
!macroend
