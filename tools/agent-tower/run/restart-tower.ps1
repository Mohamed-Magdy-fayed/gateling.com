# Restarts only the tower process; the tunnel and its address stay.
& (Join-Path $PSScriptRoot "start-tower.ps1") -Restart
