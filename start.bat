@echo off
rem Double-click to start PlumeCast. Close this window to stop it.
title PlumeCast
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org and try again.
  pause
  exit /b 1
)

rem Already running? Just open it.
curl -s -m 3 http://localhost:4173/ 2>nul | find "PlumeCast" >nul
if not errorlevel 1 (
  echo PlumeCast is already running. Opening it in your browser.
  start "" http://localhost:4173/
  exit /b 0
)

if not exist node_modules (
  echo First run: installing. This happens only once.
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

call npm run dev -- --open
pause
