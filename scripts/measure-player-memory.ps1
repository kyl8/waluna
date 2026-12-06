param(
    [ValidateRange(1, 180)]
    [int]$DurationMinutes = 15,
    [ValidateRange(1, 60)]
    [int]$IntervalSeconds = 5,
    [string]$Label = "run",
    [string]$OutputPath = (Join-Path $PSScriptRoot "..\docs\player-memory-samples.csv"),
    [switch]$Append
)

$resolvedOutput = [System.IO.Path]::GetFullPath($OutputPath)
$outputDirectory = Split-Path -Parent $resolvedOutput
if (-not (Test-Path -LiteralPath $outputDirectory)) {
    New-Item -ItemType Directory -Path $outputDirectory | Out-Null
}

$deadline = (Get-Date).AddMinutes($DurationMinutes)
$rows = [System.Collections.Generic.List[object]]::new()
$logicalProcessors = [Math]::Max(1, [Environment]::ProcessorCount)
$previousCpuByPid = @{}
$previousSampleAt = $null

while ((Get-Date) -lt $deadline) {
    $sampleAt = Get-Date
    $processSnapshot = @(Get-CimInstance Win32_Process)
    $rootIds = @(
        $processSnapshot |
            Where-Object { $_.Name -match '^waluna(-desktop)?\.exe$' } |
            ForEach-Object { [int]$_.ProcessId }
    )

    if ($rootIds.Count -eq 0) {
        Write-Warning "Waluna não está aberto."
        Start-Sleep -Seconds $IntervalSeconds
        continue
    }

    $descendantIds = [System.Collections.Generic.HashSet[int]]::new()
    foreach ($rootId in $rootIds) {
        [void]$descendantIds.Add($rootId)
    }

    do {
        $added = 0
        foreach ($processInfo in $processSnapshot) {
            if (
                $descendantIds.Contains([int]$processInfo.ParentProcessId) -and
                $descendantIds.Add([int]$processInfo.ProcessId)
            ) {
                $added += 1
            }
        }
    } while ($added -gt 0)

    $owned = @(
        $processSnapshot |
            Where-Object { $descendantIds.Contains([int]$_.ProcessId) }
    )
    $webviews = @($owned | Where-Object { $_.Name -eq 'msedgewebview2.exe' })
    $renderer = @($webviews | Where-Object { $_.CommandLine -match '--type=renderer' })
    $gpu = @($webviews | Where-Object { $_.CommandLine -match '--type=gpu-process' })
    $utility = @($webviews | Where-Object { $_.CommandLine -match '--type=utility' })
    $ffmpeg = @($owned | Where-Object { $_.Name -eq 'ffmpeg.exe' })

    $currentCpuByPid = @{}
    $cpuDeltaSeconds = 0.0
    $handleCount = 0
    $threadCount = 0
    foreach ($ownedProcess in @(Get-Process -Id @($descendantIds) -ErrorAction SilentlyContinue)) {
        $pidKey = [int]$ownedProcess.Id
        $cpuSeconds = if ($null -eq $ownedProcess.CPU) { 0.0 } else { [double]$ownedProcess.CPU }
        $currentCpuByPid[$pidKey] = $cpuSeconds
        if ($previousCpuByPid.ContainsKey($pidKey)) {
            $cpuDeltaSeconds += [Math]::Max(0.0, $cpuSeconds - [double]$previousCpuByPid[$pidKey])
        }
        $handleCount += $ownedProcess.HandleCount
        $threadCount += $ownedProcess.Threads.Count
    }
    $elapsedSeconds = if ($null -eq $previousSampleAt) {
        0.0
    } else {
        [Math]::Max(0.001, ($sampleAt - $previousSampleAt).TotalSeconds)
    }
    $normalizedCpuPercent = if ($elapsedSeconds -le 0) {
        $null
    } else {
        [Math]::Round(($cpuDeltaSeconds / $elapsedSeconds / $logicalProcessors) * 100.0, 3)
    }
    $previousCpuByPid = $currentCpuByPid
    $previousSampleAt = $sampleAt

    $rows.Add([pscustomobject]@{
        TimestampUtc = $sampleAt.ToUniversalTime().ToString("o")
        Label = $Label
        RootProcesses = $rootIds.Count
        OwnedProcesses = $owned.Count
        WebViewProcesses = $webviews.Count
        RendererProcesses = $renderer.Count
        GpuProcesses = $gpu.Count
        UtilityProcesses = $utility.Count
        FfmpegProcesses = $ffmpeg.Count
        CpuPercentNormalized = $normalizedCpuPercent
        HandleCount = $handleCount
        ThreadCount = $threadCount
        TotalWorkingSetMiB = [math]::Round((($owned | Measure-Object WorkingSetSize -Sum).Sum / 1MB), 2)
        TotalPrivateMiB = [math]::Round((($owned | Measure-Object PrivatePageCount -Sum).Sum / 1MB), 2)
        WebViewWorkingSetMiB = [math]::Round((($webviews | Measure-Object WorkingSetSize -Sum).Sum / 1MB), 2)
        WebViewPrivateMiB = [math]::Round((($webviews | Measure-Object PrivatePageCount -Sum).Sum / 1MB), 2)
        RendererPrivateMiB = [math]::Round((($renderer | Measure-Object PrivatePageCount -Sum).Sum / 1MB), 2)
        GpuPrivateMiB = [math]::Round((($gpu | Measure-Object PrivatePageCount -Sum).Sum / 1MB), 2)
        UtilityPrivateMiB = [math]::Round((($utility | Measure-Object PrivatePageCount -Sum).Sum / 1MB), 2)
    })

    Start-Sleep -Seconds $IntervalSeconds
}

if ($rows.Count -eq 0) {
    throw "Nenhuma amostra coletada. Abra Waluna e tente novamente."
}

if ($Append -and (Test-Path -LiteralPath $resolvedOutput)) {
    $rows | Export-Csv -LiteralPath $resolvedOutput -NoTypeInformation -Append -Encoding utf8
} else {
    $rows | Export-Csv -LiteralPath $resolvedOutput -NoTypeInformation -Encoding utf8
}

Write-Output "Amostras: $($rows.Count). Arquivo: $resolvedOutput"
