#Requires -Version 5.1
$ErrorActionPreference = "Continue"
$script:Failed = $false
$script:Warnings = [System.Collections.Generic.List[string]]::new()
$script:Fixed = [System.Collections.Generic.List[string]]::new()
$script:ReportLines = [System.Collections.Generic.List[string]]::new()
$script:StartTime = Get-Date

# --- UX ---

function Show-Logo {
    Clear-Host
    Write-Host ""
    $lainFile = Join-Path $PSScriptRoot "lain.txt"
    $lainLines = @()
    if (Test-Path $lainFile) { $lainLines = Get-Content $lainFile -Encoding UTF8 }
    $rightText = @{
        5  = " __        __    _                    "
        6  = " \ \      / /_ _| |_   _ _ __   __ _ "
        7  = "  \ \ /\ / / _' | | | | | '_ \ / _' |"
        8  = "   \ V  V / (_| | | |_| | | | | (_| |"
        9  = "    \_/\_/ \__,_|_|\__,_|_| |_|\__,_|"
        11 = "       present day, present time..."
    }
    $rightColor = @{ 5="Cyan";6="Cyan";7="Cyan";8="Cyan";9="Cyan";11="DarkGray";13="DarkGray" }
    for ($i = 0; $i -lt $lainLines.Count; $i++) {
        Write-Host -NoNewline $lainLines[$i] -ForegroundColor Magenta
        if ($rightText.ContainsKey($i)) { Write-Host $rightText[$i] -ForegroundColor $rightColor[$i] }
        else { Write-Host "" }
    }
    Write-Host ""
}

function Section([string]$t) { Write-Host ""; $line = "-" * [Math]::Max(1,50-$t.Length); Write-Host "   [$t] $line" -ForegroundColor Cyan; $script:ReportLines.Add(""); $script:ReportLines.Add("=== $t ===") }
function Ok([string]$m)    { Write-Host "    [OK]   " -ForegroundColor Green -NoNewline; Write-Host $m; $script:ReportLines.Add("  [OK] $m") }
function Info([string]$m)  { Write-Host "    [INFO] " -ForegroundColor DarkCyan -NoNewline; Write-Host $m -ForegroundColor Gray; $script:ReportLines.Add("  [INFO] $m") }
function Warn([string]$m)  { Write-Host "    [WARN] " -ForegroundColor Yellow -NoNewline; Write-Host $m -ForegroundColor Yellow; $script:Warnings.Add($m); $script:ReportLines.Add("  [WARN] $m") }
function Fixed([string]$m) { Write-Host "    [FIX]  " -ForegroundColor Magenta -NoNewline; Write-Host $m -ForegroundColor Magenta; $script:Fixed.Add($m); $script:ReportLines.Add("  [FIX] $m") }
function Fail([string]$m)  { Write-Host "    [FAIL] " -ForegroundColor Red -NoNewline; Write-Host $m -ForegroundColor Red; $script:Failed = $true; $script:ReportLines.Add("  [FAIL] $m") }
function Command-Exists([string]$cmd) { $null -ne (Get-Command $cmd -ErrorAction SilentlyContinue) }
function Open-Url([string]$url) { Start-Process $url }
function Test-IsAdmin { $id=[Security.Principal.WindowsIdentity]::GetCurrent(); ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }

function Ensure-Directory([string]$path) {
    if (!(Test-Path $path)) { New-Item -ItemType Directory -Path $path -Force | Out-Null }
    $test = Join-Path $path ".waluna-write-test"
    try { [IO.File]::WriteAllText($test,"ok"); Remove-Item $test -Force; return $true } catch { return $false }
}

function Format-Bytes([long]$b) {
    if ($b -ge 1TB) { "{0:N2} TB" -f ($b/1TB) }
    elseif ($b -ge 1GB) { "{0:N2} GB" -f ($b/1GB) }
    elseif ($b -ge 1MB) { "{0:N1} MB" -f ($b/1MB) }
    else { "{0:N0} KB" -f ($b/1KB) }
}

# --- PowerShell Detection ---

