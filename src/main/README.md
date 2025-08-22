# Main (Electron)

Bootstraps the Electron app, creates windows, and wires IPC.

## Key files

- `app.ts`: App lifecycle and startup.
- `windows.ts`: BrowserWindow creation and options.
- `ipc.ts`: IPC channels and handlers.

## Submodules

- `services/`: Long‑running app services.
- `util/`: Utility helpers used by main.
