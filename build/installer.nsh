# Picked up by electron-builder automatically (default buildResources folder "build").

# What the stock uninstaller leaves behind, so that nothing of the app stays after an uninstall.
# Skipped on updates, where the old uninstaller runs first and the autostart setting and the
# update cache have to survive.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    # Electron registers the login item as "electron.app.<app name>" under HKCU, whatever the install mode.
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.${PRODUCT_FILENAME}"

    # The installer keeps a copy of itself for differential updates (the app has no updater, but the
    # installer writes it anyway). It is always per user, like the app data.
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}
    RMDir /r "$LOCALAPPDATA\${APP_PACKAGE_NAME}-updater"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
  ${endIf}
!macroend
