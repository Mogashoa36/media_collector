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

rem Local development runs the dev profile (request trace, SQL log, seed data).
if not defined SPRING_PROFILES_ACTIVE set SPRING_PROFILES_ACTIVE=dev
call mvnw.cmd spring-boot:run %*

endlocal

