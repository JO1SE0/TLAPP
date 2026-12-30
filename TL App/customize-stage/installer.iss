; ClientRoot y AppVersion se pueden pasar por linea de comandos (/DClientRoot=... /DAppVersion=...);
; asi los arma .github/workflows/release.yml sin editar este archivo.
#ifndef ClientRoot
  #define ClientRoot AddBackslash(SourcePath) + ".."
#endif
#ifndef AppVersion
  #define AppVersion "1.0.41"
#endif

[Setup]
AppId={{A9682B83-0486-49E7-BF4D-03FA8D1C3E5D}
AppName=Haxtral
AppVersion={#AppVersion}
AppPublisher=Miclo
DefaultDirName={localappdata}\Programs\Haxtral
DefaultGroupName=Haxtral
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir={#ClientRoot}
OutputBaseFilename=Haxtral-Setup-{#AppVersion}
SetupIconFile={#ClientRoot}\haxtral.ico
UninstallDisplayIcon={app}\Haxtral.exe
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=no

[Tasks]
Name: "desktopicon"; Description: "Crear un acceso directo en el escritorio"; Flags: unchecked

[Files]
Source: "{#ClientRoot}\Haxtral.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\chrome_100_percent.pak"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\chrome_200_percent.pak"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\d3dcompiler_47.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\ffmpeg.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\icudtl.dat"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\libEGL.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\libGLESv2.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\LICENSE.electron.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\LICENSES.chromium.html"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\resources.pak"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\snapshot_blob.bin"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\v8_context_snapshot.bin"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\vk_swiftshader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\vulkan-1.dll"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "{#ClientRoot}\vk_swiftshader_icd.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#ClientRoot}\locales\*"; DestDir: "{app}\locales"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#ClientRoot}\swiftshader\*"; DestDir: "{app}\swiftshader"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#ClientRoot}\resources\app.asar"; DestDir: "{app}\resources"; Flags: ignoreversion
Source: "{#ClientRoot}\resources\elevate.exe"; DestDir: "{app}\resources"; Flags: ignoreversion

[InstallDelete]
; Hasta la 1.0.61 la app se llamaba TL App: se instala en la misma carpeta y saca lo viejo.
Type: files; Name: "{app}\TL App.exe"
Type: files; Name: "{autoprograms}\TL App.lnk"
Type: files; Name: "{autodesktop}\TL App.lnk"

[Icons]
Name: "{autoprograms}\Haxtral"; Filename: "{app}\Haxtral.exe"; WorkingDir: "{app}"; IconFilename: "{app}\Haxtral.exe"
Name: "{autodesktop}\Haxtral"; Filename: "{app}\Haxtral.exe"; WorkingDir: "{app}"; IconFilename: "{app}\Haxtral.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Haxtral.exe"; Description: "Iniciar Haxtral"; Flags: nowait postinstall skipifsilent
