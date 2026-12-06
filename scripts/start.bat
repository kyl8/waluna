@echo off
setlocal EnableExtensions EnableDelayedExpansion

set "SCRIPT_DIR=%~dp0"
set "TITLE_BASE=Waluna Start"

call :StartTitleAnimation

where powershell.exe >nul 2>&1
if errorlevel 1 (
    call :StopTitleAnimation
    title Waluna Start - Erro
    echo [ERRO] Windows PowerShell nao encontrado.
    pause
    exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%start.ps1"

set "EXIT_CODE=%ERRORLEVEL%"

call :StopTitleAnimation

echo.
if %EXIT_CODE% NEQ 0 (
    title Waluna Start - Problemas encontrados
    echo Waluna Start terminou com problemas.
    pause
    exit /b %EXIT_CODE%
)

pause
exit /b 0


:StartTitleAnimation
set "TITLE_ANIM_FLAG=%TEMP%\waluna-title-%RANDOM%-%RANDOM%.flag"
echo running>"%TITLE_ANIM_FLAG%"

start "" /b cmd /v:on /c ^
"set frames[0]=Waluna Start ^| initializing wired...& ^
 set frames[1]=Waluna Start / checking system...& ^
 set frames[2]=Waluna Start - loading diagnostics...& ^
 set frames[3]=Waluna Start \ present day, present time...& ^
 set i=0& ^
 :loop& ^
 if not exist "%TITLE_ANIM_FLAG%" exit /b& ^
 for %%A in (!i!) do title !frames[%%A]!& ^
 set /a i=(i+1)%%4& ^
 ping -n 2 127.0.0.1 >nul& ^
 goto loop"
exit /b 0


:StopTitleAnimation
if defined TITLE_ANIM_FLAG (
    del "%TITLE_ANIM_FLAG%" >nul 2>&1
)
exit /b 0