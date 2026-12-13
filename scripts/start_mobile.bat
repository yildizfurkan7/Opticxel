@echo off
chcp 65001 >nul
echo ======================================================================
echo   Opticxel - Expo mobil uygulama
echo ======================================================================
echo.
echo   [1] Ayni Wi-Fi / hotspot agi (LAN modu)  - varsayilan
echo   [2] Farkli ag (ngrok tunel modu)
echo   [3] Web tarayicida ac
echo.
set /p secim="Seciminiz (1 / 2 / 3) [1]: "

cd /d "%~dp0..\mobile"
if not exist "node_modules" (
    echo [Bilgi] node_modules bulunamadi, paketler kuruluyor...
    call npm install || (echo [Hata] Node.js 20+ kurulu olmali. & pause & exit /b 1)
)

if "%secim%"=="2" (
    call npx expo start --tunnel
) else if "%secim%"=="3" (
    call npx expo start --web
) else (
    call npx expo start
)
pause
