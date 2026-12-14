# 경산 정사 TIF → PMTiles (연도 순차). 이미 큰 .pmtiles 있으면 스킵.
# 로그: E:\temp\ortho_pmtiles_work\gs_all.log
$ErrorActionPreference = 'Continue'
$Py = 'D:\workspace\ggnr_v7\python\env\python.exe'
$Script = 'D:\workspace\ggnr_v7\scripts\ortho-to-pmtiles.py'
$SrcRoot = 'F:\경산시 도로철도과\정사영상25cm'
$OutDir = 'E:\정사영상\경산'
$WorkRoot = 'E:\temp\ortho_pmtiles_work'
$Log = Join-Path $WorkRoot 'gs_all.log'
$Years = @('2011', '2013', '2015', '2017', '2019', '2021', '2022', '2023', '2024', '2025')
$MinDoneBytes = 1GB

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
New-Item -ItemType Directory -Force -Path $WorkRoot | Out-Null

function Write-Log([string]$msg) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Add-Content -LiteralPath $Log -Value $line -Encoding UTF8
  Write-Host $line
}

Write-Log '=== 경산 전 연도 PMTiles 시작 ==='

foreach ($y in $Years) {
  $src = Join-Path $SrcRoot $y
  $out = Join-Path $OutDir ("satellite_{0}_5187.pmtiles" -f $y)
  $work = Join-Path $WorkRoot ("gs_{0}_full" -f $y)

  if (-not (Test-Path -LiteralPath $src)) {
    Write-Log "SKIP $y — 원본 폴더 없음: $src"
    continue
  }

  if ((Test-Path -LiteralPath $out) -and ((Get-Item -LiteralPath $out).Length -ge $MinDoneBytes)) {
    $gb = [math]::Round((Get-Item -LiteralPath $out).Length / 1GB, 2)
    Write-Log "SKIP $y — 이미 있음 (${gb} GB): $out"
    continue
  }

  Write-Log "START $y → $out"
  $t0 = Get-Date
  & $Py $Script `
    --year=$y `
    --source-dir $src `
    --out $out `
    --work $work `
    --processes 2
  $code = $LASTEXITCODE
  $mins = [math]::Round(((Get-Date) - $t0).TotalMinutes, 1)
  if ($code -eq 0 -and (Test-Path -LiteralPath $out)) {
    $gb = [math]::Round((Get-Item -LiteralPath $out).Length / 1GB, 2)
    Write-Log "OK $y (${mins} min, ${gb} GB)"
  } else {
    Write-Log "FAIL $y exit=$code (${mins} min)"
  }
}

Write-Log '=== 경산 전 연도 PMTiles 종료 ==='
