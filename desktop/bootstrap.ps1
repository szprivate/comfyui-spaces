# Bootstrap the isolated Node runtime before the Electron wizard can start.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Set-Location $PSScriptRoot
$tools = Join-Path (Split-Path $PSScriptRoot) '.spaces-tools'
$runtime = Join-Path $tools 'node-v24.24.0'
$node = Get-Command node.exe -ErrorAction SilentlyContinue
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
$needNode = !$node -or !$npm -or ([version]((& node.exe -v).TrimStart('v')) -lt [version]'22.12.0')
$message = 'Download the desktop runtime for Spaces?'
if ($needNode) { $message = 'Install a private copy of Node.js 24 and download Electron?' }
if ([Windows.Forms.MessageBox]::Show($message,'Spaces Desktop','OKCancel','Question') -ne 'OK') { exit 1 }
$progress = New-Object Windows.Forms.Form
$progress.Text = 'Spaces Desktop'
$progress.StartPosition = 'CenterScreen'
$progress.Width = 430
$progress.Height = 115
$progress.ControlBox = $false
$label = New-Object Windows.Forms.Label
$label.Dock = 'Fill'
$label.TextAlign = 'MiddleCenter'
$label.Text = 'Preparing Spaces Desktop...'
$progress.Controls.Add($label)
$bar = New-Object Windows.Forms.ProgressBar
$bar.Dock = 'Bottom'
$bar.Style = 'Marquee'
$progress.Controls.Add($bar)
$progress.Show()
$progress.Refresh()
$temp = Join-Path $tools ([guid]::NewGuid().ToString())
try {
    New-Item -Type Directory -Path $temp -Force | Out-Null
    $label.Text = 'Downloading desktop runtime. This may take a few minutes...'
    $job = Start-Job -ArgumentList $PSScriptRoot,$temp,$runtime,$needNode -ScriptBlock {
        param($desktop,$temp,$runtime,$needNode)
        $ErrorActionPreference = 'Stop'
        Set-Location -LiteralPath $desktop
        if ($needNode) {
            $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') {'arm64'} else {'x64'}
            $hash = @{
                x64='97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
                arm64='e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f'
            }
            $name = "node-v24.24.0-win-$arch"
            $ProgressPreference = 'SilentlyContinue'
            Invoke-WebRequest "https://nodejs.org/dist/v24.24.0/$name.zip" -UseBasicParsing -OutFile "$temp\node.zip"
            if ((Get-FileHash "$temp\node.zip" -Algorithm SHA256).Hash -ne $hash[$arch]) { throw 'Node.js checksum mismatch.' }
            Expand-Archive -LiteralPath "$temp\node.zip" -DestinationPath $temp
            if (Test-Path -LiteralPath $runtime) { throw "Check the incomplete runtime at $runtime" }
            Move-Item -LiteralPath "$temp\$name" -Destination $runtime
            $env:PATH = "$runtime;$env:PATH"
        }
        if (!(Test-Path 'node_modules\.bin\electron.cmd')) {
            & npm.cmd ci --no-audit --no-fund
            if ($LASTEXITCODE) { throw 'Could not install desktop dependencies. Check npm output.' }
        }
        & node.exe -e "require('electron')"
        if ($LASTEXITCODE) { throw 'Electron download failed. Check your connection and retry.' }
    }
    while ($job.State -in 'NotStarted','Running') {
        [Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 100
    }
    Receive-Job -Job $job -ErrorAction Stop
    if ($job.State -ne 'Completed') { throw 'Desktop download failed.' }
} catch {
    [Windows.Forms.MessageBox]::Show($_.Exception.Message,'Spaces setup failed') | Out-Null
    exit 1
} finally {
    if ($job) { Remove-Job -Job $job -Force }
    $progress.Dispose()
    Remove-Item -LiteralPath $temp -Force -Recurse -ErrorAction SilentlyContinue
}
