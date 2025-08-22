# Services (main process)

App services that run in the Electron main process.

## Includes

- `VlcService.ts`: Controls VLC.
- `SyncEngine.ts`: Core sync logic and state.
- `FirebaseSync.ts`: Cloud sync/room presence.

## Usage

Instantiated/orchestrated by `src/main/app.ts` and `src/main/ipc.ts`. Use via IPC; do not import from renderer.
