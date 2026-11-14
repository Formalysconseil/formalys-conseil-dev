@echo off
REM Met en ligne le portail FORMALYS sur Netlify (Windows) - double-cliquer sur ce fichier.
REM Premiere fois : une page Netlify s'ouvre pour vous connecter, puis choisissez
REM "Link this directory to an existing project" (ou "Create & configure a new project").
cd /d "%~dp0"
where npx >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe : telechargez la version LTS sur https://nodejs.org puis relancez ce fichier.
  pause
  exit /b 1
)
call npx --yes netlify-cli deploy --prod --dir .
echo.
pause
