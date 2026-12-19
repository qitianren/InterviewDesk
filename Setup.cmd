@echo off
cd /d "%~dp0"
py -3.12 -m venv engine || goto failed
engine\Scripts\python.exe -m pip install numpy==2.3.5 av==19.1.0 sherpa-onnx==2.0.4 || goto failed
engine\Scripts\python.exe download_models.py || goto failed
echo Ready. Run Start.cmd
pause
exit /b 0
:failed
echo Setup failed. Check Python 3.12 and network access.
pause
exit /b 1
