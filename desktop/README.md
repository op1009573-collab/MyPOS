# No Choice Food Hub POS — Windows `.exe` Desktop Build

This folder packages the hosted **No Choice Food Hub POS** web app into standalone Windows 10/11 (64-bit) executables using Electron:

- **Installer**: `dist/NoChoiceFoodHub-1.0.0-x64-nsis.exe` (adds Desktop & Start Menu shortcuts)
- **Portable**: `dist/NoChoiceFoodHub-Portable.exe` (runs directly with no installation, even from a USB drive)

Because the POS stores data in Cloud SQL PostgreSQL, the desktop app connects over the internet to your published server URL configured in `config.json`.

## Option 1: Build on any Windows 10/11 PC (easiest)

1. Install **Node.js LTS** from <https://nodejs.org/> (if not installed).
2. Copy or export this project folder to Windows.
3. Open `desktop/` and double-click **`build-exe.bat`** (or run `npm install && npm run build:win`).
4. The finished `.exe` files will open automatically inside `desktop/dist/`.

## Option 2: Build automatically with GitHub Actions

1. Push this repository to GitHub.
2. Open the **Actions** tab → select **Build Windows EXE** → click **Run workflow**.
3. When it finishes, download the **NoChoiceFoodHub-Windows-EXE** zip artifact containing both the installer and portable `.exe`.

## Updating the server URL

- Before building: edit `"appUrl"` in `desktop/config.json`.
- After installing: open **File → Open Server Settings** in the app menu bar to change the URL without rebuilding the `.exe`.

## Features included for Windows POS counters

- Native Windows printing (`Ctrl+P` or **Print Receipt** button) compatible with thermal receipt printers
- Receipt PNG download with a Windows **Save As** dialog pre-filled in your Downloads folder
- Single-instance lock (re-opens the active terminal instead of duplicate windows)
- Fullscreen POS kiosk mode (`F11`)
