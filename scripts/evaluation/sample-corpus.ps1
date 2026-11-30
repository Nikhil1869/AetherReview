# Sample Windows resource use while a parent shell runs the corpus commands sequentially.
param(
    [Parameter(Mandatory)][int]$DriverProcessId,
    [Parameter(Mandatory)][int]$ServerProcessId
)
$driver = Get-Process -Id $DriverProcessId -ErrorAction Stop
$server = Get-Process -Id $ServerProcessId -ErrorAction Stop
if ($server.ProcessName -ne 'llama-server') { throw 'Expected the evaluation llama-server process' }
$peaks = [ordered]@{}
while (!$driver.HasExited) {
    $runners = Get-CimInstance Win32_Process -Filter "ParentProcessId=$DriverProcessId AND Name='node.exe'"
    foreach ($runner in $runners) {
        if ($runner.CommandLine -notmatch 'run-corpus\.mjs"?\s+(ai|hybrid|static)\s+all\s+(\d+)') { continue }
        $group = "$($Matches[1])/$($Matches[2])"
        $children = Get-CimInstance Win32_Process -Filter "ParentProcessId=$($runner.ProcessId) AND Name='node.exe'"
        foreach ($cli in $children) {
            if ($cli.CommandLine -notmatch 'dist[/\\]cli\.js') { continue }
            $process = Get-Process -Id $cli.ProcessId -ErrorAction SilentlyContinue
            if (!$process) { continue }
            $process.Refresh()
            $server.Refresh()
            $modelBytes = if ($group -like 'static/*') { 0L } else { $server.WorkingSet64 }
            $hostMemory = Get-CimInstance Win32_OperatingSystem -Property TotalVisibleMemorySize,FreePhysicalMemory
            $machineBytes = 1024L * ($hostMemory.TotalVisibleMemorySize - $hostMemory.FreePhysicalMemory)
            if (!$peaks.Contains($group)) {
                $peaks[$group] = [ordered]@{ samples = 0; combinedPeakBytes = 0L; peakMachineUsedBytes = 0L }
            }
            $row = $peaks[$group]
            $row.samples++
            $row.combinedPeakBytes = [Math]::Max($row.combinedPeakBytes, $modelBytes + $process.WorkingSet64)
            $row.peakMachineUsedBytes = [Math]::Max($row.peakMachineUsedBytes, [long]$machineBytes)
        }
    }
    Start-Sleep -Milliseconds 850
}
$peaks | ConvertTo-Json -Depth 3