function Get-CurrentPowerShellInfo {
    $processPath = try { (Get-Process -Id $PID).Path } catch { "unknown" }
    $edition = $PSVersionTable.PSEdition; $ver = $PSVersionTable.PSVersion
    $kind = if ($edition -eq "Desktop" -and $ver.Major -eq 5) { "WindowsPowerShell51" } elseif ($edition -eq "Core" -and $ver.Major -ge 7) { "PowerShell7Plus" } else { "Unknown" }
    [PSCustomObject]@{ Kind=$kind; Edition=$edition; Version=$ver.ToString(); Major=$ver.Major; ProcessPath=$processPath }
}

function Find-WindowsPowerShell51 {
    $p = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
    if (Test-Path $p) { return @{Found=$true;Path=$p} }
    @{Found=$false;Path=$null}
}

function Find-PowerShell7 {
    $p = Join-Path $env:ProgramFiles "PowerShell\7\pwsh.exe"
    if (Test-Path $p) { return @{Found=$true;Path=$p} }
    $cmd = Get-Command pwsh.exe -ErrorAction SilentlyContinue
    if ($cmd) { return @{Found=$true;Path=$cmd.Source} }
    @{Found=$false;Path=$null}
}

function Test-AppxModuleSupport {
    try { Import-Module Appx -ErrorAction Stop -WarningAction SilentlyContinue 3>$null; Get-Command Add-AppxPackage -ErrorAction Stop | Out-Null; return $true } catch {}
    try { Import-Module Appx -UseWindowsPowerShell -ErrorAction Stop -WarningAction SilentlyContinue 3>$null; Get-Command Add-AppxPackage -ErrorAction Stop | Out-Null; return $true } catch {}
    $false
}

function Invoke-WithWindowsPowerShell51([string]$Command) {
    $winPs = Find-WindowsPowerShell51
    if (-not $winPs.Found) { return @{Success=$false;ExitCode=-1} }
    $proc = Start-Process -FilePath $winPs.Path -ArgumentList "-NoProfile","-ExecutionPolicy","Bypass","-Command",$Command -Wait -PassThru -WindowStyle Hidden
    @{Success=($proc.ExitCode -eq 0);ExitCode=$proc.ExitCode}
}

function Install-AppxPackageSmart([string]$PackagePath) {
    if (!(Test-Path $PackagePath)) { Warn "Pacote nao encontrado."; return $false }
    $resolved = (Resolve-Path $PackagePath).Path; $escaped = $resolved.Replace("'","''")
    if (Test-AppxModuleSupport) { try { Add-AppxPackage -Path $resolved -ErrorAction Stop -WarningAction SilentlyContinue 3>$null; Fixed "Pacote Appx instalado."; return $true } catch { Warn "Add-AppxPackage falhou: $($_.Exception.Message)" } }
    Info "Fallback via Windows PowerShell 5.1..."
    $r = Invoke-WithWindowsPowerShell51 -Command "Add-AppxPackage -Path '$escaped' -WarningAction SilentlyContinue"
    if ($r.Success) { Fixed "Pacote Appx instalado via PS 5.1."; return $true }
    Warn "Fallback falhou (exit $($r.ExitCode))."; $false
}


# --- HEVC Auto-Install via rg-adguard ---

