import { BrowserWindow } from "electron";
import { fileURLToPath, pathToFileURL } from "url";
import path from "path";

let win: BrowserWindow | null = null;

export function createMainWindow(instanceId: string = "instance-1") {
  if (win) return win;

  // Position windows differently for each instance
  const isSecondInstance = instanceId === "instance-2";
  const windowOptions = {
    width: 400,
    height: 400,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    webPreferences: {
      preload: path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        "../preload/index.js"
      ),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    // Position second instance offset from first
    ...(isSecondInstance && {
      x: 450, // Offset horizontally
      y: 50, // Offset vertically
      title: "SyncPlay - Instance 2",
    }),
    ...(!isSecondInstance && {
      title: "SyncPlay - Instance 1",
    }),
  };

  win = new BrowserWindow(windowOptions);

  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadURL(
      pathToFileURL(path.resolve("src/renderer/index.html")).toString()
    );
  }

  win.on("closed", async () => {
    // Ensure we leave any active session before closing
    try {
      const { engine } = await import("./ipc.js");
      if (engine) {
        await engine.leaveSession();
        console.log("Left session during window close");
      }
    } catch (error) {
      console.error("Error leaving session during window close:", error);
    }
    win = null;
  });
  return win;
}

export function getMainWindow() {
  return win;
}
