@echo off
setlocal
cd /d D:\workspace\ggnr_v7
if errorlevel 1 (
  echo [ERROR] cannot cd to project
  pause
  exit /b 1
)
set GGNR_ORTHO_TILE_PROCESSES=2
set GGNR_ORTHO_REUSE_WARP=E:\temp\ortho_work\ortho_xyz_satellite_2012_5186_25cm_2012_0019_east_36803_36803080_1796172497876\warp_3857.tif
echo Retry year=2012 CRS=5186, reuse preserved warp, tile processes=2
echo.
call npx --yes tsx scripts/ortho-batch-andong.ts --year=2012 --force --continue-on-error
echo.
echo EXITCODE=%ERRORLEVEL%
echo.
pause
endlocal
