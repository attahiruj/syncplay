# Renderer (UI)

UI for SyncPlay. Runs in the Electron renderer process.

## Files

- `index.html`: App markup.
- `index.js`: UI logic and interactions with preload APIs.
- `styles.css`: Stylesheet for the UI.

## Notes

- Access privileged functionality through the preload API only.
- Avoid blocking operations on the UI thread; delegate via IPC.
