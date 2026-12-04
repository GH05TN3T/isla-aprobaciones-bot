@echo off
title ISLA BRAVA - Bot de aprobaciones
cd /d "%~dp0"
if not exist node_modules call npm install --omit=dev
:bucle
node index.js
echo.
echo El bot se cerro. Se vuelve a abrir en 15 segundos...
timeout /t 15 /nobreak >nul
goto bucle
