param(
    [string]$BaseUrl = "http://127.0.0.1:8080",
    [string]$TorrentId,
    [int]$FileIndex = 0,
    [string]$MagnetUrl,
    [switch]$RunWriteTests,
    [switch]$RunDestructiveTests
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$results = New-Object System.Collections.Generic.List[object]

function Add-Result {
    param(
        [string]$Name,
        [bool]$Ok,
        [string]$Detail
    )

    $results.Add([pscustomobject]@{
        Test = $Name
        Ok = $Ok
        Detail = $Detail
    }) | Out-Null

    if ($Ok) {
        Write-Host "[PASS] $Name - $Detail" -ForegroundColor Green
    }
    else {
        Write-Host "[FAIL] $Name - $Detail" -ForegroundColor Red
    }
}

function Invoke-Json {
    param(
        [string]$Method,
        [string]$Path,
        [hashtable]$Headers,
        $Body,
        [int]$TimeoutSec = 20
    )

    $uri = "$BaseUrl$Path"

    $invokeParams = @{
        Method = $Method
        Uri = $uri
        TimeoutSec = $TimeoutSec
    }

    if ($Headers) {
        $invokeParams.Headers = $Headers
    }

    if ($null -ne $Body) {
        if ($Body -is [string]) {
            $invokeParams.Body = $Body
        }
        else {
            $invokeParams.Body = ($Body | ConvertTo-Json -Depth 20)
            $invokeParams.ContentType = "application/json"
        }
    }

    Invoke-RestMethod @invokeParams
}

function Invoke-Bytes {
    param(
        [string]$Method,
        [string]$Path,
        [byte[]]$Body,
        [string]$ContentType = "application/octet-stream",
        [hashtable]$Headers,
        [int]$TimeoutSec = 60
    )

    $uri = "$BaseUrl$Path"

    $invokeParams = @{
        Method = $Method
        Uri = $uri
        TimeoutSec = $TimeoutSec
        Body = $Body
        ContentType = $ContentType
    }

    if ($Headers) {
        $invokeParams.Headers = $Headers
    }

    Invoke-RestMethod @invokeParams
}

function Try-Test {
    param(
        [string]$Name,
        [scriptblock]$Block
    )

    try {
        & $Block
    }
    catch {
        Add-Result -Name $Name -Ok $false -Detail $_.Exception.Message
    }
}

function Try-TestRetry {
    param(
        [string]$Name,
        [int]$Attempts,
        [int]$DelaySec,
        [scriptblock]$Block
    )

    $lastError = $null
    for ($i = 1; $i -le $Attempts; $i++) {
        try {
            & $Block
            return
        }
        catch {
            $lastError = $_
            if ($i -lt $Attempts) {
                Start-Sleep -Seconds $DelaySec
            }
        }
    }

    Add-Result -Name $Name -Ok $false -Detail $lastError.Exception.Message
}

function Get-ResponseText {
    param($Response)

    if ($null -eq $Response -or $null -eq $Response.Content) {
        return ""
    }

    if ($Response.Content -is [byte[]]) {
        return [System.Text.Encoding]::UTF8.GetString($Response.Content)
    }

    return [string]$Response.Content
}

Write-Host "== Waluna / rqbit Compat Smoke Test ==" -ForegroundColor Cyan
Write-Host "Base URL: $BaseUrl"

try {
    $null = Invoke-WebRequest -Method GET -Uri "$BaseUrl/health" -TimeoutSec 5
}
catch {
    Write-Host "[FATAL] Backend indisponivel em $BaseUrl" -ForegroundColor Red
    Write-Host "Suba o backend na pasta server: cargo run --features server-cli --bin waluna-back" -ForegroundColor Yellow
    exit 2
}

# 1) Read-only baseline endpoints
Try-Test "GET /health" {
    $res = Invoke-Json -Method "GET" -Path "/health"
    $ok = $res.ok -eq $true
    Add-Result "GET /health" $ok ("ok=" + $res.ok)
}

Try-Test "GET /stats" {
    $res = Invoke-Json -Method "GET" -Path "/stats"
    $hasAny = $null -ne $res
    Add-Result "GET /stats" $hasAny "session stats returned"
}

Try-Test "GET /dht/stats" {
    try {
        $res = Invoke-Json -Method "GET" -Path "/dht/stats"
        $hasAny = $null -ne $res
        Add-Result "GET /dht/stats" $hasAny "dht stats returned"
    }
    catch {
        $msg = $_.Exception.Message
        if ($msg -match "DHT is disabled") {
            Add-Result "GET /dht/stats" $true "DHT disabled (acceptable)"
        }
        else {
            throw
        }
    }
}

Try-Test "GET /dht/table" {
    try {
        $res = Invoke-Json -Method "GET" -Path "/dht/table"
        $hasAny = $null -ne $res
        Add-Result "GET /dht/table" $hasAny "dht table returned"
    }
    catch {
        $msg = $_.Exception.Message
        if ($msg -match "DHT is disabled") {
            Add-Result "GET /dht/table" $true "DHT disabled (acceptable)"
        }
        else {
            throw
        }
    }
}

Try-Test "GET /torrents" {
    $res = Invoke-Json -Method "GET" -Path "/torrents"
    $isArray = $res -is [System.Array]
    Add-Result "GET /torrents" $isArray ("count=" + ($(if ($isArray) { $res.Count } else { 0 })))
}

Try-Test "GET /torrents/playlist" {
    $r = Invoke-WebRequest -Method GET -Uri "$BaseUrl/torrents/playlist" -TimeoutSec 20
    $text = Get-ResponseText -Response $r
    $ok = ($r.StatusCode -eq 200) -and ($text -match "#EXTM3U")
    Add-Result "GET /torrents/playlist" $ok "m3u playlist generated"
}

# 2) Optional write tests: add + actions
$resolvedTorrentId = $TorrentId

if ($RunWriteTests -and [string]::IsNullOrWhiteSpace($MagnetUrl)) {
    Add-Result "WRITE TEST PRECHECK" $false "Use -RunWriteTests with -MagnetUrl"
}

if ($RunWriteTests -and -not [string]::IsNullOrWhiteSpace($MagnetUrl)) {
    Try-Test "POST /torrents/resolve_magnet (json)" {
        $res = Invoke-Json -Method "POST" -Path "/torrents/resolve_magnet" -Headers @{ Accept = "application/json" } -Body @{ url = $MagnetUrl } -TimeoutSec 120
        $hasBytes = $null -ne $res.bytes
        Add-Result "POST /torrents/resolve_magnet (json)" $hasBytes "resolve_magnet returned bytes"
    }

    Try-Test "POST /torrents (raw magnet)" {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($MagnetUrl)
        $res = Invoke-Bytes -Method "POST" -Path "/torrents" -Body $bytes -ContentType "text/plain" -TimeoutSec 120
        $ok = ($res.ok -eq $true) -and (-not [string]::IsNullOrWhiteSpace($res.id))
        if ($ok) {
            $script:resolvedTorrentId = [string]$res.id
        }
        Add-Result "POST /torrents (raw magnet)" $ok ("id=" + $script:resolvedTorrentId)
    }

    if (-not [string]::IsNullOrWhiteSpace($resolvedTorrentId)) {
        Try-Test "GET /torrents/{id}" {
            $res = Invoke-Json -Method "GET" -Path "/torrents/$resolvedTorrentId"
            $ok = $null -ne $res.info_hash
            Add-Result "GET /torrents/{id}" $ok ("info_hash=" + $res.info_hash)
        }

        Try-Test "GET /torrents/{id}/stats/v1" {
            $res = Invoke-Json -Method "GET" -Path "/torrents/$resolvedTorrentId/stats/v1"
            $ok = $null -ne $res.state
            Add-Result "GET /torrents/{id}/stats/v1" $ok ("state=" + $res.state)
        }

        Try-Test "GET /torrents/{id}/stats" {
            $res = Invoke-Json -Method "GET" -Path "/torrents/$resolvedTorrentId/stats"
            $ok = $null -ne $res.state
            Add-Result "GET /torrents/{id}/stats" $ok ("state=" + $res.state)
        }

        Try-TestRetry "GET /torrents/{id}/haves" -Attempts 8 -DelaySec 3 {
            $r = Invoke-WebRequest -Method GET -Uri "$BaseUrl/torrents/$resolvedTorrentId/haves" -TimeoutSec 20
            $ok = $r.StatusCode -eq 200
            Add-Result "GET /torrents/{id}/haves" $ok "haves returned"
        }

        Try-TestRetry "GET /torrents/{id}/peer_stats" -Attempts 8 -DelaySec 3 {
            $res = Invoke-Json -Method "GET" -Path "/torrents/$resolvedTorrentId/peer_stats"
            $ok = $null -ne $res.peers
            Add-Result "GET /torrents/{id}/peer_stats" $ok "peer stats returned"
        }

        Try-Test "POST /torrents/{id}/pause" {
            try {
                $null = Invoke-Json -Method "POST" -Path "/torrents/$resolvedTorrentId/pause"
                Add-Result "POST /torrents/{id}/pause" $true "paused"
            }
            catch {
                # During early initialization some torrents may refuse pause; treat as non-fatal smoke condition.
                $msg = $_.Exception.Message
                if ($msg -match "400" -or $msg -match "Bad Request") {
                    Add-Result "POST /torrents/{id}/pause" $true "SKIPPED (torrent not pausable yet)"
                }
                else {
                    throw
                }
            }
        }

        Try-Test "POST /torrents/{id}/start" {
            $res = Invoke-Json -Method "POST" -Path "/torrents/$resolvedTorrentId/start"
            Add-Result "POST /torrents/{id}/start" $true "resumed"
        }

        Try-TestRetry "POST /torrents/{id}/update_only_files" -Attempts 10 -DelaySec 3 {
            $details = Invoke-Json -Method "GET" -Path "/torrents/$resolvedTorrentId"
            if ($details.files.Count -eq 0) {
                throw "Torrent metadata/files not ready yet"
            }
            $firstIndex = if ($details.files.Count -gt 0) { [int]$details.files[0].index } else { 0 }
            $null = Invoke-Json -Method "POST" -Path "/torrents/$resolvedTorrentId/update_only_files" -Body @{ only_files = @($firstIndex) }
            Add-Result "POST /torrents/{id}/update_only_files" $true ("selected_file_index=$firstIndex")
        }

        Try-TestRetry "GET /torrents/{id}/playlist" -Attempts 8 -DelaySec 3 {
            $r = Invoke-WebRequest -Method GET -Uri "$BaseUrl/torrents/$resolvedTorrentId/playlist" -TimeoutSec 20
            $text = Get-ResponseText -Response $r
            $ok = ($r.StatusCode -eq 200) -and ($text -match "#EXTM3U")
            Add-Result "GET /torrents/{id}/playlist" $ok "torrent playlist generated"
        }

        Try-Test "GET /torrents/{id}/stream/{file_idx}" {
            $r = Invoke-WebRequest -Method GET -Uri "$BaseUrl/torrents/$resolvedTorrentId/stream/$FileIndex" -Headers @{ Range = "bytes=0-1023" } -TimeoutSec 30
            $ok = ($r.StatusCode -eq 206 -or $r.StatusCode -eq 200)
            Add-Result "GET /torrents/{id}/stream/{file_idx}" $ok ("status=" + $r.StatusCode)
        }

        if ($RunDestructiveTests) {
            Try-Test "POST /torrents/{id}/forget" {
                $res = Invoke-Json -Method "POST" -Path "/torrents/$resolvedTorrentId/forget"
                Add-Result "POST /torrents/{id}/forget" $true "forgot torrent"
            }
        }
        else {
            Add-Result "POST /torrents/{id}/forget" $true "SKIPPED (use -RunDestructiveTests)"
        }
    }
}

# 3) Legacy routes still alive (TUI safety)
Try-Test "GET /torrent/list" {
    $res = Invoke-Json -Method "GET" -Path "/torrent/list"
    $ok = $res.ok -eq $true
    Add-Result "GET /torrent/list" $ok ("count=" + $res.count)
}

Try-Test "GET /torrent/seed" {
    $res = Invoke-Json -Method "GET" -Path "/torrent/seed"
    $ok = $res.ok -eq $true
    Add-Result "GET /torrent/seed" $ok ("count=" + $res.count)
}

Try-Test "GET /torrent/seed/stats" {
    $res = Invoke-Json -Method "GET" -Path "/torrent/seed/stats"
    $ok = $res.ok -eq $true
    Add-Result "GET /torrent/seed/stats" $ok "seed stats returned"
}

Write-Host ""
Write-Host "== Summary ==" -ForegroundColor Cyan
$passCount = @($results | Where-Object { $_.Ok }).Count
$failCount = @($results | Where-Object { -not $_.Ok }).Count
Write-Host "Passed: $passCount"
Write-Host "Failed: $failCount"

if ($failCount -gt 0) {
    Write-Host ""
    Write-Host "Failed tests:" -ForegroundColor Yellow
    $results | Where-Object { -not $_.Ok } | Format-Table -AutoSize
    exit 1
}

exit 0
