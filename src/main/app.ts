import "dotenv/config";
import { app } from "electron";
import { createMainWindow } from "./windows.js";
import "./ipc.js";
import path from "path";
import { fileURLToPath } from "url";

// Check if this is a second instance for testing
const isSecondInstance = process.argv.includes("--second-instance");
const instanceId = isSecondInstance ? "instance-2" : "instance-1";

// Set unique user data directory for each instance
if (isSecondInstance) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const userDataPath = path.join(__dirname, "../../userData-instance-2");
  // Set user data directory before app is ready
  if (!app.isReady()) {
    app.setPath("userData", userDataPath);
  }
  console.log("Running as second instance with user data:", userDataPath);
}

console.log("SyncPlay starting up...");
console.log("Instance ID:", instanceId);
console.log("Working directory:", process.cwd());
console.log("User data directory:", app.getPath("userData"));
console.log("Node version:", process.version);
console.log("Electron version:", process.versions.electron);

app
  .whenReady()
  .then(() => {
    console.log("Electron app ready, creating main window...");
    createMainWindow(instanceId);
  })
  .catch((error) => {
    console.error("Failed to start app:", error);
    process.exit(1);
  });

app.on("window-all-closed", () => {
  console.log("All windows closed");
  if (process.platform !== "darwin") {
    console.log("Quitting app (non-macOS)");
    app.quit();
  }
});

app.on("activate", () => {
  console.log("App activated, creating window...");
  createMainWindow(instanceId);
});

app.on("before-quit", async () => {
  console.log("App is about to quit");
  // Ensure we leave any active session before quitting
  try {
    const { engine } = await import("./ipc.js");
    if (engine) {
      await engine.leaveSession();
      console.log("Left session during app quit");
    }
  } catch (error) {
    console.error("Error leaving session during quit:", error);
  }
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled promise rejection:", reason);
  console.error("Promise:", promise);
});
