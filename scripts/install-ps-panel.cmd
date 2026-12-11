@echo off
rem 双击安装 PS 面板；加参数 -Uninstall 卸载
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-ps-panel.ps1" %*
pause
