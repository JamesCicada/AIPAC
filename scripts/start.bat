@echo off
setlocal
rem Starts the AIPAC server and dashboard for a project folder.
rem Usage: start.bat [project folder]   (asks for one when run without it)
set "ROOT=%~dp0.."
set "PROJECT=%~1"
echo %cmdcmdline% | find /i "%~f0" >nul && set "PAUSE_AT_END=1"

where node >nul 2>nul || (echo Node.js 20 or newer is required: https://nodejs.org & goto :fail)
if not exist "%ROOT%\dist\cli.js" (echo AIPAC isn't built yet. Run install.bat first. & goto :fail)

if "%PROJECT%"=="" if defined PAUSE_AT_END set /p "PROJECT=Project folder to work on: "
if "%PROJECT%"=="" set "PROJECT=%CD%"
if not exist "%PROJECT%\" (echo Folder not found: %PROJECT% & goto :fail)
pushd "%PROJECT%" || goto :fail

if not exist "aipac.config.json" (
  set "ANS="
  set /p "ANS=%CD% isn't set up for AIPAC yet. Set it up now? [Y/n] "
  call :yes || (echo Not set up. & popd & goto :fail)
  node "%ROOT%\dist\cli.js" init || (popd & goto :fail)
)

node "%ROOT%\dist\cli.js" start
set "CODE=%ERRORLEVEL%"
popd
goto :end

:yes
if /i "%ANS%"=="" exit /b 0
if /i "%ANS%"=="y" exit /b 0
if /i "%ANS%"=="yes" exit /b 0
exit /b 1

:fail
set "CODE=1"
:end
if defined PAUSE_AT_END pause
exit /b %CODE%
