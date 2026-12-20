@echo off
setlocal EnableExtensions DisableDelayedExpansion

if not defined TELA_EXE if exist "%~dp0..\tela\build\tela.exe" set "TELA_EXE=%~dp0..\tela\build\tela.exe"
if not defined TELA_EXE for %%I in (tela.exe) do set "TELA_EXE=%%~$PATH:I"
if not exist "%TELA_EXE%" (
    echo [ERROR] Set TELA_EXE to the full path of tela.exe.
    goto :failed
)

rem Keep both model roots: --models would disable the VAE fallback.
if not defined TELA_MODELS set "TELA_MODELS=%USERPROFILE%\MiniMax-H3\models"
if not defined COMFYUI_MODELS set "COMFYUI_MODELS=%USERPROFILE%\.tela\models"
if not defined TELA_CHECKPOINT set "TELA_CHECKPOINT=minimax_h3_fl2va_pruned_int8_convrot.safetensors"

echo Starting tela at http://127.0.0.1:8765 - press Ctrl+C to stop.
"%TELA_EXE%" serve --listen 127.0.0.1:8765 --checkpoint "%TELA_CHECKPOINT%" --offline=on
if not errorlevel 1 exit /b 0

:failed
pause
exit /b 1
