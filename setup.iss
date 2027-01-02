[Setup]
AppId=GuitarCoverLab.Desktop
AppName=GuitarCoverLab
AppVersion=0.6.0
AppPublisher=GuitarCoverLab
DefaultDirName={localappdata}\Programs\GuitarCoverLab
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
SetupIconFile=brand.ico
UninstallDisplayIcon={app}\GuitarCoverLab.exe
OutputDir=dist
OutputBaseFilename=GuitarCoverLab-0.6.0-Setup
Compression=lzma/fast
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
[Files]
Source: "dist\GuitarCoverLab\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\App Paths\gcl.exe"; ValueType: string; ValueName: ""; ValueData: "{app}\gcl.exe"; Flags: uninsdeletekey
[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked
[Icons]
Name: "{userprograms}\GuitarCoverLab"; Filename: "{app}\GuitarCoverLab.exe"; Check: not WizardSilent
Name: "{userdesktop}\GuitarCoverLab"; Filename: "{app}\GuitarCoverLab.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\GuitarCoverLab.exe"; Description: "Open GuitarCoverLab"; Flags: nowait postinstall skipifsilent
[Code]
function InitializeSetup(): Boolean;
var
  k, v: String;
  status: Integer;
begin
  k := 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  Result := RegQueryStringValue(HKLM32,k,'pv',v) or RegQueryStringValue(HKCU,k,'pv',v);
  if not Result then
    if SuppressibleMsgBox('Install Microsoft Edge WebView2 Runtime first, then restart Setup. Open Microsoft download page?',mbConfirmation,MB_YESNO,IDNO)=IDYES then
      ShellExec('open','https://developer.microsoft.com/microsoft-edge/webview2/','','',SW_SHOW,ewNoWait,status);
end;
