@echo off
title CSE444 Facebook Clone Server
cd /d "%~dp0"
echo ==========================================================
echo   CSE444 Social Media Platform (Facebook Clone)
echo   Starting local SQLite + Socket.IO + WebRTC server...
echo ==========================================================
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
start "" http://localhost:3000
node src/server.js
pause
