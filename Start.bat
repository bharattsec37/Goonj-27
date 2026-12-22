@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Goonj Pass - Dev Server
color 1F
cls

echo.
echo  =========================================
echo   Goonj Pass  ^|  Around the World
echo  =========================================
echo.

:: -- Check Node.js --------------------------------------------
where node >nul 2>&1
if errorlevel 1 (
    echo  [ERROR] Node.js is not installed or not in PATH.
    echo  Download it from https://nodejs.org  (use LTS version)
    echo.
    pause
    exit /b 1
)

for /f "tokens=*" %%v in ('node --version') do set NODE_VER=%%v
echo  Node.js : %NODE_VER%

:: -- Check npm ------------------------------------------------
where npm >nul 2>&1
if errorlevel 1 (
    echo  [ERROR] npm not found. Reinstall Node.js.
    pause
    exit /b 1
)

for /f "tokens=*" %%v in ('npm --version') do set NPM_VER=%%v
echo  npm     : %NPM_VER%
echo.

:: -- Install dependencies if node_modules is missing ----------
if not exist "node_modules\" (
    echo  node_modules not found. Running npm install...
    echo  (This takes a few minutes on the first run.)
    echo.
    call npm install
    if errorlevel 1 (
        echo.
        echo  [ERROR] npm install failed. Check your internet connection.
        pause
        exit /b 1
    )
    echo.
    echo  Dependencies installed successfully.
    echo.
)

:: -- Check for .env file --------------------------------------
if not exist ".env" (
    echo  -------------------------------------------------------
    echo  NOTE: .env file not found - Local Mock DB Mode enabled!
    echo.
    echo  Localhost works right away with built-in test data:
    echo    Admin login : ID = SUPER01   Password = admin1234
    echo    Test rolls  : 123456, 234567, 345678
    echo.
    echo  To connect to live Supabase instead, copy .env.example
    echo  to .env and fill in SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
    echo  and JWT_SECRET (see docs\SETUP.md).
    echo  -------------------------------------------------------
    echo.
)

:: -- Menu -----------------------------------------------------
echo  What do you want to do?
echo.
echo   [1] Start dev server  (npm run dev  - hot reload on http://localhost:5173)
echo   [2] Build for prod    (npm run build)
echo   [3] Build + size check
echo   [4] Preview prod build (npm run preview - http://localhost:4173)
echo   [5] Run load test
echo   [6] Generate PWA icons from logo
echo   [7] Open project folder in Explorer
echo   [Q] Quit
echo.
set /p CHOICE="  Enter choice (1-7 or Q): "

if /i "%CHOICE%"=="1" goto DEV
if /i "%CHOICE%"=="2" goto BUILD
if /i "%CHOICE%"=="3" goto BUILDCHECK
if /i "%CHOICE%"=="4" goto PREVIEW
if /i "%CHOICE%"=="5" goto LOADTEST
if /i "%CHOICE%"=="6" goto ICONS
if /i "%CHOICE%"=="7" goto EXPLORER
if /i "%CHOICE%"=="Q" goto END

echo  Invalid choice. Please run Start.bat again.
pause
exit /b 0

:: -- Option 1: Dev server -------------------------------------
:DEV
echo.
echo  Starting dev server...
echo  Open http://localhost:5173 in your browser.
echo  Admin panel: http://localhost:5173/admin
echo  Press Ctrl+C to stop.
echo.
call npm run dev
pause
goto END

:: -- Option 2: Build ------------------------------------------
:BUILD
echo.
echo  Building for production...
echo.
call npm run build
if errorlevel 1 (
    echo.
    echo  [ERROR] Build failed. Check the output above.
    pause
    exit /b 1
)
echo.
echo  Build complete. Output is in the dist\ folder.
echo  Deploy to Vercel or run option 4 to preview locally.
pause
goto END

:: -- Option 3: Build + size check -----------------------------
:BUILDCHECK
echo.
echo  Building...
echo.
call npm run build
if errorlevel 1 (
    echo  [ERROR] Build failed.
    pause
    exit /b 1
)
echo.
echo  Checking bundle size...
echo.
node scripts\check-bundle-size.mjs
pause
goto END

:: -- Option 4: Preview prod build -----------------------------
:PREVIEW
echo.
if not exist "dist\index.html" (
    echo  dist\ folder not found. Building first...
    call npm run build
    if errorlevel 1 (
        echo  [ERROR] Build failed.
        pause
        exit /b 1
    )
)
echo  Starting preview server...
echo  Open http://localhost:4173 in your browser.
echo  Admin panel: http://localhost:4173/admin
echo  Press Ctrl+C to stop.
echo.
call npm run preview
pause
goto END

:: -- Option 5: Load test --------------------------------------
:LOADTEST
echo.
echo  === Load Test Options ===
echo  [1] Dry-run (simulated, no real server needed)
echo  [2] Test against local preview server (must be running on port 4173)
echo  [3] Test against live deploy
echo.
set /p LOADCHOICE="Choose option (1-3): "

if "%LOADCHOICE%"=="1" (
    echo.
    echo  Running DRY RUN mode (simulated 20-200ms latency)...
    echo.
    powershell -Command "$env:DRY_RUN='1'; node scripts\load-test.js"
) else if "%LOADCHOICE%"=="2" (
    echo.
    echo  Testing against http://localhost:4173
    echo  Make sure preview server is running first! (use option 4)
    echo.
    powershell -Command "$env:BASE_URL='http://localhost:4173'; node scripts\load-test.js"
) else if "%LOADCHOICE%"=="3" (
    echo.
    set /p DEPLOY_URL="Enter deploy URL (e.g., https://your-app.vercel.app): "
    set /p EVENT_ID_INPUT="Enter EVENT_ID (default 1): "
    if "%EVENT_ID_INPUT%"=="" set EVENT_ID_INPUT=1
    echo.
    echo  Testing against %DEPLOY_URL% with EVENT_ID=%EVENT_ID_INPUT%
    echo.
    powershell -Command "$env:BASE_URL='%DEPLOY_URL%'; $env:EVENT_ID='%EVENT_ID_INPUT%'; node scripts\load-test.js"
) else (
    echo  Invalid choice. Returning to menu...
)

pause
goto END

:: -- Option 6: Generate icons ---------------------------------
:ICONS
echo.
echo  Generating PWA icons from public\icons\Goonj Around-the-World Travel Logo.png ...
echo.
node scripts\gen-icons.mjs
pause
goto END

:: -- Option 7: Open Explorer ----------------------------------
:EXPLORER
start explorer "%~dp0"
goto END

:END
echo.
echo  Done. Press any key to close.
pause >nul