function Install-HEVCFromStore {
    Info "Enviando requisicao para rg-adguard..."
    try {
        $headers = @{
            "User-Agent" = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            "Referer"    = "https://store.rg-adguard.net/"
            "Origin"     = "https://store.rg-adguard.net"
        }
        $formData = "type=url&url=https%3A%2F%2Fapps.microsoft.com%2Fdetail%2F9NMZLZ57R3T7%3Fhl%3Dpt-br&gl=BR&ocid=pdpshare&ring=WIF&lang=pt-BR"
        $response = Invoke-WebRequest -Uri "https://store.rg-adguard.net/api/GetFiles" -Method POST -Body $formData -Headers $headers -ContentType "application/x-www-form-urlencoded" -UseBasicParsing -TimeoutSec 30
        Info "Resposta recebida. Extraindo links..."
        $html = $response.Content

        $allLinks = [regex]::Matches($html, 'href="(http[^"]+)"')
        $hevcLinks = @()
        foreach ($link in $allLinks) { $url = $link.Groups[1].Value; if ($url -match "appxbundle|msixbundle|\.appx") { $hevcLinks += $url } }
        if ($hevcLinks.Count -eq 0) { foreach ($link in $allLinks) { $url = $link.Groups[1].Value; if ($url -match "delivery\.mp\.microsoft\.com") { $hevcLinks += $url } } }
        if ($hevcLinks.Count -eq 0) { Warn "Nenhum link encontrado."; return $false }

        $downloadUrl = $hevcLinks[$hevcLinks.Count - 1]
        $savePath = Join-Path $env:TEMP "Waluna_HEVC_Extensions.appxbundle"
        Info "Baixando pacote HEVC..."

        $wc = New-Object System.Net.WebClient
        $wc.Headers.Add("User-Agent","Mozilla/5.0")
        $script:lastPct = 0
        $eventSub = Register-ObjectEvent $wc DownloadProgressChanged -Action {
            $pct = $Event.SourceEventArgs.ProgressPercentage
            if ($pct -ge ($script:lastPct + 10)) { Write-Host -NoNewline "`r    [DOWN] ${pct}% " -ForegroundColor DarkCyan; $script:lastPct = $pct }
        }
        $wc.DownloadFile($downloadUrl, $savePath)
        Unregister-Event -SubscriptionId $eventSub.Id -ErrorAction SilentlyContinue
        Write-Host "`r    [DOWN] 100% completo.                              " -ForegroundColor Green

        if (!(Test-Path $savePath) -or (Get-Item $savePath).Length -lt 100000) {
            Warn "Download falhou."; if (Test-Path $savePath) { Remove-Item $savePath -Force }; return $false
        }
        $sz = [math]::Round((Get-Item $savePath).Length / 1MB, 1)
        Info "Download completo: ${sz} MB. Instalando pacote..."

        $installed = Install-AppxPackageSmart -PackagePath $savePath
        if (Test-Path $savePath) { Remove-Item $savePath -Force; Info "Arquivo temporario removido." }
        return $installed
    } catch {
        Warn "Erro: $($_.Exception.Message)"; return $false
    }
}

# --- Checks ---

function Check-PowerShell {
    Section "PowerShell"
    $ps = Get-CurrentPowerShellInfo
    Info "$($ps.Edition) $($ps.Version) [$($ps.Kind)]"
    if ($ps.Kind -eq "WindowsPowerShell51") { Ok "Appx disponivel diretamente." }
    else {
        $winPs = Find-WindowsPowerShell51
        if ($winPs.Found) { Ok "WinPS 5.1 disponivel para Appx." } else { Warn "Windows PowerShell 5.1 nao encontrado." }
        if (Test-AppxModuleSupport) { Ok "Appx funciona no PS atual." }
        elseif ($winPs.Found) { Ok "Fallback Appx via 5.1 OK." }
        else { Warn "Appx indisponivel - HEVC tera que ser instalado pela Store." }
    }
    $ps7 = Find-PowerShell7
    if ($ps7.Found) { Info "PowerShell 7 disponivel." }
}

function Check-Admin {
    Section "Privilegios"
    if (Test-IsAdmin) { Ok "Administrador." } else { Warn "Sem Administrador. Algumas correcoes podem virar apenas aviso." }
}

function Check-Windows {
    Section "Sistema"
    $os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
    $build = [Environment]::OSVersion.Version.Build
    if ($os) { Info "$($os.Caption) ($([Environment]::OSVersion.Version) build $build)" }
    if ($build -lt 17763) { Warn "Windows 10 1809+ necessario para WebView2 (build atual: $build)." } else { Ok "Versao compativel com WebView2." }

    $arch = [Environment]::Is64BitOperatingSystem
    if (!$arch) { Warn "Sistema 32-bit detectado. Waluna requer 64-bit." } else { Ok "Arquitetura: 64-bit." }

    # Theme
    $theme = Get-ItemProperty -Path "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Themes\Personalize" -ErrorAction SilentlyContinue
    if ($theme) { Info "Tema do Windows: $(if($theme.AppsUseLightTheme -eq 0){'Dark'}else{'Light'})" }

    # Power plan
    $plan = powercfg /getactivescheme 2>$null
    if ($plan -match "Economia|Power saver") { Warn "Plano de energia em economia. Pode afetar performance." }

    # Locale
    $locale = (Get-Culture).Name
    Info "Locale: $locale"
}

