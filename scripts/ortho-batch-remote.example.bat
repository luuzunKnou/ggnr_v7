@echo off
setlocal
cd /d D:\workspace\ggnr_v7
if errorlevel 1 (
  echo [ERROR] cannot cd to project
  pause
  exit /b 1
)
set GGNR_ORTHO_TILE_PROCESSES=2
echo Year=2019 : CRS per block (0003=5187, 0004=5186), tile processes=2
echo.
call npx --yes tsx scripts/ortho-batch-andong.ts --year=2019 --continue-on-error
echo.
echo EXITCODE=%ERRORLEVEL%
echo.
pause
endlocal
