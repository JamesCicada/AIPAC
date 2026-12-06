@echo off
setlocal
rem AIPAC installer: installs dependencies, builds, then adds AIPAC to your agents' MCP config.
rem Usage: install.bat [aipac install options, e.g. --agents cursor,codex]
set "ROOT=%~dp0.."
echo %cmdcmdline% | find /i "%~f0" >nul && set "PAUSE_AT_END=1"

where node >nul 2>nul || (echo Node.js 20 or newer is required: https://nodejs.org & goto :fail)
pushd "%ROOT%" || goto :fail

echo Installing dependencies...
call npm install --no-fund --no-audit || goto :failpop
echo Building...
call npm run -s build || goto :failpop
popd

node "%ROOT%\dist\cli.js" install %*
set "CODE=%ERRORLEVEL%"
goto :end

:failpop
popd
:fail
set "CODE=1"
:end
if defined PAUSE_AT_END pause
exit /b %CODE%
