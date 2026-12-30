@echo off
setlocal
pushd "%~dp0desktop" || exit /b 1
where npm.cmd >nul 2>nul || (echo Install Node.js 22.12 or newer to launch Spaces Desktop. & goto failed)
if not exist node_modules\.bin\electron.cmd (
    call npm ci --no-audit --no-fund || goto failed
)
call npm start -- %* || goto failed
popd
exit /b 0
:failed
popd
pause
exit /b 1
