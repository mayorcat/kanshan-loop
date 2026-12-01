# T2 automated acceptance: single instance and close-to-hide.
# Run: powershell -ExecutionPolicy Bypass -File scripts/t2_accept.ps1
# The script starts its own Vite and character processes and stops them at the end.
# Close any existing kanshan-companion instance before running.

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $repo "src-tauri\target\debug\kanshan-companion.exe"

if (Get-Process kanshan-companion -ErrorAction SilentlyContinue) {
    throw "close existing kanshan-companion instances first"
}

Push-Location $repo
try {
    cargo build --manifest-path src-tauri/Cargo.toml | Out-Null
} finally {
    Pop-Location
}
if (-not (Test-Path $exe)) {
    throw "missing $exe; run cargo build --manifest-path src-tauri/Cargo.toml"
}

$vite = $null
$first = $null
$second = $null
$ok = $false
try {
    $vite = Start-Process -FilePath "pnpm.cmd" -ArgumentList "dev" -WorkingDirectory $repo -PassThru -WindowStyle Hidden
    $http = "no"
    for ($i = 0; $i -lt 12; $i++) {
        Start-Sleep -Seconds 1
        try {
            $http = (Invoke-WebRequest -UseBasicParsing "http://localhost:1420/" -TimeoutSec 2).StatusCode
            if ($http -eq 200) { break }
        } catch { }
    }
    if ($http -ne 200) { throw "Vite did not become ready" }

    $first = Start-Process -FilePath $exe -WorkingDirectory $repo -PassThru
    Start-Sleep -Seconds 8
    $afterFirst = @(Get-Process kanshan-companion -ErrorAction SilentlyContinue).Count

    $second = Start-Process -FilePath $exe -WorkingDirectory $repo -PassThru
    Start-Sleep -Seconds 5
    $afterSecond = @(Get-Process kanshan-companion -ErrorAction SilentlyContinue).Count
    $secondAlive = [bool](Get-Process -Id $second.Id -ErrorAction SilentlyContinue)

    $firstProcess = Get-Process -Id $first.Id -ErrorAction SilentlyContinue
    $closeSent = if ($firstProcess) { $firstProcess.CloseMainWindow() } else { $false }
    Start-Sleep -Seconds 3
    $afterClose = @(Get-Process kanshan-companion -ErrorAction SilentlyContinue).Count
    $firstAlive = [bool](Get-Process -Id $first.Id -ErrorAction SilentlyContinue)

    [pscustomobject]@{
        vite_http = $http
        after_first = $afterFirst
        after_second = $afterSecond
        second_alive = $secondAlive
        close_sent = $closeSent
        after_close = $afterClose
        first_alive = $firstAlive
    } | Format-List

    $ok = ($afterFirst -eq 1) -and ($afterSecond -eq 1) -and (-not $secondAlive) -and
          $closeSent -and ($afterClose -eq 1) -and $firstAlive
} finally {
    if ($first) { Stop-Process -Id $first.Id -Force -ErrorAction SilentlyContinue }
    if ($second) { Stop-Process -Id $second.Id -Force -ErrorAction SilentlyContinue }
    Get-Process kanshan-companion -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    if ($vite) { Stop-Process -Id $vite.Id -Force -ErrorAction SilentlyContinue }
    $owners = Get-NetTCPConnection -LocalPort 1420 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($ownerPid in $owners) {
        Stop-Process -Id $ownerPid -Force -ErrorAction SilentlyContinue
    }
}

if ($ok) { exit 0 } else { exit 1 }
