$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$uiDir = Join-Path $repoRoot "apps\desktop\ui"
$configPath = Join-Path $repoRoot "tauri.conf.json"
$bundleRuntime = Join-Path $repoRoot "target\bundle-runtime"
$exePath = Join-Path $repoRoot "target\release\waluna-desktop.exe"
$outputDir = Join-Path $repoRoot "target\release\bundle"

$tauriConfig = Get-Content $configPath -Raw | ConvertFrom-Json
$version = $tauriConfig.version
$portableName = "Waluna-$version-Windows-x64-Portable"
$stageDir = Join-Path $outputDir $portableName
$zipPath = Join-Path $outputDir "$portableName.zip"

$mpvPath = Join-Path $bundleRuntime "libmpv-2.dll"
$mpvLicensePath = Join-Path $bundleRuntime "LICENSE.LGPL"
if (-not (Test-Path $mpvPath) -or -not (Test-Path $mpvLicensePath)) {
    throw "Runtime libmpv ausente. Coloque libmpv-2.dll e LICENSE.LGPL em target/bundle-runtime/."
}

Push-Location $uiDir
try {
    npm run desktop:build -- --no-bundle --config ../../../tauri.release.conf.json --ci
    if ($LASTEXITCODE -ne 0) {
        throw "Build do Waluna falhou (código $LASTEXITCODE)."
    }
}
finally {
    Pop-Location
}

if (-not (Test-Path $exePath)) {
    throw "Executável não encontrado: $exePath"
}

New-Item -ItemType Directory -Force -Path $outputDir | Out-Null
if (Test-Path $stageDir) {
    Remove-Item -LiteralPath $stageDir -Recurse -Force
}
New-Item -ItemType Directory -Path $stageDir | Out-Null
Copy-Item $exePath (Join-Path $stageDir "Waluna.exe")
Copy-Item (Join-Path $repoRoot "core\config.toml") $stageDir
Copy-Item (Join-Path $repoRoot "THIRD_PARTY.md") $stageDir
New-Item -ItemType Directory -Force -Path (Join-Path $stageDir "mpv") | Out-Null
Copy-Item $mpvPath (Join-Path $stageDir "mpv\libmpv-2.dll")
Copy-Item $mpvLicensePath (Join-Path $stageDir "mpv\LICENSE.LGPL")

if (Test-Path $zipPath) {
    Remove-Item -LiteralPath $zipPath -Force
}
Compress-Archive -Path $stageDir -DestinationPath $zipPath -CompressionLevel Optimal
Write-Host "Portable pronto: $zipPath"

$pluginsSourcesDir = Join-Path $outputDir "Waluna-$version-Plugins-Sources"
$pluginsSourcesZip = Join-Path $outputDir "Waluna-$version-Plugins-Sources.zip"
if (Test-Path $pluginsSourcesDir) {
    Remove-Item -LiteralPath $pluginsSourcesDir -Recurse -Force
}
New-Item -ItemType Directory -Path $pluginsSourcesDir | Out-Null
Copy-Item (Join-Path $repoRoot "core\bundled\sources") (Join-Path $pluginsSourcesDir "sources") -Recurse
Copy-Item (Join-Path $repoRoot "core\bundled\plugins") (Join-Path $pluginsSourcesDir "plugins") -Recurse
if (Test-Path $pluginsSourcesZip) {
    Remove-Item -LiteralPath $pluginsSourcesZip -Force
}
Compress-Archive -Path (Join-Path $pluginsSourcesDir "*") -DestinationPath $pluginsSourcesZip -CompressionLevel Optimal
Write-Host "Plugins e Sources pronto: $pluginsSourcesZip"
