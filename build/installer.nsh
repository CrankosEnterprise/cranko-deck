!macro customInstall
  IfSilent doneWebcamInstall
  IfFileExists "$INSTDIR\resources\unity-capture\UnityCaptureFilter64.dll" 0 doneWebcamInstall
  MessageBox MB_YESNO|MB_ICONQUESTION "Deseja instalar o driver opcional de webcam virtual (Unity Video Capture) agora?$\r$\n$\r$\nEle é necessário para que programas do Windows (como Discord, OBS Studio e Zoom) reconheçam o celular como webcam.$\r$\n$\r$\nVocê também pode instalá-lo ou removê-lo depois na aba Câmera do Cranko Deck." IDNO doneWebcamInstall
  FileOpen $0 "$TEMP\cranko-install-webcam.cmd" w
  FileWrite $0 "@echo off$\r$\n"
  FileWrite $0 "set $\"DST=%ProgramData%\CrankoDeck\unity-capture$\"$\r$\n"
  FileWrite $0 "if not exist $\"%DST%$\" mkdir $\"%DST%$\"$\r$\n"
  FileWrite $0 "copy /Y $\"$INSTDIR\resources\unity-capture\UnityCaptureFilter64.dll$\" $\"%DST%\UnityCaptureFilter64.dll$\" >nul$\r$\n"
  FileWrite $0 "if exist $\"$INSTDIR\resources\unity-capture\UnityCaptureFilter32.dll$\" copy /Y $\"$INSTDIR\resources\unity-capture\UnityCaptureFilter32.dll$\" $\"%DST%\UnityCaptureFilter32.dll$\" >nul$\r$\n"
  FileWrite $0 "icacls $\"%DST%$\" /grant *S-1-5-32-545:(OI)(CI)RX /grant *S-1-5-19:(OI)(CI)RX /T /Q >nul 2>&1$\r$\n"
  FileWrite $0 "$\"%SystemRoot%\System32\regsvr32.exe$\" /s $\"%DST%\UnityCaptureFilter64.dll$\"$\r$\n"
  FileWrite $0 "if exist $\"%DST%\UnityCaptureFilter32.dll$\" if exist $\"%SystemRoot%\SysWOW64\regsvr32.exe$\" $\"%SystemRoot%\SysWOW64\regsvr32.exe$\" /s $\"%DST%\UnityCaptureFilter32.dll$\"$\r$\n"
  FileClose $0
  ExecShellWait "runas" "$SYSDIR\cmd.exe" '/c "$TEMP\cranko-install-webcam.cmd"' SW_HIDE
  Delete "$TEMP\cranko-install-webcam.cmd"
  doneWebcamInstall:
!macroend
