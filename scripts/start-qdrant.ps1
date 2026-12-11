[CmdletBinding()]
param(
    [switch]$DownloadOnly
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$qdrantDir = Join-Path $repoRoot 'tools\qdrant'
$qdrantExe = Join-Path $qdrantDir 'qdrant.exe'
$storageDir = Join-Path $qdrantDir 'storage'
$snapshotsDir = Join-Path $qdrantDir 'snapshots'
$configPath = Join-Path $qdrantDir 'config.yaml'

New-Item -ItemType Directory -Force -Path $qdrantDir, $storageDir, $snapshotsDir | Out-Null

if (-not (Test-Path $qdrantExe)) {
    Write-Host "Downloading latest Qdrant Windows binary into $qdrantDir..."
    $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/qdrant/qdrant/releases/latest' -Headers @{
        'User-Agent' = 'GCAIMP-Qdrant-Setup'
    }
    $asset = $release.assets | Where-Object { $_.name -eq 'qdrant-x86_64-pc-windows-msvc.zip' } | Select-Object -First 1
    if (-not $asset) {
        throw "Could not find qdrant-x86_64-pc-windows-msvc.zip in latest Qdrant release ($($release.tag_name))."
    }

    $zipPath = Join-Path $qdrantDir 'qdrant-windows.zip'
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zipPath
    Expand-Archive -Path $zipPath -DestinationPath $qdrantDir -Force
    Remove-Item -Path $zipPath -Force

    if (-not (Test-Path $qdrantExe)) {
        $nested = Get-ChildItem -Path $qdrantDir -Filter 'qdrant.exe' -Recurse | Select-Object -First 1
        if ($nested) {
            Move-Item -Path $nested.FullName -Destination $qdrantExe -Force
        }
    }

    if (-not (Test-Path $qdrantExe)) {
        throw "qdrant.exe was not found after extracting $($asset.name)."
    }
    Write-Host "Downloaded Qdrant $($release.tag_name) to $qdrantExe."
}

@"
storage:
  storage_path: "./storage"
  snapshots_path: "./snapshots"

service:
  http_port: 6333
  grpc_port: 6334
"@ | Set-Content -Path $configPath -Encoding UTF8

if ($DownloadOnly) {
    Write-Host "Qdrant binary ready at $qdrantExe"
    exit 0
}

Write-Host "Starting Qdrant (HTTP: http://localhost:6333, gRPC: localhost:6334)..."
Push-Location $qdrantDir
try {
    & $qdrantExe --config-path $configPath
}
finally {
    Pop-Location
}
