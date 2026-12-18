@echo off
cd /d "%~dp0"
call pm2 stop dkevo-evolution dkevo-backend
call pm2 list
