; Steadfast: the uninstaller asks the app for permission first.
; The app (started with --steadfast-uninstall) exits 0 only when the lock allows the uninstall,
; or when no background service guards it. Updates (--updated) are not checked.
!macro customUnInit
  ${ifNot} ${isUpdated}
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --steadfast-uninstall' $0
    ${if} $0 != 0
      MessageBox MB_OK|MB_ICONSTOP "Steadfast can't be uninstalled until your lock allows it."
      Quit
    ${endIf}
  ${endIf}
!macroend

; After an install or update, start the background service again so it runs the new version.
; (The installer stops it to replace the files; if it isn't installed, this does nothing.)
!macro customInstall
  nsExec::Exec 'schtasks.exe /Run /TN "\Steadfast\Steadfast"'
  Pop $0
!macroend
