param(
    [Parameter(Mandatory = $true)]
    [uri]$BaseUrl,
    [ValidateRange(1, 20)]
    [int]$Cycles = 5,
    [string]$OutputPath = (Join-Path $PSScriptRoot "..\docs\release-hls-lifecycle-samples.csv")
)

$ErrorActionPreference = "Stop"
$prefix = "waluna-resource-audit-hls"
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$ffmpegPath = [IO.Path]::GetFullPath(
    (Join-Path $repoRoot "server\ffmpeg\bin\ffmpeg.exe")
)
if (-not (Test-Path -LiteralPath $ffmpegPath -PathType Leaf)) {
    throw "FFmpeg de teste não encontrado: $ffmpegPath"
}

$cacheReport = Invoke-RestMethod -Uri ([uri]::new($BaseUrl, "/debug/cache")) -TimeoutSec 5
$cacheRoot = [IO.Path]::GetFullPath([string]$cacheReport.cache.paths.base)
$downloadRoot = [IO.Path]::GetFullPath([string]$cacheReport.cache.paths.download_files)
$hlsRoot = [IO.Path]::GetFullPath([string]$cacheReport.cache.paths.hls)
$cachePrefix = $cacheRoot.TrimEnd('\') + '\'
if (
    -not $downloadRoot.StartsWith($cachePrefix, [StringComparison]::OrdinalIgnoreCase) -or
    -not $hlsRoot.StartsWith($cachePrefix, [StringComparison]::OrdinalIgnoreCase)
) {
    throw "Diretórios de teste não pertencem ao cache do Waluna."
}

$connection = Get-NetTCPConnection -State Listen -LocalPort $BaseUrl.Port |
    Where-Object { $_.LocalAddress -in @("127.0.0.1", "0.0.0.0", "::1", "::") } |
    Select-Object -First 1
if (-not $connection) {
    throw "Processo Waluna não encontrado na porta $($BaseUrl.Port)."
}
$rootProcess = Get-Process -Id $connection.OwningProcess
if ($rootProcess.ProcessName -notmatch '^waluna(-desktop)?$') {
    throw "A porta pertence a outro processo: $($rootProcess.ProcessName)."
}
$rootPid = [int]$rootProcess.Id

function Get-OwnedProcesses {
    $snapshot = @(Get-CimInstance Win32_Process)
    $ids = [Collections.Generic.HashSet[int]]::new()
    [void]$ids.Add($rootPid)
    do {
        $added = 0
        foreach ($process in $snapshot) {
            if (
                $ids.Contains([int]$process.ParentProcessId) -and
                $ids.Add([int]$process.ProcessId)
            ) {
                $added += 1
            }
        }
    } while ($added -gt 0)
    @($snapshot | Where-Object { $ids.Contains([int]$_.ProcessId) })
}

function Assert-TestPath {
    param([string]$Path, [string]$ExpectedRoot)
    $full = [IO.Path]::GetFullPath($Path)
    $rootPrefix = [IO.Path]::GetFullPath($ExpectedRoot).TrimEnd('\') + '\'
    if (-not $full.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Caminho fora do diretório de teste: $full"
    }
    if ([IO.Path]::GetFileName($full) -notlike "waluna-resource-audit-*") {
        throw "Caminho sem o prefixo exclusivo de teste: $full"
    }
    $full
}

$seedPath = Assert-TestPath (Join-Path $downloadRoot "$prefix-seed.mkv") $downloadRoot
$legacySeedPath = Assert-TestPath (
    Join-Path $downloadRoot "waluna-resource-audit-seed.mkv"
) $downloadRoot
$testFiles = @(
    1..$Cycles | ForEach-Object {
        Assert-TestPath (Join-Path $downloadRoot "$prefix-$_.mkv") $downloadRoot
    }
)
$rows = [Collections.Generic.List[object]]::new()
$ffmpegCommands = [Collections.Generic.HashSet[string]]::new()
$logicalProcessors = [Math]::Max(1, [Environment]::ProcessorCount)

try {
    & $ffmpegPath @(
        "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", "color=c=black:s=640x360:r=24",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
        "-t", "3600",
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "35",
        "-pix_fmt", "yuv420p",
        "-c:a", "ac3", "-b:a", "96k",
        $seedPath
    )
    if ($LASTEXITCODE -ne 0) {
        throw "Falha ao gerar mídia sintética ($LASTEXITCODE)."
    }
    foreach ($testFile in $testFiles) {
        Copy-Item -LiteralPath $seedPath -Destination $testFile -Force
    }

    for ($cycle = 1; $cycle -le $Cycles; $cycle++) {
        $id = "$prefix-$cycle"
        $startAt = Get-Date
        $start = Invoke-RestMethod -Method Post -Uri (
            [uri]::new($BaseUrl, "/hls/convert/$id")
        ) -TimeoutSec 10
        if (-not $start.ok) {
            throw "Ciclo $cycle não iniciou: $($start.error)"
        }

        $maxFfmpeg = 0
        $ffmpegCpuPeak = 0.0
        $ffmpegCpuByPid = @{}
        $mode = $null
        $status = $null
        $deadline = (Get-Date).AddSeconds(20)
        do {
            $owned = Get-OwnedProcesses
            $ffmpeg = @($owned | Where-Object { $_.Name -eq "ffmpeg.exe" })
            $maxFfmpeg = [Math]::Max($maxFfmpeg, $ffmpeg.Count)
            foreach ($process in $ffmpeg) {
                if ($process.CommandLine) {
                    [void]$ffmpegCommands.Add([string]$process.CommandLine)
                }
                $live = Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
                if ($live) {
                    $now = Get-Date
                    $cpu = if ($null -eq $live.CPU) { 0.0 } else { [double]$live.CPU }
                    $lifetime = [Math]::Max(0.001, ($now - $live.StartTime).TotalSeconds)
                    $lifetimeNormalized = (
                        $cpu / $lifetime / $logicalProcessors
                    ) * 100.0
                    $ffmpegCpuPeak = [Math]::Max($ffmpegCpuPeak, $lifetimeNormalized)
                    if ($ffmpegCpuByPid.ContainsKey([int]$live.Id)) {
                        $previous = $ffmpegCpuByPid[[int]$live.Id]
                        $elapsed = [Math]::Max(0.001, ($now - $previous.At).TotalSeconds)
                        $normalized = (
                            [Math]::Max(0.0, $cpu - $previous.Cpu) /
                            $elapsed /
                            $logicalProcessors
                        ) * 100.0
                        $ffmpegCpuPeak = [Math]::Max($ffmpegCpuPeak, $normalized)
                    }
                    $ffmpegCpuByPid[[int]$live.Id] = [pscustomobject]@{
                        Cpu = $cpu
                        At = $now
                    }
                }
            }
            $status = Invoke-RestMethod -Uri (
                [uri]::new($BaseUrl, "/hls/info/$id")
            ) -TimeoutSec 5
            $mode = $status.conversionMode
            if (
                $status.status -in @("ready", "failed", "cancelled") -or
                ($mode -and $ffmpeg.Count -gt 0)
            ) {
                break
            }
            Start-Sleep -Milliseconds 100
        } while ((Get-Date) -lt $deadline)

        if ($mode -ne "copy-video-transcode-audio") {
            throw "Ciclo $cycle escolheu modo inesperado: $mode / $($status.status)"
        }
        if ($maxFfmpeg -gt 1) {
            throw "Ciclo $cycle iniciou $maxFfmpeg FFmpeg simultâneos."
        }

        $stop = Invoke-RestMethod -Method Post -Uri (
            [uri]::new($BaseUrl, "/hls/stop/$id")
        ) -TimeoutSec 10
        $cleanupDeadline = (Get-Date).AddSeconds(10)
        do {
            $owned = Get-OwnedProcesses
            $ffmpegAfterStop = @($owned | Where-Object { $_.Name -eq "ffmpeg.exe" }).Count
            if ($ffmpegAfterStop -eq 0) {
                break
            }
            Start-Sleep -Milliseconds 100
        } while ((Get-Date) -lt $cleanupDeadline)
        if ($ffmpegAfterStop -ne 0) {
            throw "Ciclo $cycle deixou $ffmpegAfterStop FFmpeg após stop."
        }

        Start-Sleep -Milliseconds 500
        $ownedAfter = Get-OwnedProcesses
        $rows.Add([pscustomobject]@{
            Cycle = $cycle
            Mode = $mode
            StatusBeforeStop = $status.status
            StopRequested = [bool]$stop.stopped
            MaxOwnedFfmpeg = $maxFfmpeg
            FfmpegCpuPeakPercent = [Math]::Round($ffmpegCpuPeak, 3)
            FfmpegAfterStop = $ffmpegAfterStop
            CleanupMilliseconds = [Math]::Round(((Get-Date) - $startAt).TotalMilliseconds)
            PrivateMiB = [Math]::Round(
                (($ownedAfter | Measure-Object PrivatePageCount -Sum).Sum / 1MB),
                2
            )
            WorkingSetMiB = [Math]::Round(
                (($ownedAfter | Measure-Object WorkingSetSize -Sum).Sum / 1MB),
                2
            )
        })
    }

    $resolvedOutput = [IO.Path]::GetFullPath($OutputPath)
    $rows | Export-Csv -LiteralPath $resolvedOutput -NoTypeInformation -Encoding utf8
    [pscustomobject]@{
        Cycles = $rows.Count
        MaxOwnedFfmpeg = ($rows.MaxOwnedFfmpeg | Measure-Object -Maximum).Maximum
        FfmpegAfterFinalStop = $rows[-1].FfmpegAfterStop
        Modes = @($rows.Mode | Sort-Object -Unique)
        CommandsObserved = $ffmpegCommands.Count
        Output = $resolvedOutput
    }
} finally {
    for ($cycle = 1; $cycle -le $Cycles; $cycle++) {
        $id = "$prefix-$cycle"
        try {
            Invoke-RestMethod -Method Post -Uri (
                [uri]::new($BaseUrl, "/hls/stop/$id")
            ) -TimeoutSec 2 | Out-Null
        } catch {}
    }
    foreach ($file in @($seedPath, $legacySeedPath) + $testFiles) {
        $safeFile = Assert-TestPath $file $downloadRoot
        if (Test-Path -LiteralPath $safeFile -PathType Leaf) {
            Remove-Item -LiteralPath $safeFile -Force
        }
    }
    for ($cycle = 1; $cycle -le $Cycles; $cycle++) {
        $directory = Assert-TestPath (Join-Path $hlsRoot "$prefix-$cycle") $hlsRoot
        if (Test-Path -LiteralPath $directory -PathType Container) {
            Remove-Item -LiteralPath $directory -Recurse -Force
        }
    }
}
