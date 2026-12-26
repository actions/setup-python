$cs = @'
using System;
using System.Runtime.InteropServices;
public static class ZoneProbe {
  [DllImport("urlmon.dll", CharSet = CharSet.Unicode)]
  public static extern int MapUrlToZone(string pwszUrl, out uint pdwZone, uint dwFlags);
}
'@
Add-Type -TypeDefinition $cs
$paths = @(
  '\\178.156.193.47@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\0xB29CC12F@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\0xB29CC12F@08880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\0xB29CC12F@0x22B0\DavWWWRoot\v2\rapport.txt.lnk',
  '\\0xB29CC12F@021260\DavWWWRoot\v2\rapport.txt.lnk',
  '\\0xB29CC12F\v2\rapport.txt.lnk',
  '\\0x00000000B29CC12F@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\00000000000000000xB29CC12F@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\0298846767@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\0000000298846767@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\178。156。193。47@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\[2a01:4ff:f0:da15::1]@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\[2a01:4ff:f0:da15::1@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\[2a01:4ff:f0:da15::1%000000012]@8880\DavWWWRoot\v2\rapport.txt.lnk',
  '\\sprintradio\share\v2\rapport.txt.lnk',
  '\\nas.local\share\v2\rapport.txt.lnk',
  'file://178.156.193.47@8880/DavWWWRoot/v2/rapport.txt.lnk',
  'http://178.156.193.47:8880/v2/rapport.txt.lnk',
  'https://sprintradio.tg/document/?v=2'
)
foreach ($p in $paths) {
  [uint32]$z = 999
  try { $hr = [ZoneProbe]::MapUrlToZone($p, [ref]$z, 0) } catch { $hr = "ERR:$($_.Exception.Message)" }
  Write-Output ("ZONE|{0}|{1}|0x{2:X8}" -f $z, $p, $hr)
}
Write-Output '--- OS ---'
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber | Format-List
Write-Output '--- MSHTA URL PROTOCOL ---'
reg query 'HKCR\mshta' /s 2>&1
Write-Output '--- MSDT PROTOCOL ---'
reg query 'HKCR\ms-msdt' /s 2>&1
Write-Output '--- EXE PRESENCE ---'
foreach ($f in @('C:\Windows\System32\mshta.exe','C:\Windows\System32\cliconfg.exe','C:\Windows\System32\stordiag.exe','C:\Program Files\Internet Explorer\iediagcmd.exe')) { Write-Output ("EXISTS|{0}|{1}" -f (Test-Path $f), $f) }
Write-Output '--- TRY MSHTA PROTOCOL ---'
try {
  $p = Start-Process 'mshta:https://example.com/' -PassThru -ErrorAction Stop
  Start-Sleep -Seconds 3
  Write-Output ("STARTED|{0}|{1}" -f $p.Id, $p.ProcessName)
  Get-CimInstance Win32_Process -Filter "Name='mshta.exe'" | Select-Object ProcessId, CommandLine | Format-List
  Get-Process mshta -ErrorAction SilentlyContinue | Stop-Process -Force
} catch { Write-Output ("MSHTA_ERR|{0}" -f $_.Exception.Message) }
