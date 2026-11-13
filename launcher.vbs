' Peluncur Dashboard Akses Daerah (tanpa jendela konsol).
' - Memastikan server lokal berjalan (menjalankannya tersembunyi bila belum), lalu membuka dashboard
'   sebagai jendela aplikasi (Edge/Chrome mode --app).
' - Argumen "server": hanya memastikan server berjalan, tidak membuka jendela (dipakai untuk autostart).
Option Explicit

Const PORT = 8765

Dim sh, fso, dir, url, mode, i
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
url = "http://localhost:" & PORT & "/"
mode = ""
If WScript.Arguments.Count > 0 Then mode = LCase(WScript.Arguments(0))

' Server kita menjawab /api/ping tanpa token dengan 401 + pesan "Token tidak valid".
Function ServerUp()
  Dim http
  ServerUp = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1000, 1000, 1000, 1000
  http.open "GET", "http://127.0.0.1:" & PORT & "/api/ping", False
  http.send
  If Err.Number = 0 Then
    If InStr(http.responseText, "Token tidak valid") > 0 Then ServerUp = True
  End If
  Err.Clear
  On Error GoTo 0
End Function

Function FindBrowser()
  Dim pf, pf86, la, c, p
  pf = sh.ExpandEnvironmentStrings("%ProgramFiles%")
  pf86 = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%")
  la = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%")
  c = Array(pf86 & "\Microsoft\Edge\Application\msedge.exe", pf & "\Microsoft\Edge\Application\msedge.exe", _
            pf & "\Google\Chrome\Application\chrome.exe", pf86 & "\Google\Chrome\Application\chrome.exe", _
            la & "\Google\Chrome\Application\chrome.exe")
  FindBrowser = ""
  For Each p In c
    If fso.FileExists(p) Then
      FindBrowser = p
      Exit Function
    End If
  Next
End Function

If Not ServerUp() Then
  ' pasang dependensi sekali saja
  If Not fso.FolderExists(dir & "\node_modules") Then
    sh.Run "cmd /c cd /d """ & dir & """ && npm install --no-audit --no-fund", 0, True
  End If
  If Not fso.FolderExists(dir & "\data") Then fso.CreateFolder dir & "\data"
  ' jaga ukuran log
  If fso.FileExists(dir & "\data\server.log") Then
    If fso.GetFile(dir & "\data\server.log").Size > 1048576 Then fso.DeleteFile dir & "\data\server.log", True
  End If
  sh.Run "cmd /c cd /d """ & dir & """ && node server.js >> ""data\server.log"" 2>&1", 0, False

  For i = 1 To 40
    WScript.Sleep 500
    If ServerUp() Then Exit For
  Next
  If Not ServerUp() Then
    MsgBox "Server dashboard gagal berjalan." & vbCrLf & vbCrLf & "Pastikan Node.js terpasang, lalu lihat data\server.log.", vbCritical, "Dashboard Akses Daerah"
    WScript.Quit 1
  End If
End If

If mode = "server" Then WScript.Quit 0

Dim browser
browser = FindBrowser()
If browser = "" Then
  sh.Run url, 1, False
Else
  sh.Run """" & browser & """ --app=" & url, 1, False
End If
