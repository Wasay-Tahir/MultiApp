# Custom hooks for the electron-builder NSIS installer (picked up automatically
# from the build/ folder).

!macro removeStaleInstallRecord ROOT_KEY
  ReadRegStr $0 ${ROOT_KEY} "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${if} $0 != ""
  ${andIfNot} ${FileExists} "$0\${APP_EXECUTABLE_FILENAME}"
    DeleteRegKey ${ROOT_KEY} "${UNINSTALL_REGISTRY_KEY}"
    DeleteRegKey ${ROOT_KEY} "${INSTALL_REGISTRY_KEY}"
  ${endIf}
  ClearErrors
!macroend

# If the app's files are gone but Windows still has it registered (interrupted
# uninstall, folder deleted by hand), forget the old record so setup doesn't
# claim the app is already installed.
!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${if} ${RunningX64}
      SetRegView 64
    ${endIf}
    !insertmacro removeStaleInstallRecord HKCU
    !insertmacro removeStaleInstallRecord HKLM
  !endif
!macroend

# Setup keeps a full copy of itself for differential auto-updates. This app
# doesn't auto-update, so don't leave ~100 MB behind.
!macro customInstall
  SetShellVarContext current
  RMDir /r "$LOCALAPPDATA\multigram-desktop-updater"
  ${if} $installMode == "all"
    SetShellVarContext all
  ${endIf}
!macroend

# A real uninstall removes accounts and Instagram logins too. Setup also runs
# the old uninstaller when upgrading (isUpdated) and that must keep them.
# (electron-builder's deleteAppDataOnUninstall is documented as one-click only.)
!macro customUnInstall
  ${ifNot} ${isUpdated}
    # App data is always per user, even for an all-users install.
    SetShellVarContext current
    RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
    RMDir /r "$LOCALAPPDATA\multigram-desktop-updater"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend
