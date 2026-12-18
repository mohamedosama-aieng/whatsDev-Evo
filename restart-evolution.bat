@echo off
cd /d "%~dp0"
call pm2 restart dkevo-evolution
if %errorlevel% neq 0 exit /b 1
call pm2 status dkevo-evolution
