import { waitForSyncPlayAPI } from "./fragments/utils.js";
import { appState } from "./fragments/state.js";
import {
  updateStatus,
  updateUIState,
  updateControlsVisibility,
} from "./fragments/ui.js";
import {
  attachRealtimeListeners,
  startRefreshLoop,
} from "./fragments/realtime.js";
import { bindEventHandlers } from "./fragments/handlers.js";

// Debug: Check if syncplay API is available
console.log("SyncPlay API available:", !!window.syncplay);
console.log("SyncPlay API methods:", Object.keys(window.syncplay || {}));

document.addEventListener("DOMContentLoaded", async () => {
  console.log("DOM loaded, waiting for SyncPlay API...");
  try {
    await waitForSyncPlayAPI();
    // Mark API ready as soon as the bridge is available. Initial status may still be warming up.
    appState.apiReady = true;
    updateStatus("Ready", "ready");
    updateControlsVisibility();
    console.log("Testing API methods...");
    try {
      const status = await window.syncplay.getStatus();
      console.log("Initial status:", status);
    } catch (e) {
      console.warn("Initial getStatus failed (will retry in refresh loop):", e);
    }

    // Initialize base UI
    updateControlsVisibility();
    updateUIState("initial");

    // Wire modules
    bindEventHandlers();
    attachRealtimeListeners();
    startRefreshLoop();
  } catch (error) {
    console.error("SyncPlay API not available:", error);
    updateStatus("API not available", "error");
  }
});
