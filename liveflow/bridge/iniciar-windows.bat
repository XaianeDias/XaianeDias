@echo off
title LiveFlow Bridge
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js nao encontrado. Instale em https://nodejs.org e tente novamente. & pause & exit /b 1)
if not exist node_modules (echo Instalando dependencias... & call npm install --omit=dev)
node server.js
pause
