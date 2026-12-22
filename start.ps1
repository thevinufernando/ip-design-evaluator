# VeriLab launcher.
#   .\start.ps1          dev mode: FastAPI on :8000 (reload) + Vite on :5173 (open http://localhost:5173)
#   .\start.ps1 -Prod    build the frontend once, serve everything from FastAPI on http://localhost:8000
#   -Mock                 mock-board mode (VERILAB_MOCK_BOARD=1): board and Nios V runs are emulated, no DE0-Nano needed
param([switch]$Prod, [switch]$Mock)
$ErrorActionPreference = "Stop"
if ($Mock) { $env:VERILAB_MOCK_BOARD = "1"; Write-Host "VeriLab: mock-board mode (board and Nios V runs are emulated)" }
$root = $PSScriptRoot
$py = Join-Path $root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) { throw "backend venv missing: run  python -m venv backend\.venv; backend\.venv\Scripts\pip install -r backend\requirements.txt" }
if ($Prod) {
    Push-Location (Join-Path $root "frontend"); npm run build; Pop-Location
    Push-Location (Join-Path $root "backend")
    & $py -m uvicorn verilab.main:app --host 127.0.0.1 --port 8000
    Pop-Location
} else {
    $api = Start-Process -PassThru -NoNewWindow -WorkingDirectory (Join-Path $root "backend") $py `
        -ArgumentList "-m", "uvicorn", "verilab.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload"
    try {
        Push-Location (Join-Path $root "frontend"); npm run dev
    } finally {
        Pop-Location
        if (-not $api.HasExited) { Stop-Process -Id $api.Id }
    }
}
