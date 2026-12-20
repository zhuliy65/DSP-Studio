@echo off
chcp 65001 >nul
rem DSP Studio 一键启动：用默认浏览器打开同目录下的离线页面（不联网、不安装任何东西）
cd /d "%~dp0"
if not exist "%~dp0index.html" (
  echo 找不到 index.html：请把本文件与 index.html 放在同一个文件夹中。
  pause
  exit /b 1
)
start "" "%~dp0index.html"
