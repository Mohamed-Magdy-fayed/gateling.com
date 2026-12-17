<#
  Points the fixed ngrok domain at the tower (8787) instead of the Hermes gateway (8090).
  The tower forwards /whatsapp/webhook to Hermes unchanged, so the webhook URL stays the same.
  Needs an elevated PowerShell (the ngrok Windows service runs as LocalSystem).
  Gap: the ngrok service restart (a few seconds). Undo: switch-fixed-domain.ps1 -Undo
#>
param([switch]$Undo)
$ErrorActionPreference = 'Stop'
$cfg    = 'G:\apps\ngrok\hermes.yml'
$backup = 'G:\apps\ngrok\hermes.yml.before-tower'
$domain = 'https://unfiercely-elvina-tubularly.ngrok-free.dev'
$to     = if ($Undo) { 8090 } else { 8787 }

if (-not $Undo) {
  # The tower must be up and forwarding before anything changes.
  Invoke-RestMethod http://127.0.0.1:8787/health -TimeoutSec 5 | Out-Null
  $v = '/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=switch-check&hub.challenge=1'
  try { Invoke-WebRequest "http://127.0.0.1:8787$v" -UseBasicParsing -TimeoutSec 10 | Out-Null } catch {
    if ([int]$_.Exception.Response.StatusCode -ne 403) { throw "the tower does not forward /whatsapp/webhook to Hermes; nothing changed" }
  }
  if (-not (Test-Path $backup)) { Copy-Item $cfg $backup }
}
$text = Get-Content $cfg -Raw
$new  = $text -replace '(?m)^(\s*url:\s*)(8090|8787)\s*$', "`${1}$to"
if ($new -eq $text -and $text -notmatch "(?m)^\s*url:\s*$to\s*$") { throw "upstream line not found in $cfg; nothing changed" }
[IO.File]::WriteAllText($cfg, $new, (New-Object Text.UTF8Encoding $false))
Restart-Service ngrok
$ok = $false
for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
  Start-Sleep -Seconds 1
  try { $ok = (Invoke-WebRequest "$domain/health" -UseBasicParsing -UserAgent 'switch-check' -TimeoutSec 5).StatusCode -eq 200 } catch {}
}
"fixed domain now -> 127.0.0.1:$to; health over https: $ok"
