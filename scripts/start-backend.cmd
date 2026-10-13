@echo off
REM ---------------------------------------------------------------------------
REM Starts the Spring Boot backend on http://localhost:8080
REM
REM Run this from anywhere; paths are resolved relative to this script.
REM Press Ctrl+C in the window to stop it.
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0..\collector\collector"

echo.
echo   Media Collector - backend
echo   -------------------------
echo   API      : http://localhost:8080/api
echo   Videos   : http://localhost:8080/api/videos
echo   Stopping : press Ctrl+C
echo.

call mvnw.cmd spring-boot:run %*

endlocal

