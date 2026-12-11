@echo off
setlocal
title BPMC POS

pushd "%~dp0" || exit /b 1
if not exist "compose.prod.yaml" (
    echo Place start-pos.bat next to compose.prod.yaml.
    goto failed
)
if not exist ".env" (
    echo The deployment .env file is missing.
    goto failed
)

where docker.exe >nul 2>&1
if errorlevel 1 (
    echo Install Docker Desktop before starting BPMC POS.
    goto failed
)

docker info >nul 2>&1
if errorlevel 1 (
    echo Starting Docker Desktop. This may take a minute.
    docker desktop start --timeout 120
    if errorlevel 1 (
        echo Start Docker Desktop from the Windows Start menu, then try again.
        goto failed
    )
)

echo Starting BPMC POS...
docker compose --env-file .env -f compose.prod.yaml up -d --no-build --pull never --wait --wait-timeout 120
if errorlevel 1 goto failed

echo BPMC POS is ready. Open your usual Tailscale POS address.
popd
pause
exit /b 0

:failed
echo BPMC POS could not start. Show this window to the administrator.
popd
pause
exit /b 1
