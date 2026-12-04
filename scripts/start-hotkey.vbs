' Launches AgyQuickSketch Windows hotkey & floating button tray daemon completely windowless
Dim fso, scriptDir, pluginRoot, psScript, dataDir, shell, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
pluginRoot = fso.GetParentFolderName(scriptDir)
psScript = scriptDir & "\hotkey-daemon.ps1"

Set shell = CreateObject("WScript.Shell")
If WScript.Arguments.Count >= 1 Then
  dataDir = WScript.Arguments(0)
Else
  dataDir = shell.ExpandEnvironmentStrings("%USERPROFILE%") & "\.gemini\antigravity\plugin_data\agy-fast-sketch"
End If

cmd = "powershell.exe -NoProfile -InputFormat None -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File """ & psScript & """ -PluginRoot """ & pluginRoot & """ -DataDir """ & dataDir & """"
shell.Run cmd, 0, False
