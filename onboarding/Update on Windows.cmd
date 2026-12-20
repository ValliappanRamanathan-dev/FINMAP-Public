@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if exist wrangler.toml goto existing
if exist .owner-backup.json goto existing
where npm.cmd >nul 2>&1 || goto missing
node -e "process.exit(+process.versions.node.split('.')[0]<24?1:0)" || goto missing
echo Preparing the FINMAP updater. Sign in to Cloudflare if prompted.
call npm.cmd ci --ignore-scripts --no-fund --no-audit || goto failed
node setup.mjs --update || goto failed
goto done
:existing
echo Already configured. Use your original site or open Continue on iPhone.html. Do not reinstall.
goto done
:missing
echo Install Node.js 24 LTS with npm, then reopen this file.
goto done
:failed
echo Setup stopped. Keep this folder. See HELP.txt before trying again.
:done
pause