function Check-RAM {
    Section "Memoria"
    $mem = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
    $os  = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
    if ($mem -and $os) {
        $totalGB = [math]::Round($mem.TotalPhysicalMemory / 1GB, 1)
        $freeGB  = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
        if ($totalGB -lt 4) { Warn "RAM total: ${totalGB}GB - minimo recomendado e 4GB." }
        else { Ok "RAM total: ${totalGB}GB | livre: ${freeGB}GB" }
    }
}

function Check-Display {
    Section "Display"
    $monitors = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue
    if ($monitors) {
        foreach ($m in $monitors) {
            $w = $m.CurrentHorizontalResolution; $h = $m.CurrentVerticalResolution
            if ($w -and $h) {
                if ($w -lt 1280 -or $h -lt 720) { Warn "Resolucao ${w}x${h} - minimo 1280x720." }
                else { Ok "Resolucao: ${w}x${h}" }
            }
        }
    }
    $dpi = Get-ItemProperty -Path "HKCU:\Control Panel\Desktop\WindowMetrics" -Name "AppliedDPI" -ErrorAction SilentlyContinue
    if ($dpi -and $dpi.AppliedDPI -gt 144) { Warn "DPI alto ($($dpi.AppliedDPI)). Pode afetar layout." }
    elseif ($dpi) { Info "DPI: $($dpi.AppliedDPI)" }
}


function Check-Network {
    Section "Rede"
    # Internet basic
    $online = $false
    try { $null = [System.Net.Dns]::GetHostAddresses("cloudflare.com"); $online = $true } catch {}
    if ($online) { Ok "Conectividade de internet OK." } else { Warn "Sem conectividade. Verifique sua conexao."; return }

    # APIs the app uses
    $hosts = @("graphql.anilist.co","api.themoviedb.org","image.tmdb.org")
    foreach ($h in $hosts) {
        try { $null = [System.Net.Dns]::GetHostAddresses($h); Ok "DNS: $h" }
        catch { Warn "DNS falhou: $h" }
    }

    # TLS test
    try {
        $null = Invoke-WebRequest -Uri "https://graphql.anilist.co" -Method HEAD -UseBasicParsing -TimeoutSec 5
        Ok "TLS/HTTPS funcional."
    } catch { Warn "TLS pode estar bloqueado (antivirus/firewall corporativo?)." }

    # Proxy
    $proxy = Get-ItemProperty "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Internet Settings" -Name ProxyEnable -ErrorAction SilentlyContinue
    if ($proxy -and $proxy.ProxyEnable -eq 1) { Info "Proxy do sistema ativo. Pode afetar conexoes do app." }
}

