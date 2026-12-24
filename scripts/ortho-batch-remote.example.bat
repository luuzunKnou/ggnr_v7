@echo off
setlocal
cd /d D:\workspace\ggnr_v7
if errorlevel 1 (
  echo [ERROR] cannot cd to project
  pause
  exit /b 1
)
set GGNR_ORTHO_TILE_PROCESSES=2
set GGNR_ORTHO_REUSE_WARP=
echo Year=2019 FORCE reconvert (seam fix: east-then-west mosaic), tile processes=2
echo.
call npx --yes tsx scripts/ortho-batch-andong.ts --year=2019 --force --continue-on-error
echo.
echo EXITCODE=%ERRORLEVEL%
echo.
pause
endlocal
