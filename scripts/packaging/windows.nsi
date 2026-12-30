Unicode true
!include "MUI2.nsh"

Name "SkyCode"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\SkyCode"
InstallDirRegKey HKCU "Software\SkyCode" "InstallDir"
RequestExecutionLevel user
Icon "${ICON}"
UninstallIcon "${ICON}"

!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "English"

Section "SkyCode"
  SetRegView 64
  SetOutPath "$INSTDIR"
  File "${PAYLOAD}/skycode.exe"
  File "${PAYLOAD}/skycode-engine.exe"
  File /r "${PAYLOAD}/komputer"
  File "${PAYLOAD}/LICENSE"
  File "${PAYLOAD}/THIRD_PARTY_NOTICES.md"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\SkyCode.lnk" "$INSTDIR\skycode.exe"
  WriteRegStr HKCU "Software\SkyCode" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SkyCode" "DisplayName" "SkyCode"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SkyCode" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Classes\skycode" "" "URL:SkyCode"
  WriteRegStr HKCU "Software\Classes\skycode" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\skycode\shell\open\command" "" '"$INSTDIR\skycode.exe" "%1"'
SectionEnd

Section "Uninstall"
  SetRegView 64
  Delete "$SMPROGRAMS\SkyCode.lnk"
  Delete "$INSTDIR\skycode.exe"
  Delete "$INSTDIR\skycode-engine.exe"
  RMDir /r "$INSTDIR\komputer"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\THIRD_PARTY_NOTICES.md"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Classes\skycode"
  DeleteRegKey HKCU "Software\SkyCode"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SkyCode"
SectionEnd
