@echo off
chcp 65001 >nul
rem DSP Studio 一键启动（项目根目录版）：打开 release\DSP-Studio\index.html
cd /d "%~dp0"
if not exist "%~dp0release\DSP-Studio\index.html" (
  echo 找不到 release\DSP-Studio\index.html：请先在本目录运行 node tools\build.js 生成离线版。
  pause
  exit /b 1
)
start "" "%~dp0release\DSP-Studio\index.html"
