@echo off
setlocal EnableExtensions

REM ============================================================
REM  AI-Workbench launcher
REM
REM    start.bat            run the desktop app in dev mode
REM    start.bat web        run the UI only, in your browser
REM    start.bat build      compile an optimised standalone EXE
REM    start.bat installer  as above, plus an NSIS installer (needs network)
REM    start.bat icon       generate src-tauri\icons from app-icon.png
REM    start.bat clean      remove node_modules, dist and Rust target
REM ============================================================

REM Always operate from the folder this script lives in, so double-clicking
REM works no matter what the shell's current directory happens to be.
cd /d "%~dp0"

set "MODE=%~1"
if "%MODE%"=="" set "MODE=desktop"

echo.
echo   AI-Workbench  --  %MODE%
echo   ------------------------------------------------
echo.

REM ---- Node ---------------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo   [X] Node.js was not found on PATH.
  echo       Install the LTS build from https://nodejs.org and reopen this window.
  goto :fail
)
for /f "tokens=*" %%v in ('node --version') do set "NODEV=%%v"
echo   [ok] Node %NODEV%

REM ---- Dependencies -------------------------------------------
if not exist "node_modules\" (
  echo   [..] node_modules missing, installing dependencies. This takes a minute.
  echo.
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :npmfail
  echo.
  echo   [ok] Dependencies installed
) else (
  echo   [ok] Dependencies present
)

if /i "%MODE%"=="clean" goto :clean
if /i "%MODE%"=="web"   goto :web
if /i "%MODE%"=="icon"  goto :icon

REM ---- Rust, only needed for the modes that compile the shell --
REM A freshly installed rustup is on disk but absent from the PATH of any
REM shell that was already open. Recover that case instead of failing.
where cargo >nul 2>nul
if errorlevel 1 (
  if exist "%USERPROFILE%\.cargo\bin\cargo.exe" (
    set "PATH=%PATH%;%USERPROFILE%\.cargo\bin"
    echo   [..] cargo found on disk but not on PATH, adding it for this run
  )
)
where cargo >nul 2>nul
if errorlevel 1 (
  echo   [X] Rust/cargo was not found.
  echo       Install it from https://rustup.rs then CLOSE and REOPEN this window
  echo       so the new PATH takes effect.
  echo.
  echo       No Rust yet? You can still run the interface with:  start.bat web
  goto :fail
)
for /f "tokens=*" %%v in ('cargo --version') do set "CARGOV=%%v"
echo   [ok] %CARGOV%

REM ---- MSVC linker --------------------------------------------
REM rustc on Windows shells out to MSVC's link.exe. Without the C++ build
REM tools the failure surfaces hundreds of lines into a cargo build as a
REM bare "linker `link.exe` not found", so check for it up front.
REM vswhere.exe alone proves nothing: the VS bootstrapper drops it before it
REM installs anything, so testing for the file gives a false positive while a
REM install is still in flight. Ask it for the C++ component specifically.
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
set "VCPATH="
if exist "%VSWHERE%" (
  for /f "usebackq tokens=*" %%i in (`"%VSWHERE%" -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -latest -property installationPath 2^>nul`) do set "VCPATH=%%i"
)
if not defined VCPATH (
  echo   [X] Visual Studio C++ build tools were not found.
  echo       Rust needs MSVC's linker and the Windows SDK to build on Windows.
  echo       Install with:
  echo.
  echo         winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Component.VC.Tools.x86.x64 --add Microsoft.VisualStudio.Component.Windows11SDK.22621"
  echo.
  echo       If an install is running right now, wait for it to finish and retry.
  goto :fail
)
echo   [ok] MSVC build tools at %VCPATH%

REM ---- Icons --------------------------------------------------
REM tauri-build embeds icons\icon.ico into the Windows resource file. A
REM missing icon fails the BUILD SCRIPT before a single line of our Rust is
REM compiled -- and dev runs that same script, so this is not release-only.
if not exist "src-tauri\icons\icon.ico" (
  echo   [!] src-tauri\icons\icon.ico is missing, generating the icon set
  call :makeicons
  if errorlevel 1 goto :fail
) else (
  echo   [ok] Icons present
)

