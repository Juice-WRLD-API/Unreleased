@echo off
cd /d "%~dp0\.."
call npm run electron:frozen
if errorlevel 1 pause
