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

!macro NSIS_HOOK_PREINSTALL
  InitPluginsDir
  File "/oname=$PLUGINSDIR\bestgen.exe" "${MAINBINARYSRCPATH}"
  ${If} ${FileExists} "$INSTDIR\runtime.installing\.bestgen-runtime"
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    !insertmacro BestgenRun '"$PLUGINSDIR\bestgen.exe" --recover-runtime "$INSTDIR"'
    ${If} $0 != 0
      SetErrorLevel 1
      Abort "Could not recover the previous Bestgen installation."
    ${EndIf}
  ${EndIf}
  File "/oname=$PLUGINSDIR\download-runtime.ps1" "${BESTGEN_DOWNLOAD_SCRIPT}"
  DetailPrint "Downloading and verifying Bestgen Studio..."
  !define BestgenDownload '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\download-runtime.ps1" -Url "${BESTGEN_RUNTIME_URL}" -Sha256 "${BESTGEN_RUNTIME_SHA256}" -Archive "$PLUGINSDIR\bestgen-runtime.tar.gz" -ExpectedBytes ${BESTGEN_RUNTIME_BYTES}'
  ${If} ${Silent}
    !insertmacro BestgenRun '${BestgenDownload}'
  ${Else}
    SetDetailsView show
    nsExec::ExecToLog '${BestgenDownload}'
    Pop $0
  ${EndIf}
  !undef BestgenDownload
  ${If} $0 != 0
    SetErrorLevel 1
    Abort "Could not download or verify Bestgen Studio. See the installation details and try again."
  ${EndIf}
!macroend

; Used in place of copying the main executable, before Tauri registers the app.
!macro BestgenInstallPayload
  DetailPrint "Preparing and installing Bestgen Studio..."
  !insertmacro BestgenRun '"$PLUGINSDIR\bestgen.exe" --install-runtime "$INSTDIR"'
  ${If} $0 != 0
    SetErrorLevel 1
    Abort "Could not install Bestgen Studio. See the installation details and try again."
  ${EndIf}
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
