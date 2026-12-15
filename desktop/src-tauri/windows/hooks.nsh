; The installer and uninstaller replace or remove the engine's files, which Windows keeps
; locked while it runs: an engine left by the app's last run (the updater quits the app
; and starts this installer at once) is ended first. Its name is desktop/shell.env
; ENGINE_NAME (tests/test_gui_desktop.py holds them equal).
!macro NSIS_HOOK_PREINSTALL
  nsExec::Exec 'taskkill /F /T /IM fluorostats-server.exe'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::Exec 'taskkill /F /T /IM fluorostats-server.exe'
!macroend
