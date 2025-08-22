# Renderer (UI)

UI for SyncPlay running in the Electron renderer process.

## Structure

- `index.html`: App markup (Create/Join on first screen; no initial Open button).
- `index.js`: Bootstraps the UI and wires modules.
- `styles.css`: Stylesheet for the UI.
- `fragments/state.js`: Centralized UI state (`appState`).
- `fragments/ui.js`: Pure UI updates (status, visibility, controls, compact mode).
- `fragments/handlers.js`: DOM event bindings and user interactions.
- `fragments/realtime.js`: Periodic status refresh and realtime listeners.
- `fragments/utils.js`: Helpers including `$`, `flushUiUpdates`, and API wait logic.

## Boot & API readiness

- `waitForSyncPlayAPI()` polls for `window.syncplay` (preload bridge) before continuing.
- Once available, `appState.apiReady = true` and status is set to "Ready".
- An initial `getStatus()` is attempted but failures are tolerated; the refresh loop will retry.

## UI flow

- First screen shows only Create Room and Join Room.
- After creating or joining, the app may prompt to select a local video. The initial screen intentionally does not expose an Open action.
- Seeking and playback controls become visible when either a local video is loaded or the room has a video (`hasLocalVideo || hasRoomWithVideo`).

## Controls & permissions

- Leader-only: Play/Pause, Seek, Skip Forward/Backward (guarded by `appState.room.isRoomLeader`).
- Always enabled: Volume Up/Down, Resync (title changes depending on leadership).
- `updateControlsVisibility()` toggles rows; `updateControlsState()` enables/disables elements.

## Realtime & refresh

- `startRefreshLoop()` polls `syncplay.getStatus()` every 500ms and updates:
  - elapsed/duration, play/pause icon, leader status, time display
  - visibility of controls when a video becomes available
- `attachRealtimeListeners()` wires remote state and members updates from preload IPC.

## Event binding

- `bindEventHandlers()` attaches click/input handlers. Missing optional elements (like `#open`) are guarded to avoid breaking other bindings.
- Use `flushUiUpdates()` before opening native dialogs to keep the UI responsive.

## Preload & types

- Renderer talks only to the preload API (`src/preload/index.ts`). See `common/types.ts` for the API shape.

## Guidelines

- Access privileged functionality through the preload API only.
- Avoid blocking the UI thread; delegate via IPC.