if /i "%MODE%"=="build" goto :build
if /i "%MODE%"=="installer" goto :build
goto :desktop

REM ============================================================

:desktop
echo.
echo   Starting the desktop app. First run compiles Rust and can take
echo   several minutes; later runs start in seconds.
echo   Press Ctrl+C in this window to stop.
echo.
call npm run desktop
if errorlevel 1 goto :runfail
goto :done

:web
echo.
echo   Starting the UI only at http://localhost:1420
echo   Native webview tabs show a placeholder here; everything else works.
echo   Press Ctrl+C in this window to stop.
echo.
call npm run dev
if errorlevel 1 goto :runfail
goto :done

:build
echo.
echo   Building a release bundle. This is slow the first time.
echo.
REM cargo cannot overwrite target\release\ai-workbench.exe while a copy of it
REM is running -- the build dies with "Access is denied. (os error 5)" after
REM the whole compile has already happened. Clear it out first.
tasklist /fi "imagename eq ai-workbench.exe" 2>nul | find /i "ai-workbench.exe" >nul
if not errorlevel 1 (
  echo   [!] A running AI-Workbench would block the build. Closing it.
  taskkill /im "ai-workbench.exe" /f >nul 2>nul
  ping -n 3 127.0.0.1 >nul
)
if /i "%MODE%"=="installer" (
  call npm run desktop:installer
  if errorlevel 1 (
    echo.
    echo   [X] Bundling failed. The optimised EXE was still produced at
    echo       src-tauri\target\release\ai-workbench.exe and is fully usable.
    echo       The installer step downloads an NSIS toolchain from GitHub and
    echo       gives up on a slow link -- see the README for the workaround.
    goto :fail
  )
  echo.
  echo   [ok] Installer written to src-tauri\target\release\bundle
  goto :done
)
call npm run desktop:build
if errorlevel 1 goto :runfail
echo.
echo   [ok] Optimised EXE at src-tauri\target\release\ai-workbench.exe
echo        It is self-contained -- copy it anywhere, no install needed.
echo        Want an installer instead?  start.bat installer
goto :done

:icon
call :makeicons
if errorlevel 1 goto :fail
goto :done

:makeicons
if not exist "app-icon.png" (
  echo   [X] app-icon.png not found in this folder.
  echo       Drop a square PNG of at least 1024x1024 named app-icon.png here,
  echo       then run:  start.bat icon
  exit /b 1
)
call npm run tauri icon app-icon.png
if errorlevel 1 exit /b 1
echo   [ok] Icons written to src-tauri\icons
exit /b 0

:clean
echo.
echo   This deletes node_modules, dist and src-tauri\target.
choice /c YN /n /m "   Continue? [Y/N] "
if errorlevel 2 goto :done
if exist "node_modules\"      rmdir /s /q "node_modules"
if exist "dist\"              rmdir /s /q "dist"
if exist "src-tauri\target\"  rmdir /s /q "src-tauri\target"
echo   [ok] Cleaned. Run start.bat again to reinstall.
goto :done

REM ============================================================

:npmfail
echo.
echo   [X] npm install failed. Check your network or proxy settings.
goto :fail

:runfail
echo.
echo   [X] The command exited with an error. Scroll up for the cause.
goto :fail

:fail
echo.
pause
exit /b 1

:done
echo.
REM Only wait for a keypress when launched by double-click, so running this
REM from an existing terminal does not leave a stray prompt behind.
REM Piping to find rather than slicing %cmdcmdline%: that variable can start
REM with a QUOTED interpreter path, and a substring test would then capture an
REM unbalanced quote and break the if-statement's own syntax.
echo %cmdcmdline% | find /i "/c " >nul
if not errorlevel 1 pause
exit /b 0
