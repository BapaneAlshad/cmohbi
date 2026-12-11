param([string]$ConfigFile = (Join-Path $env:LOCALAPPDATA 'Ngapaya Storage\storage.json'))
$ErrorActionPreference = 'Stop'
$ConfigFile = (Resolve-Path -LiteralPath $ConfigFile).Path
$settings = Get-Content -LiteralPath $ConfigFile -Raw | ConvertFrom-Json
$directory = Split-Path -Parent $ConfigFile
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$admin = ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (!$admin) { throw 'Jalankan pemasangan otomatis sebagai Administrator agar storage aktif sejak PC menyala, sebelum login Windows.' }
$protocolCommand = (Get-ItemProperty 'HKCU:\Software\Classes\ngapaya-storage\shell\open\command' -ErrorAction SilentlyContinue).'(default)'
$python = if ($protocolCommand -match '^"([^"]+python(?:w)?\.exe)"') { $Matches[1] } else { (Get-Command python.exe).Source }
& $python -c 'import sys; sys.exit(sys.version_info < (3,10))'
if ($LASTEXITCODE -ne 0) { throw 'Python 3.10+ diperlukan.' }
foreach ($name in @('lan_launcher.py', 'lan_storage.py')) {
    $source = Join-Path $PSScriptRoot $name
    $destination = Join-Path $directory $name
    if ($source -ne $destination) { Copy-Item -LiteralPath $source -Destination $destination -Force }
}
$port = ([uri]$settings.url).Port
$action = New-ScheduledTaskAction -Execute $python -Argument ('"{0}" --daemon "{1}"' -f (Join-Path $directory 'lan_launcher.py'), $ConfigFile) -WorkingDirectory $directory
$taskSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType S4U -RunLevel Limited
Register-ScheduledTask -TaskName 'Ngapaya Storage LAN' -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $taskSettings -Principal $principal -Force | Out-Null
$firewallName = 'Ngapaya Storage LAN'
if (Get-NetFirewallRule -DisplayName $firewallName -ErrorAction SilentlyContinue) { Remove-NetFirewallRule -DisplayName $firewallName }
New-NetFirewallRule -DisplayName $firewallName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -RemoteAddress LocalSubnet -Profile Private -Program $python | Out-Null
# Keep the storage PC awake on mains power. Display timeout is unaffected.
powercfg.exe /change standby-timeout-ac 0
powercfg.exe /change hibernate-timeout-ac 0
Start-ScheduledTask -TaskName 'Ngapaya Storage LAN'
Write-Host 'Storage LAN otomatis aktif sejak Windows mulai. Akses file tetap memerlukan login Ngapaya.'
Write-Host ('Alamat: ' + $settings.url)
