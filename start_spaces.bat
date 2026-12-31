@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0desktop" || exit /b 1
set "runtime=%cd%\..\.spaces-tools\node-v24.24.0"
if exist "%runtime%\node.exe" set "PATH=%runtime%;%PATH%"
where npm.cmd >nul 2>nul || goto setup
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(+(a<22||a===22&&b<12))" >nul 2>nul || goto setup
if not exist node_modules\.bin\electron.cmd goto setup
if exist node_modules\electron\path.txt goto launch
:setup
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File ".\bootstrap.ps1" || goto failed
if exist "%runtime%\node.exe" set "PATH=%runtime%;%PATH%"
:launch
for /f %%V in ('node -v') do set "SPACES_NODE_VERSION=%%V"
call npm start -- %* || goto failed
popd
exit /b 0
:failed
popd
exit /b 1
