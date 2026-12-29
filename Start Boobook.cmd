@echo off
if exist "%~dp0runtime\node.exe" set "PATH=%~dp0runtime;%PATH%"
where node >nul 2>nul || (echo Boobook is not set up yet. Double-click "Install Boobook" first. & pause & exit /b 1)
node "%~dp0start.mjs"
if errorlevel 1 pause