function Check-WebView2 {
    Section "WebView2 Runtime"
    $keys = @(
        "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    )
    foreach ($k in $keys) { $reg = Get-ItemProperty -Path $k -ErrorAction SilentlyContinue; if ($reg -and $reg.pv) { Ok "WebView2 v$($reg.pv)"; return } }
    Warn "WebView2 Runtime nao encontrado. Tauri precisa dele."
    Info "Baixando instalador oficial..."
    $installer = Join-Path $env:TEMP "MicrosoftEdgeWebview2Setup.exe"
    try {
        Invoke-WebRequest -Uri "https://go.microsoft.com/fwlink/p/?LinkId=2124703" -OutFile $installer -UseBasicParsing
        Start-Process $installer -Wait
        foreach ($k in $keys) { $reg = Get-ItemProperty -Path $k -ErrorAction SilentlyContinue; if ($reg -and $reg.pv) { Fixed "WebView2 v$($reg.pv) instalado."; return } }
        Warn "WebView2 pode nao ter sido instalado."
    } catch { Warn "Falha ao baixar. Abrindo pagina..."; Open-Url "https://developer.microsoft.com/microsoft-edge/webview2/" }
}

function Check-HEVC {
    Section "HEVC / H.265"
    $pkg = Get-AppxPackage *HEVC* -ErrorAction SilentlyContinue -WarningAction SilentlyContinue 3>$null
    if ($pkg) { Ok "HEVC: $($pkg.Name) v$($pkg.Version)"; return }

    Info "HEVC Video Extensions nao encontrado. Tentando instalar..."

    if (Install-HEVCFromStore) {
        $pkg = Get-AppxPackage *HEVC* -ErrorAction SilentlyContinue -WarningAction SilentlyContinue 3>$null
        if ($pkg) { Ok "HEVC: $($pkg.Name) v$($pkg.Version)" }
        return
    }

    Warn "HEVC nao instalado. Videos H.265 podem ter problemas no WebView2."
    Info "Abrindo Microsoft Store como fallback..."
    Open-Url "ms-windows-store://pdp/?ProductId=9nmzlz57r3t7"
}

function Check-GPU {
    Section "GPU / Driver"
    $gpus = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue
    if (!$gpus) { Warn "GPU nao detectada."; return }
    foreach ($gpu in $gpus) {
        $name = $gpu.Name; $dv = $gpu.DriverVersion; $dd = $gpu.DriverDate
        if ($name -match "Basic Display") { Warn "$name - instale driver real para aceleracao." }
        elseif ($dd -and ((Get-Date) - $dd).TotalDays -gt 540) { Warn "$name - driver antigo (>18 meses). Atualize." }
        else { Ok "$name | $dv" }
    }
}

function Check-DiskSpace {
    Section "Espaco em Disco"
    $drives = Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" -ErrorAction SilentlyContinue
    if (!$drives) { Warn "Nao foi possivel listar discos."; return }
    foreach ($d in $drives) {
        $free = $d.FreeSpace; $total = $d.Size
        if (!$free -or !$total) { continue }
        $freePct = [math]::Round(($free / $total) * 100, 0)
        $label = "$($d.DeviceID) $(Format-Bytes $free) livre de $(Format-Bytes $total) (${freePct}%)"
        if ($free -lt 5GB) { Fail $label }
        elseif ($free -lt 20GB) { Warn $label }
        else { Ok $label }
    }
}

function Check-Runtimes {
    Section "Runtimes"
    # Visual C++ Redistributable (x64) — needed by native Windows libraries
    $vcRedist = $false
    $vcKeys = @(
        "HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64",
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\VisualStudio\14.0\VC\Runtimes\x64"
    )
    foreach ($k in $vcKeys) {
        $reg = Get-ItemProperty -Path $k -ErrorAction SilentlyContinue
        if ($reg -and $reg.Installed -eq 1) { Ok "VC++ Redistributable x64 v$($reg.Version)"; $vcRedist = $true; break }
    }
    if (!$vcRedist) {
        Warn "VC++ Redistributable x64 nao encontrado. Bibliotecas nativas podem nao iniciar."
        Info "Download: https://aka.ms/vs/17/release/vc_redist.x64.exe"
        Open-Url "https://aka.ms/vs/17/release/vc_redist.x64.exe"
    }

    # .NET Framework (some Windows components)
    $netVer = Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full" -Name Release -ErrorAction SilentlyContinue
    if ($netVer) {
        $rel = $netVer.Release
        $netLabel = if ($rel -ge 533320) { "4.8.1+" } elseif ($rel -ge 528040) { "4.8" } elseif ($rel -ge 461808) { "4.7.2" } else { "<4.7.2" }
        Ok ".NET Framework $netLabel"
    }
}

function Check-Cache {
    Section "Cache e Diretorios"
    $base = Join-Path $env:LOCALAPPDATA "Waluna"
    $dirs = @("$base","$base\cache","$base\downloads","$base\logs","$base\cache\.session","$base\cache\hls","$base\cache\direct","$base\cache\metadata")
    foreach ($d in $dirs) {
        $leaf = Split-Path $d -Leaf
        if (Ensure-Directory $d) { Ok $leaf } else { Fail "Sem escrita: $d" }
    }

    # Clean old HLS cache (>7 days)
    $hlsDir = "$base\cache\hls"
    if (Test-Path $hlsDir) {
        $old = Get-ChildItem $hlsDir -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-7) }
        if ($old.Count -gt 0) { $old | Remove-Item -Force -ErrorAction SilentlyContinue; Fixed "Limpou $($old.Count) arquivo(s) HLS antigo(s)." }
    }

    # Cache size info
    if (Test-Path "$base\cache") {
        $cacheSize = (Get-ChildItem "$base\cache" -Recurse -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
        if ($cacheSize) { Info "Tamanho do cache: $(Format-Bytes $cacheSize)" }
    }

    # Keep last 5 reports
    $logsDir = "$base\logs"
    if (Test-Path $logsDir) {
        $oldLogs = Get-ChildItem $logsDir -Filter "waluna-start-report*.txt" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -Skip 5
        if ($oldLogs.Count -gt 0) { $oldLogs | Remove-Item -Force -ErrorAction SilentlyContinue; Fixed "Removeu $($oldLogs.Count) relatorio(s) antigo(s)." }
    }

    # Disk speed test
    $testFile = Join-Path $base ".speed-test"
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        [IO.File]::WriteAllBytes($testFile, (New-Object byte[] 1048576))
        $sw.Stop(); Remove-Item $testFile -Force
        $mbps = [math]::Round(1 / [math]::Max(0.001, ($sw.ElapsedMilliseconds / 1000)), 1)
        if ($mbps -lt 10) { Warn "Disco lento (~${mbps} MB/s). SSD recomendado." } else { Info "Velocidade de escrita: ~${mbps} MB/s" }
    } catch { $sw.Stop() }
}


