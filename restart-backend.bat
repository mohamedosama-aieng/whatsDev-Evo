@echo off
cd /d "%~dp0whatsdeveloper-backend"
echo Building TypeScript...
call npm run build
if %errorlevel% neq 0 exit /b 1
cd /d "%~dp0"
call pm2 restart dkevo-backend --update-env
if %errorlevel% neq 0 exit /b 1
call pm2 status dkevo-backend
