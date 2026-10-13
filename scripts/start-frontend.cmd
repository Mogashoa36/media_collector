@echo off
REM ---------------------------------------------------------------------------
REM Starts the Angular dev server on http://localhost:8081
REM
REM The Angular port is fixed to 8081 in angular.json.
REM The extension/UI talks to the backend at the URL in
REM src\components\video-vault\js\config.js.
REM Press Ctrl+C in the window to stop it.
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0..\collector_front\collector_frontend"

echo.
echo   Media Collector - frontend
echo   --------------------------
echo   Site     : http://localhost:8081
echo   Stopping : press Ctrl+C
echo.

if not exist "node_modules" (
  echo   node_modules not found - installing dependencies first...
  call npm install
  if errorlevel 1 (
    echo   npm install failed.
    exit /b 1
  )
  echo.
)

call npm start

endlocal
