@echo off
cd /d "%~dp0"
if not exist "engine\Scripts\pythonw.exe" (
 echo Run Setup.cmd first.
 pause
 exit /b 1
)
start "" "engine\Scripts\pythonw.exe" -B -X utf8 "server.py"

