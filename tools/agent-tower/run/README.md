# Running the agent tower on this PC

The tower is the AI layer gateling.com's site chat answers through. It runs on this PC, behind the fixed public address **https://unfiercely-elvina-tubularly.ngrok-free.dev**, which it shares with the Hermes WhatsApp gateway.

## Start it

- Double-click `start-tower.bat`. You don't need to type anything. It starts the tower if it isn't running, checks the tower locally and over the fixed address, checks that the WhatsApp path reaches Hermes, and prints the address.
- `restart-tower.ps1` restarts only the tower, for example after a code pull.
- The Windows task **Gateling agent tower** runs `start-tower.ps1` one minute after you log on.

## What runs

| What | Where | Started by |
|---|---|---|
| Tower (Python, uvicorn) | `127.0.0.1:8787` | `start-tower.ps1`, or the logon task |
| Hermes WhatsApp gateway | `:8090` | Hermes, at logon |
| ngrok, the fixed domain → `127.0.0.1:8787` | `https://unfiercely-elvina-tubularly.ngrok-free.dev` | The Windows service **ngrok**, at boot |

The ngrok service's config is `G:\apps\ngrok\hermes.yml` (upstream `8787`), with the sign-in in `G:\apps\ngrok\ngrok.yml`.

Who answers which path on the fixed address:

| Path | Answered by |
|---|---|
| `/health`, `/v1/...`, `/monitor`, `/monitor/api` | The tower itself |
| `/whatsapp/webhook` (GET to verify, POST for messages) | Forwarded by the tower to Hermes on 8090, unchanged: same path, query, headers and raw body, so the signature still matches. The code is `tower/hermes_forward.py`. |

Hermes' own `/health` is now only on `127.0.0.1:8090`; on the public address, `/health` is the tower's.

**WhatsApp to Hermes needs the tower running.** If the tower is down, gateling.com's forwards to Hermes fail until it's back; gateling.com retries them through Inngest.

The local test site (`127.0.0.1:3000`) and Inngest (`127.0.0.1:8288`) run from `G:\apps\gateling.com`, and this file doesn't start them. The test site gets its settings from `run\site.env` (a copy of the test `.env.local`, pointing at the Neon test branch), passed only to the site process so the folder's own `.env.local` stays as it is.

## Folders

- `..\` (`tools\agent-tower`): the tower code.
- `..\.venv\`: the tower's Python packages.
- `..\data\`: the answer cache, traces, the request log, the embedding model (`fastembed_cache`), and `keys.json` after a key rotation. Git ignores it.
- `run\` (this folder): the start files, `switch-fixed-domain.ps1`, `tower-keys.txt`, `public-url.txt`, `site.env` and `logs\`. Git ignores the keys, the address, `site.env` and the logs.

## Keys

The tower accepts two keys, a site key and an admin key. It reads them on every request:

1. If `..\data\keys.json` exists, those keys win. The file holds hashes only, and is written when keys are rotated from gateling.com (Rotate keys on `/ai-monitor`). From then on, `tower-keys.txt` isn't used.
2. Otherwise the tower uses `tower-keys.txt` in this folder, which holds `TOWER_SITE_KEY=…` and `TOWER_ADMIN_KEY=…`. The start file makes this file only if it's missing, and never shows it.

On gateling.com Settings:

| Setting | Value |
|---|---|
| Agent Tower Site Key | the site key |
| Agent Tower Admin Key | the admin key |
| Agent Tower Address | `https://unfiercely-elvina-tubularly.ngrok-free.dev` |

The address is fixed, so it doesn't change after a restart.

The tower's OpenRouter key is read from `tower.env` in this folder (`OPENROUTER_API_KEY=…`) if that file exists. Otherwise it comes from Hermes' `%LOCALAPPDATA%\hermes\.env`.

## After a PC reset

1. Log on. The ngrok service starts at boot, and the logon task starts the tower about a minute later. If the tower isn't up, double-click `start-tower.bat`.
2. If the start file reports a problem:
   - **ngrok service stopped:** in an elevated PowerShell, run `Start-Service ngrok`.
   - **ngrok service missing:** reinstall ngrok (`winget install ngrok.ngrok`), then, as admin, run `ngrok service install --config G:\apps\ngrok\ngrok.yml --config G:\apps\ngrok\hermes.yml`.
   - **Python environment missing:** in `tools\agent-tower`, run `py -3.14 -m venv .venv`, then `.venv\Scripts\pip install -r requirements.txt`.
   - **Errors from the tower:** read `logs\tower.err.log`.

## Undo the shared address

To point the fixed domain straight at Hermes again, run `switch-fixed-domain.ps1 -Undo` in an elevated PowerShell. It sets the upstream back to 8090 and restarts the ngrok service, which means a few seconds' gap. The original config is saved as `G:\apps\ngrok\hermes.yml.before-tower`.

After an undo, the tower has no public address. gateling.com then answers through OpenRouter directly.

## Still on C:

- The Python install that `.venv` is built on, in `%LOCALAPPDATA%\Programs\Python\Python314`.
- ngrok itself, installed by WinGet, in `%LOCALAPPDATA%\Microsoft\WinGet\Packages`.
- The OpenRouter key, unless `tower.env` exists here.