function Check-AppState {
    Section "Estado do App"

    # Detect installed Waluna
    $installPaths = @(
        (Join-Path $env:LOCALAPPDATA "Waluna\Waluna.exe"),
        (Join-Path ${env:ProgramFiles} "Waluna\Waluna.exe"),
        (Join-Path ${env:ProgramFiles(x86)} "Waluna\Waluna.exe")
    )
    $installed = $installPaths | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($installed) { Ok "Waluna instalado: $installed" } else { Info "Waluna nao detectado nos caminhos padrao." }

    # Already running?
    $running = Get-Process -Name "Waluna*" -ErrorAction SilentlyContinue
    if ($running) { Info "Waluna em execucao (PID $($running[0].Id))." }

    # Existing config
    $prefsPath = Join-Path $env:APPDATA "app.waluna.desktop\desktop-preferences.json"
    if (Test-Path $prefsPath) {
        try { $prefs = Get-Content $prefsPath -Raw | ConvertFrom-Json; Ok "Config existente: storage = $($prefs.storageDir)" }
        catch { Warn "Config corrompida em $prefsPath" }
    } else { Info "Sem config anterior (primeiro uso)." }

    # DB backup + WAL check
    $dbPath = Join-Path $env:LOCALAPPDATA "Waluna\data\waluna.db"
    if (Test-Path $dbPath) {
        $dbSize = (Get-Item $dbPath).Length
        if ($dbSize -gt 0) {
            Copy-Item $dbPath "$dbPath.bak" -Force -ErrorAction SilentlyContinue
            Info "Backup do DB criado ($(Format-Bytes $dbSize))."
        }
        $walPath = "$dbPath-wal"
        if ((Test-Path $walPath) -and (Get-Item $walPath).Length -gt 10MB) {
            Warn "WAL grande ($(Format-Bytes (Get-Item $walPath).Length)). Reinicie o app para checkpoint."
        }
    }
}

function Check-Optimization {
    Section "Otimizacao"
    $walunaPath = Join-Path $env:LOCALAPPDATA "Waluna"

    # Defender exclusion (admin only)
    if (Test-IsAdmin) {
        try {
            $exclusions = (Get-MpPreference -ErrorAction Stop).ExclusionPath
            if ($exclusions -and ($exclusions -contains $walunaPath)) { Ok "Windows Defender: pasta Waluna excluida." }
            else { Info "Dica: excluir '$walunaPath' do Defender melhora I/O do torrent/cache." }
        } catch { Info "Nao foi possivel verificar exclusoes do Defender." }
    } else {
        Info "Execute como Admin para verificar/aplicar exclusoes do Defender."
    }

    # Game Mode (informational)
    $gameMode = Get-ItemProperty "HKCU:\SOFTWARE\Microsoft\GameBar" -Name "AllowAutoGameMode" -ErrorAction SilentlyContinue
    if ($gameMode -and $gameMode.AllowAutoGameMode -eq 1) { Info "Game Mode ativo (geralmente nao interfere)." }

    # Firewall rules
    $rules = (netsh advfirewall firewall show rule name=all 2>$null) | Select-String "Waluna"
    if ($rules) { Info "$(($rules | Measure-Object).Count) regra(s) de firewall Waluna existente(s)." }
    else { Info "Sem regras de firewall (serao criadas dinamicamente pelo app quando necessario)." }

    # System Search indexing tip
    Info "Dica: excluir '$walunaPath' da indexacao do Windows Search melhora I/O."
}

