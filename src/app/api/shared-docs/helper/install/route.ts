import { NextRequest, NextResponse } from 'next/server'
import { serverBase } from '@/service/sharedDocsDemoStore'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * 공유자료함 시안: PC 열기 도우미 설치 파일 (#3590).
 * 설치 = 현재 사용자 영역(HKCU)에 ggnr-open:// 주소를 등록하고 도우미 스크립트를 %LOCALAPPDATA%\GgnrOpen 에 둔다(관리자 권한 불필요).
 * ?part=script → 도우미 스크립트(ps1), 그 밖 → 설치 파일(cmd)
 */
const HELPER_PS1 = String.raw`param([string]$Uri)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web, System.Windows.Forms, System.Drawing
$home2 = Join-Path $env:LOCALAPPDATA 'GgnrOpen'
$log = Join-Path $home2 'ggnr-open.log'
function Log($m) { Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $m) -Encoding UTF8 }
$tip = New-Object System.Windows.Forms.NotifyIcon
$tip.Icon = [System.Drawing.SystemIcons]::Information
$tip.Text = '공간누리 자료함 열기 도우미'
$tip.Visible = $true
function Say($m) { $tip.BalloonTipTitle = '공간누리 자료함'; $tip.BalloonTipText = $m; $tip.ShowBalloonTip(5000) }
function IsLocked($p) { try { $s = [IO.File]::Open($p, 'Open', 'ReadWrite', 'None'); $s.Close(); return $false } catch { return $true } }
function ReadShared($p) {
  $fs = [IO.File]::Open($p, 'Open', 'Read', 'ReadWrite, Delete')
  try { $ms = New-Object IO.MemoryStream; $fs.CopyTo($ms); return ,$ms.ToArray() } finally { $fs.Close() }
}
try {
  $u = [Uri]$Uri
  $q = [System.Web.HttpUtility]::ParseQueryString($u.Query)
  $server = $q['s']; $t = $q['t']
  if (-not $server -or -not $t) { throw '잘못된 열기 주소입니다.' }
  $api = $server + '/api/shared-docs/helper?t=' + [Uri]::EscapeDataString($t)
  $dir = Join-Path $env:TEMP ('GgnrOpen\' + $t.Substring(0, 12))
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $tmp = Join-Path $dir 'download.tmp'
  $res = Invoke-WebRequest -Uri $api -UseBasicParsing -OutFile $tmp -PassThru
  $name = [Uri]::UnescapeDataString([string]$res.Headers['X-File-Name'])
  $name = $name -replace '[\\/:*?"<>|]', '_'
  $file = Join-Path $dir $name
  Move-Item -Force $tmp $file
  Log ('open ' + $name)
  Start-Process -FilePath $file
  Say ($name + ' 파일을 열었습니다. 저장하면 새 판으로 올라갑니다.')
  $last = (Get-Item $file).LastWriteTimeUtc
  $seenLock = $false; $start = Get-Date; $freeSince = Get-Date
  while ($true) {
    Start-Sleep -Seconds 2
    $locked = IsLocked $file
    if ($locked) { $seenLock = $true; $freeSince = Get-Date }
    $now = (Get-Item $file).LastWriteTimeUtc
    if ($now -ne $last) {
      Start-Sleep -Seconds 2
      $bytes = ReadShared $file
      $r = Invoke-RestMethod -Uri $api -Method Post -Body $bytes -ContentType 'application/octet-stream'
      $last = $now
      Log ('upload v' + $r.no)
      Say ('저장한 내용을 새 판 v' + $r.no + '(으)로 올렸습니다.')
    }
    if ($seenLock -and -not $locked -and ((Get-Date) - $freeSince).TotalSeconds -ge 10) { break }
    if (((Get-Date) - $start).TotalHours -ge 8) { break }
  }
  Log ('close ' + $name)
} catch {
  Log ('error ' + $_.Exception.Message)
  Say ('열기 실패: ' + $_.Exception.Message)
  Start-Sleep -Seconds 6
} finally {
  $tip.Visible = $false
  $tip.Dispose()
}
`

function installCmd(base: string): string {
  const lines = [
    '@echo off',
    'setlocal',
    'set "DIR=%LOCALAPPDATA%\\GgnrOpen"',
    'if not exist "%DIR%" mkdir "%DIR%"',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -UseBasicParsing -Uri '${base}/api/shared-docs/helper/install?part=script' -OutFile ($env:LOCALAPPDATA + '\\GgnrOpen\\ggnr-open.ps1')"`,
    'if errorlevel 1 goto fail',
    'reg add "HKCU\\Software\\Classes\\ggnr-open" /ve /d "URL:GGNR Open" /f >nul',
    'reg add "HKCU\\Software\\Classes\\ggnr-open" /v "URL Protocol" /d "" /f >nul',
    'reg add "HKCU\\Software\\Classes\\ggnr-open\\shell\\open\\command" /ve /d "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \\"%DIR%\\ggnr-open.ps1\\" \\"%%1\\"" /f >nul',
    'if errorlevel 1 goto fail',
    'echo.',
    'echo [GGNR] File helper installed. Go back to the browser and click Open again.',
    'echo.',
    'pause',
    'exit /b 0',
    ':fail',
    'echo [GGNR] Install failed. Check the network and try again.',
    'pause',
    'exit /b 1',
  ]
  return lines.join('\r\n') + '\r\n'
}

export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get('part') === 'script') {
    // PowerShell 5.1이 한글을 읽도록 UTF-8 BOM을 붙인다
    return new NextResponse('﻿' + HELPER_PS1.replace(/\r?\n/g, '\r\n'), {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
  const base = serverBase(req).replace(/['"%&^|<>]/g, '')
  return new NextResponse(installCmd(base), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="ggnr-open-setup.cmd"',
      'Cache-Control': 'no-store',
    },
  })
}
