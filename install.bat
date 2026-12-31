@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
for %%P in ("..") do set "parentPath=%%~fP"
for %%P in ("%parentPath%") do set "parent=%%~nxP"
if /i "%parent%"=="custom_nodes" goto extension
call start_spaces.bat --install %*
set "rc=%errorlevel%"
popd
exit /b %rc%
:extension
echo ComfyUI Spaces setup
set "rc=1"
set "py=%COMFYUI_PYTHON%"
if defined py goto run
for %%P in ("..\..\.venv\Scripts\python.exe" "..\..\venv\Scripts\python.exe" "..\..\..\python_embeded\python.exe") do (
    if exist "%%~fP" (
        set "py=%%~fP"
        goto run
    )
)
if defined VIRTUAL_ENV set "py=%VIRTUAL_ENV%\Scripts\python.exe"
if not defined py if defined CONDA_PREFIX set "py=%CONDA_PREFIX%\python.exe"
:run
if not defined py goto missing
if not exist "%py%" goto missing
echo Using "%py%"
"%py%" -u install.py install --agent %*
set "rc=%errorlevel%"
goto finish
:missing
echo Could not find ComfyUI's Python. Activate its environment or set
echo COMFYUI_PYTHON to the full path of its python.exe and run install.bat again.
:finish
if not "%rc%"=="0" echo Spaces installation failed. See the message above.
popd
if not defined SPACES_NO_PAUSE pause
exit /b %rc%
