<#
  Starts the Gateling agent tower on 127.0.0.1:8787 and checks it on the fixed public address
  https://unfiercely-elvina-tubularly.ngrok-free.dev. Safe to run again: it only starts what is not running.

    start-tower.ps1            start what is missing
    start-tower.ps1 -Restart   restart the tower

  The fixed domain comes from the Windows service "ngrok" (config G:\apps\ngrok\hermes.yml, upstream 8787).
  The tower answers its own paths and forwards /whatsapp/webhook to the Hermes gateway on 8090, unchanged.

  Keys: tower-keys.txt in this folder (made only if missing, never printed).
  If ..\data\keys.json exists (keys rotated from gateling.com), the tower uses it instead.
#>
param([switch]$Restart)
$ErrorActionPreference = 'Stop'

$run      = $PSScriptRoot
$tower    = Split-Path $run -Parent
$py       = Join-Path $tower '.venv\Scripts\python.exe'
$port     = 8787
$keysFile = Join-Path $run 'tower-keys.txt'
$envFile  = Join-Path $run 'tower.env'          # optional: OPENROUTER_API_KEY=...
$hermesEnv = Join-Path $env:LOCALAPPDATA 'hermes\.env'
$logs     = Join-Path $run 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null

function Say($m) { Write-Host "[tower] $m" }
function Fail($m) { Write-Host "[tower] PROBLEM: $m" -ForegroundColor Red; exit 1 }
function Get-EnvValue($file, $name) {
  if (-not (Test-Path $file)) { return $null }
  $line = Get-Content $file | Where-Object { $_ -match "^\s*$name\s*=" } | Select-Object -First 1
  if (-not $line) { return $null }
  return ($line -replace "^\s*$name\s*=\s*", '') -replace '^["'']|["'']$', ''
}
function Get-TowerProcess {
  $c = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $c) { return $null }
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"
  if ($p.CommandLine -notlike '*tower.app:app*') { Fail "port $port is used by another program: $($p.Name) ($($p.ProcessId))" }
  return $p
}

if (-not (Test-Path $py)) { Fail "Python environment missing: $py (see README, 'After a PC reset')" }

# 1. Keys (made only if missing; never shown)
if (-not (Test-Path $keysFile)) {
  function New-TowerSecret { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_') }
  [IO.File]::WriteAllLines($keysFile, [string[]]@("TOWER_SITE_KEY=$(New-TowerSecret)", "TOWER_ADMIN_KEY=$(New-TowerSecret)"), (New-Object Text.UTF8Encoding $false))
  Say "made new keys in $keysFile (not shown). Put them in gateling.com Settings before the address."
}
if (Test-Path (Join-Path $tower 'data\keys.json')) { Say "note: data\keys.json exists (keys rotated from gateling.com); the tower uses it, not tower-keys.txt" }

# 2. Tower
$proc = Get-TowerProcess
if ($proc -and $Restart) {
  Stop-Process -Id $proc.ProcessId -Force
  $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.ParentProcessId)" -ErrorAction SilentlyContinue
  if ($parent -and $parent.CommandLine -like '*tower.app:app*') { Stop-Process -Id $parent.ProcessId -Force }
  Say "stopped the tower ($($proc.ProcessId))"; Start-Sleep -Seconds 2; $proc = $null
}
if ($proc) {
  Say "tower already running ($($proc.ProcessId))"
} else {
  $openrouter = Get-EnvValue $envFile 'OPENROUTER_API_KEY'
  if (-not $openrouter) { $openrouter = Get-EnvValue $hermesEnv 'OPENROUTER_API_KEY' }
  if (-not $openrouter) { Fail "no OPENROUTER_API_KEY in $envFile or $hermesEnv" }
  $keys = @{}
  Get-Content $keysFile | ForEach-Object { $k, $v = $_ -split '=', 2; if ($v) { $keys[$k.Trim()] = $v.Trim() } }
  if (-not ($keys['TOWER_SITE_KEY'] -and $keys['TOWER_ADMIN_KEY'])) { Fail "$keysFile must have TOWER_SITE_KEY= and TOWER_ADMIN_KEY= lines" }

  $env:OPENROUTER_API_KEY   = $openrouter
  $env:TOWER_KEYS           = "site:$($keys['TOWER_SITE_KEY']),admin:$($keys['TOWER_ADMIN_KEY'])"
  $env:FASTEMBED_CACHE_PATH = Join-Path $tower 'data\fastembed_cache'
  try {
    $p = Start-Process -FilePath $py -ArgumentList '-m', 'uvicorn', 'tower.app:app', '--host', '127.0.0.1', '--port', "$port" `
      -WorkingDirectory $tower -WindowStyle Hidden -PassThru `
      -RedirectStandardOutput (Join-Path $logs 'tower.out.log') -RedirectStandardError (Join-Path $logs 'tower.err.log')
  } finally {
    Remove-Item Env:OPENROUTER_API_KEY, Env:TOWER_KEYS, Env:FASTEMBED_CACHE_PATH -ErrorAction SilentlyContinue
    $openrouter = $null; $keys = $null
  }
  Say "starting the tower ($($p.Id))..."
}
$health = $null
for ($i = 0; $i -lt 90 -and -not $health; $i++) {
  try { $health = Invoke-RestMethod "http://127.0.0.1:$port/health" -TimeoutSec 3 } catch { Start-Sleep -Seconds 2 }
}
if (-not $health) { Fail "the tower did not answer on http://127.0.0.1:$port/health; see $logs\tower.err.log" }
Say "local health OK: models $($health.model_mode), fast $($health.routes.fast -join ' > '), strong $($health.routes.strong -join ' > ')"


# 3. The fixed domain (the ngrok Windows service, which starts at boot) and the WhatsApp path through the tower
$url = 'https://unfiercely-elvina-tubularly.ngrok-free.dev'
$svc = Get-Service ngrok -ErrorAction SilentlyContinue
if (-not $svc) { Fail "the ngrok Windows service is missing (see README, 'After a PC reset')" }
if ($svc.Status -ne 'Running') {
  try { Start-Service ngrok } catch { Fail "the ngrok service is $($svc.Status) and needs an admin to start it: run 'Start-Service ngrok' in an elevated PowerShell" }
  Say "started the ngrok service"
}
$pub = $null
for ($i = 0; $i -lt 15 -and -not $pub.ok; $i++) {
  try { $pub = Invoke-RestMethod "$url/health" -UserAgent "gateling-tower-check" -TimeoutSec 10 } catch { Start-Sleep -Seconds 2 }
}
if (-not $pub.ok) { Fail "the tower did not answer over $url/health (is G:\apps\ngrok\hermes.yml pointing at 8787?)" }
Say "https health OK"
$wa = $null
try { Invoke-WebRequest "$url/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=start-check&hub.challenge=1" -UseBasicParsing -UserAgent "gateling-tower-check" -TimeoutSec 15 | Out-Null; $wa = 'unexpected 200' }
catch { $wa = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { $_.Exception.Message } }
if ($wa -eq 403) { Say "WhatsApp path reaches Hermes (verification check answered 403 for a wrong token, as it should)" }
else { Say "WARNING: WhatsApp path check got '$wa' instead of 403 from Hermes; is the Hermes gateway on 8090 running?" }
Set-Content -Path (Join-Path $run 'public-url.txt') -Value $url -Encoding ascii
Write-Host ""
Write-Host "Tower public address: $url" -ForegroundColor Green
Write-Host "(fixed; also in $run\public-url.txt; gateling.com Settings > Agent Tower Address)"