# --- Report ---

function Write-Report {
    $logDir = Join-Path $env:LOCALAPPDATA "Waluna\logs"
    Ensure-Directory $logDir | Out-Null
    $reportPath = Join-Path $logDir "waluna-start-report.txt"
    $jsonPath = Join-Path $logDir "waluna-start-report.json"

    $elapsed = ((Get-Date) - $script:StartTime).TotalSeconds
    $now = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'

    $lines = @(
        "Waluna Start Report - $now"
        "Tempo: $([math]::Round($elapsed,1))s"
        "Windows: $([Environment]::OSVersion.VersionString)"
        "PowerShell: $($PSVersionTable.PSVersion) ($($PSVersionTable.PSEdition))"
        "Admin: $(Test-IsAdmin)"
        ""
    )
    $lines += $script:ReportLines
    $lines += ""
    if ($script:Fixed.Count -gt 0)    { $lines += "--- Correcoes ---"; $script:Fixed    | ForEach-Object { $lines += "  - $_" }; $lines += "" }
    if ($script:Warnings.Count -gt 0) { $lines += "--- Avisos ---";    $script:Warnings | ForEach-Object { $lines += "  - $_" }; $lines += "" }
    $lines += "Status: $(if ($script:Failed) { 'FALHOU' } else { 'OK' })"
    $lines | Out-File -FilePath $reportPath -Encoding UTF8 -Force

    # JSON
    $jsonReport = @{
        timestamp        = $now
        elapsed_seconds  = [math]::Round($elapsed,1)
        os               = [Environment]::OSVersion.VersionString
        powershell       = "$($PSVersionTable.PSVersion) ($($PSVersionTable.PSEdition))"
        admin            = (Test-IsAdmin)
        status           = if ($script:Failed) { "FAILED" } else { "OK" }
        fixes            = $script:Fixed.ToArray()
        warnings         = $script:Warnings.ToArray()
        failed           = $script:Failed
    }
    $jsonReport | ConvertTo-Json -Depth 3 | Out-File -FilePath $jsonPath -Encoding UTF8 -Force

    # Summary
    Write-Host ""
    Write-Host "   ---------------------------------------------------------" -ForegroundColor DarkGray
    if ($script:Fixed.Count -gt 0) {
        Write-Host "    Correcoes:" -ForegroundColor Magenta
        $script:Fixed | ForEach-Object { Write-Host "      - $_" -ForegroundColor Magenta }
    }
    if ($script:Warnings.Count -gt 0) {
        Write-Host "    Avisos:" -ForegroundColor Yellow
        $script:Warnings | ForEach-Object { Write-Host "      - $_" -ForegroundColor Yellow }
    }
    if ($script:Failed) { Write-Host "`n    RESULTADO: Houve erros criticos." -ForegroundColor Red }
    else { Write-Host "`n    RESULTADO: Tudo certo!" -ForegroundColor Green }
    Write-Host ""
    Write-Host "    Tempo: $([math]::Round($elapsed,1))s" -ForegroundColor DarkGray
    Write-Host "    Relatorio: $reportPath" -ForegroundColor DarkGray
    Write-Host "    JSON:      $jsonPath" -ForegroundColor DarkGray
    Write-Host "   ---------------------------------------------------------" -ForegroundColor DarkGray
    Write-Host ""
}

# --- Main ---

Show-Logo
Check-PowerShell
Check-Admin
Check-Windows
Check-RAM
Check-Display
Check-DiskSpace
Check-Network
Check-Runtimes
Check-WebView2
Check-HEVC
Check-GPU
Check-Cache
Check-AppState
Check-Optimization
Write-Report

if ($script:Failed) { exit 1 } else { exit 0 }
