@echo off
rem TechBase control panel - thin wrapper that hands off to techbase.ps1 so the
rem heavy lifting happens in PowerShell (menu, colors, log tailing, non-service
rem checks). All args pass through verbatim.
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0techbase.ps1" %*
exit /b %ERRORLEVEL%
