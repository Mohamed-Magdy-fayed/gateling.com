@echo off
rem Double-click to start the Gateling agent tower and its tunnel.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-tower.ps1" %*
pause
