@echo off
title Video LAN Server

echo ==================================================
echo     WiFi Video LAN Server - Quick Start
echo ==================================================
echo.

node --version >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Node.js not found!
    echo Please install Node.js: https://nodejs.org/
    echo.
    pause
    exit /b 1
)

echo [OK] Node.js ready
echo.

if exist "node_modules\" goto deps_done

echo [..] Installing dependencies (first run only)...
echo.
call npm install
if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] npm install failed. Check network.
    pause
    exit /b 1
)
echo.
echo [OK] Dependencies installed
echo.

:deps_done

echo ==================================================
echo  Starting server ...
echo  Press Ctrl+C to stop
echo ==================================================
echo.

node server.js

echo.
echo Server stopped.
pause
