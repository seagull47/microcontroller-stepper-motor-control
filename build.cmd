@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist build mkdir build
if not exist hex mkdir hex
if not defined KEIL_C51_BIN set "KEIL_C51_BIN=%ProgramFiles%\Keil_v5\C51\BIN"
set "CHECK="
if exist "%KEIL_C51_BIN%\A51.EXE" (
  pushd src
  for %%N in (V1_STAGE V2_AUTO) do (
    "%KEIL_C51_BIN%\A51.EXE" %%N.a51 DEBUG "OBJECT(../build/%%N.obj)" "PRINT(../build/%%N.lst)" > "../build/%%N.log"
    if errorlevel 1 goto a51failed
    type "..\build\%%N.log"
  )
  popd
  set "CHECK=--check"
) else (
  echo Keil not detected. Running standalone assembly only.
)
python tools\assemble.py %CHECK% || goto failed
node simulation\verify.cjs || goto failed
popd
exit /b 0
:a51failed
popd
echo A51 failure. Inspect build\*.lst for details.
:failed
popd
exit /b 1
