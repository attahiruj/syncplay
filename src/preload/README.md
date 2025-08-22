# Preload

Exposes a safe, typed API to the renderer via `contextBridge`.

## Files

- `index.ts`: Registers APIs consumed by the renderer.

## Notes

- Keep Node/Electron privileged code here and in main.
- Renderer should call these APIs; do not use Node/Electron directly in renderer.
