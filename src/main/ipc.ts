import { dialog, ipcMain, app } from "electron";
import { nanoid } from "nanoid";
import { VlcService } from "./services/VlcService.js";
import { FirebaseSync } from "./services/FirebaseSync.js";
import { SyncEngine } from "./services/SyncEngine.js";
import type { SessionState } from "../../common/types.js";

console.log("Setting up IPC handlers...");

const vlc = new VlcService();
const sync = new FirebaseSync();
export const engine = new SyncEngine(vlc, sync);

// Initialize latency measurement for better synchronization
engine.initializeLatencyMeasurement().catch((error) => {
  console.warn("Failed to initialize latency measurement:", error);
});

console.log("Services initialized for IPC");

// Track last non-compact height to restore later
let lastNormalHeight: number | null = null;

ipcMain.handle("syncplay:chooseFile", async () => {
  try {
    console.log("IPC: chooseFile request received");
    const res = await dialog.showOpenDialog({ properties: ["openFile"] });
    console.log("File dialog result:", res);

    if (res.canceled || res.filePaths.length === 0) {
      const result = { ok: false, error: "No file selected" };
      console.log("IPC: chooseFile - no file selected");
      return result;
    }

    const file = res.filePaths[0];
    console.log("Selected file:", file);

    const media = await engine.openMedia(file); // open in VLC & calc fingerprint/duration
    if (!media) {
      const result = { ok: false, error: "Failed to open media" };
      console.log("IPC: chooseFile - failed to open media");
      return result;
    }

    const result = { ok: true, path: file, media };
    console.log("IPC: chooseFile success:", result);
    return result;
  } catch (error) {
    console.error("IPC: chooseFile error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

// Create a new room
ipcMain.handle("syncplay:createRoom", async () => {
  try {
    console.log("IPC: createRoom request received");
    const roomId = nanoid(6);
    console.log("IPC: Generated room ID:", roomId);

    await engine.joinSession(roomId, true); // true = isCreator
    console.log("IPC: Room created successfully, now prompting for video...");

    // Automatically prompt user to select a video file
    const fileRes = await dialog.showOpenDialog({
      properties: ["openFile"],
      title: "Select video for the room",
      filters: [
        {
          name: "Video files",
          extensions: [
            "mp4",
            "avi",
            "mkv",
            "mov",
            "wmv",
            "flv",
            "webm",
            "ogv",
            "m4v",
          ],
        },
        { name: "All files", extensions: ["*"] },
      ],
    });
    console.log("File dialog result:", fileRes);

    if (!fileRes.canceled && fileRes.filePaths.length > 0) {
      const filePath = fileRes.filePaths[0];
      console.log("IPC: User selected video file:", filePath);

      // Open the media file
      const media = await engine.openMedia(filePath);
      if (media) {
        console.log("IPC: Media loaded successfully:", media);

        // Reset video to start position without requiring leadership
        await vlc.seekMs(0);
        console.log("IPC: Video reset to start position");

        // Check current status and ensure video is paused
        const status = await vlc.status();
        console.log("IPC: Current video status after loading:", status);

        if (status.playing) {
          // Only pause if it's currently playing
          await engine.localPause();
          console.log("IPC: Video was playing, now paused");
        } else {
          console.log("IPC: Video is already paused");
        }

        // Set the room video info
        await sync.setMedia(media);
        console.log("IPC: Room video info set");

        const result = { ok: true, roomId, media };
        console.log("IPC: createRoom with video success");
        return result;
      } else {
        console.log("IPC: Failed to load media, but room created");
        const result = {
          ok: true,
          roomId,
          error: "Room created but failed to load video",
        };
        return result;
      }
    } else {
      console.log("IPC: No video selected, room created without video");
      const result = { ok: true, roomId };
      return result;
    }
  } catch (e: any) {
    const result = { ok: false, error: e?.message || "Failed to create room" };
    console.error("IPC: createRoom error:", result);
    return result;
  }
});

// Join an existing room
ipcMain.handle("syncplay:joinRoom", async (_e, sessionId: string) => {
  try {
    console.log("IPC: joinRoom request received, sessionId:", sessionId);

    if (!sessionId || !sessionId.trim()) {
      return { ok: false, error: "Room ID is required" };
    }

    const id = sessionId.trim();

    // Verify room exists before attempting to join
    const exists = await sync.roomExists(id);
    if (!exists) {
      console.log("IPC: Room does not exist:", id);
      return { ok: false, error: "Room not found" };
    }

    await engine.joinSession(id, false); // false = not creator
    console.log("IPC: joinRoom success, verifying membership");

    // Ensure membership is established before proceeding
    const joined = await sync.isJoined(id);
    if (!joined) {
      console.warn("IPC: Not listed as member after join attempt");
      return { ok: false, error: "Failed to join room" };
    }

    // After verifying join, get room video info
    const roomVideoInfo = await sync.getRoomVideoInfo(id);
    console.log("IPC: Room video info:", roomVideoInfo);
    console.log("IPC: joinRoom success, checking for auto video load");

    // If room has video info, automatically prompt user to load the matching video
    if (roomVideoInfo) {
      console.log(
        "IPC: Room has video, prompting user to load:",
        roomVideoInfo.name
      );

      // Prompt user to select the matching video file
      const fileRes = await dialog.showOpenDialog({
        properties: ["openFile"],
        title: `Load video for room: ${roomVideoInfo.name}`,
        message: `Please select the same video file used by the room: ${roomVideoInfo.name}`,
        filters: [
          {
            name: "Video files",
            extensions: [
              "mp4",
              "avi",
              "mkv",
              "mov",
              "wmv",
              "flv",
              "webm",
              "ogv",
              "m4v",
            ],
          },
          { name: "All files", extensions: ["*"] },
        ],
      });

      if (!fileRes.canceled && fileRes.filePaths.length > 0) {
        const filePath = fileRes.filePaths[0];
        console.log("IPC: User selected video file for room:", filePath);

        // Open the media file and get its info
        const media = await engine.openMedia(filePath);
        if (media) {
          console.log("IPC: Loaded video info:", media);
          console.log("IPC: Comparing with room video info:", roomVideoInfo);

          // Validate video matches room video (duration and fingerprint)
          const durationMatch =
            Math.abs(media.durationMs - roomVideoInfo.durationMs) < 1000; // Allow 1 second tolerance
          const fingerprintMatch = media.id === roomVideoInfo.id;

          console.log(
            "IPC: Duration match:",
            durationMatch,
            `(${media.durationMs}ms vs ${roomVideoInfo.durationMs}ms)`
          );
          console.log(
            "IPC: Fingerprint match:",
            fingerprintMatch,
            `(${media.id} vs ${roomVideoInfo.id})`
          );

          if (!durationMatch) {
            return {
              ok: true,
              roomVideoInfo,
              videoLoadResult: {
                ok: false,
                error: `Video duration mismatch. Expected: ${Math.round(
                  roomVideoInfo.durationMs / 1000
                )}s, Got: ${Math.round(media.durationMs / 1000)}s`,
                validationError: "duration",
              },
            };
          }

          if (!fingerprintMatch) {
            return {
              ok: true,
              roomVideoInfo,
              videoLoadResult: {
                ok: false,
                error:
                  "Video file doesn't match the room's video. Please select the exact same file.",
                validationError: "fingerprint",
              },
            };
          }

          // Reset video to start position and ensure it's paused (pause-first behavior)
          await vlc.seekMs(0);
          console.log("IPC: Ensuring video is paused after loading...");
          const status = await vlc.status();
          if (status.playing) {
            await vlc.pauseToggle();
            console.log("IPC: Video paused after loading");
          } else {
            console.log("IPC: Video was already paused");
          }

          console.log(
            "IPC: Video validation successful, media loaded and synced"
          );

          // Perform initial sync with room state after video is loaded
          console.log("IPC: Performing initial sync with room state...");
          await engine.performInitialSync();
          console.log("IPC: Initial sync completed");

          return {
            ok: true,
            roomVideoInfo,
            videoLoadResult: {
              ok: true,
              media,
              validated: true,
            },
          };
        } else {
          // Even if video loading failed, perform initial sync to get current room state
          console.log(
            "IPC: Video loading failed, but performing initial sync..."
          );
          await engine.performInitialSync();
          console.log(
            "IPC: Initial sync completed despite video loading failure"
          );

          return {
            ok: true,
            roomVideoInfo,
            videoLoadResult: {
              ok: false,
              error: "Failed to open selected video file",
            },
          };
        }
      } else {
        console.log("IPC: User cancelled video selection");
        // Even if video loading was cancelled, perform initial sync to get current room state
        console.log(
          "IPC: Video loading cancelled, but performing initial sync..."
        );
        await engine.performInitialSync();
        console.log(
          "IPC: Initial sync completed despite cancelled video loading"
        );

        return {
          ok: true,
          roomVideoInfo,
          videoLoadResult: {
            ok: false,
            error: "No file selected",
            cancelled: true,
          },
        };
      }
    }

    // Even if room has no video, perform initial sync in case there's existing state
    console.log("IPC: No video in room, but performing initial sync...");
    await engine.performInitialSync();
    console.log("IPC: Initial sync completed for room without video");

    const result = { ok: true, roomVideoInfo, joined: true };
    console.log("IPC: joinRoom success (no video in room)");
    return result;
  } catch (e: any) {
    const result = { ok: false, error: e?.message || "Failed to join room" };
    console.error("IPC: joinRoom error:", result);
    return result;
  }
});

// Legacy handler for backward compatibility
ipcMain.handle("syncplay:createOrJoin", async (_e, sessionId?: string) => {
  try {
    console.log("IPC: createOrJoin request received, sessionId:", sessionId);
    const id = (sessionId && sessionId.trim()) || nanoid(6);
    console.log("IPC: Using session ID:", id);

    await engine.joinSession(id, false); // false = not creator (legacy)
    const result = { ok: true };
    console.log("IPC: createOrJoin success");
    return result;
  } catch (e: any) {
    const result = { ok: false, error: e?.message || "Failed to join session" };
    console.error("IPC: createOrJoin error:", result);
    return result;
  }
});

// Set video info for the room (room creator only)
ipcMain.handle("syncplay:setRoomVideo", async (_e, mediaInfo: any) => {
  try {
    console.log("IPC: setRoomVideo request received, media:", mediaInfo);
    await sync.setMedia(mediaInfo);
    console.log("IPC: setRoomVideo completed");
    return { ok: true };
  } catch (error) {
    console.error("IPC: setRoomVideo error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

// Load and validate video for joined room
ipcMain.handle("syncplay:loadRoomVideo", async () => {
  try {
    console.log("IPC: loadRoomVideo request received");

    // Get current room's video info to validate against
    const currentSessionId = sync.getSessionId();
    if (!currentSessionId) {
      return { ok: false, error: "Not in a room" };
    }

    const roomVideoInfo = await sync.getRoomVideoInfo(currentSessionId);
    if (!roomVideoInfo) {
      return { ok: false, error: "Room has no video to match against" };
    }

    console.log("IPC: Room video info to match:", roomVideoInfo);

    // Prompt user to select a video file
    const fileRes = await dialog.showOpenDialog({
      properties: ["openFile"],
      title: `Select video file: ${roomVideoInfo.name}`,
      message: `Please select the same video file used by the room creator: ${roomVideoInfo.name}`,
      filters: [
        {
          name: "Video files",
          extensions: [
            "mp4",
            "avi",
            "mkv",
            "mov",
            "wmv",
            "flv",
            "webm",
            "ogv",
            "m4v",
          ],
        },
        { name: "All files", extensions: ["*"] },
      ],
    });

    if (fileRes.canceled || fileRes.filePaths.length === 0) {
      return { ok: false, error: "No file selected" };
    }

    const filePath = fileRes.filePaths[0];
    console.log("IPC: User selected video file:", filePath);

    // Open the media file and get its info
    const media = await engine.openMedia(filePath);
    if (!media) {
      return { ok: false, error: "Failed to open selected video file" };
    }

    console.log("IPC: Loaded video info:", media);
    console.log("IPC: Comparing with room video info:", roomVideoInfo);

    // Validate video matches room video (duration and fingerprint)
    const durationMatch =
      Math.abs(media.durationMs - roomVideoInfo.durationMs) < 1000; // Allow 1 second tolerance
    const fingerprintMatch = media.id === roomVideoInfo.id;

    console.log(
      "IPC: Duration match:",
      durationMatch,
      `(${media.durationMs}ms vs ${roomVideoInfo.durationMs}ms)`
    );
    console.log(
      "IPC: Fingerprint match:",
      fingerprintMatch,
      `(${media.id} vs ${roomVideoInfo.id})`
    );

    if (!durationMatch) {
      return {
        ok: false,
        error: `Video duration mismatch. Expected: ${Math.round(
          roomVideoInfo.durationMs / 1000
        )}s, Got: ${Math.round(media.durationMs / 1000)}s`,
        validationError: "duration",
      };
    }

    if (!fingerprintMatch) {
      return {
        ok: false,
        error:
          "Video file doesn't match the room's video. Please select the exact same file.",
        validationError: "fingerprint",
      };
    }

    // Reset video to start position and ensure it's paused (pause-first behavior)
    await vlc.seekMs(0);
    console.log("IPC: Ensuring video is paused after loading...");
    const status = await vlc.status();
    if (status.playing) {
      await vlc.pauseToggle();
      console.log("IPC: Video paused after loading");
    } else {
      console.log("IPC: Video was already paused");
    }

    console.log("IPC: Video validation successful, media loaded and synced");

    // Perform initial sync with room state after video is loaded
    console.log("IPC: Performing initial sync with room state...");
    await engine.performInitialSync();
    console.log("IPC: Initial sync completed");

    return {
      ok: true,
      media,
      validated: true,
      roomVideoInfo,
    };
  } catch (error) {
    console.error("IPC: loadRoomVideo error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

// Leave current room
ipcMain.handle("syncplay:leaveRoom", async () => {
  try {
    console.log("IPC: leaveRoom request received");
    await engine.leaveSession();
    // Clean up members listener if active
    if (membersUnsubscribe) {
      try {
        membersUnsubscribe();
      } catch (e) {
        console.warn("IPC: Error while unsubscribing members listener:", e);
      }
      membersUnsubscribe = null;
    }
    console.log("IPC: leaveRoom completed");
    return { ok: true };
  } catch (error) {
    console.error("IPC: leaveRoom error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

// Legacy leave handler for backward compatibility
ipcMain.handle("syncplay:leave", async () => {
  try {
    console.log("IPC: leave request received");
    await engine.leaveSession();
    console.log("IPC: leave completed");
  } catch (error) {
    console.error("IPC: leave error:", error);
    throw error;
  }
});

ipcMain.handle("syncplay:play", async () => {
  try {
    console.log("IPC: play request received");

    if (!engine.isRoomLeader()) {
      const error = new Error("Only room leader can control playback");
      console.error("IPC: play error:", error.message);
      throw error;
    }

    await engine.localPlay();
    console.log("IPC: play completed");
  } catch (error) {
    console.error("IPC: play error:", error);
    throw error;
  }
});
ipcMain.handle("syncplay:pause", async () => {
  try {
    console.log("IPC: pause request received");

    if (!engine.isRoomLeader()) {
      const error = new Error("Only room leader can control playback");
      console.error("IPC: pause error:", error.message);
      throw error;
    }

    await engine.localPause();
    console.log("IPC: pause completed");
  } catch (error) {
    console.error("IPC: pause error:", error);
    throw error;
  }
});
ipcMain.handle("syncplay:seekMs", async (_e, ms: number) => {
  try {
    console.log("IPC: seekMs request received, ms:", ms);

    if (!engine.isRoomLeader()) {
      const error = new Error("Only room leader can control playback");
      console.error("IPC: seekMs error:", error.message);
      throw error;
    }

    await engine.localSeek(ms);
    console.log("IPC: seekMs completed");
  } catch (error) {
    console.error("IPC: seekMs error:", error);
    throw error;
  }
});

// Skip forward handler
ipcMain.handle("syncplay:skipForward", async (_e, seconds: number = 10) => {
  try {
    console.log("IPC: skipForward request received, seconds:", seconds);

    if (!engine.isRoomLeader()) {
      const error = new Error("Only room leader can control playback");
      console.error("IPC: skipForward error:", error.message);
      throw error;
    }

    await engine.localSkipForward(seconds);
    console.log("IPC: skipForward completed");
  } catch (error) {
    console.error("IPC: skipForward error:", error);
    throw error;
  }
});

// Skip backward handler
ipcMain.handle("syncplay:skipBackward", async (_e, seconds: number = 10) => {
  try {
    console.log("IPC: skipBackward request received, seconds:", seconds);

    if (!engine.isRoomLeader()) {
      const error = new Error("Only room leader can control playback");
      console.error("IPC: skipBackward error:", error.message);
      throw error;
    }

    await engine.localSkipBackward(seconds);
    console.log("IPC: skipBackward completed");
  } catch (error) {
    console.error("IPC: skipBackward error:", error);
    throw error;
  }
});

// Volume up handler
ipcMain.handle("syncplay:volumeUp", async () => {
  try {
    console.log("IPC: volumeUp request received");
    await vlc.volumeUp();
    console.log("IPC: volumeUp completed");
  } catch (error) {
    console.error("IPC: volumeUp error:", error);
    throw error;
  }
});

// Volume down handler
ipcMain.handle("syncplay:volumeDown", async () => {
  try {
    console.log("IPC: volumeDown request received");
    await vlc.volumeDown();
    console.log("IPC: volumeDown completed");
  } catch (error) {
    console.error("IPC: volumeDown error:", error);
    throw error;
  }
});

// Set volume handler
ipcMain.handle("syncplay:setVolume", async (_e, volume: number) => {
  try {
    console.log("IPC: setVolume request received, volume:", volume);
    await vlc.setVolume(volume);
    console.log("IPC: setVolume completed");
  } catch (error) {
    console.error("IPC: setVolume error:", error);
    throw error;
  }
});

// Resync handler
ipcMain.handle("syncplay:resync", async () => {
  try {
    console.log("IPC: resync request received");
    await engine.resync();
    console.log("IPC: resync completed");
    return { ok: true };
  } catch (error) {
    console.error("IPC: resync error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

ipcMain.handle("syncplay:status", async () => {
  try {
    // Only log status requests occasionally to avoid spam
    if (Math.random() < 0.005) {
      // ~0.5% of the time
      console.log("IPC: status request received");
    }
    const s = await vlc.status();
    const result = {
      ok: true,
      positionMs: s.positionMs,
      playing: s.playing,
      durationMs: s.durationMs,
      isRoomLeader: engine.isRoomLeader(),
    };
    return result;
  } catch (error) {
    console.error("IPC: status error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

// Check if current user is room leader
ipcMain.handle("syncplay:isRoomLeader", async () => {
  try {
    console.log("IPC: isRoomLeader request received");
    const isLeader = engine.isRoomLeader();
    console.log("IPC: isRoomLeader result:", isLeader);
    return { ok: true, isRoomLeader: isLeader };
  } catch (error) {
    console.error("IPC: isRoomLeader error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

ipcMain.handle("syncplay:close", async () => {
  try {
    console.log("IPC: close request received");
    app.quit();
    console.log("IPC: close completed");
  } catch (error) {
    console.error("IPC: close error:", error);
    throw error;
  }
});

// Resize/toggle compact mode
ipcMain.handle("syncplay:setCompactMode", async (_e, enabled: boolean) => {
  try {
    const w = await import("./windows.js");
    const win = w?.getMainWindow?.() || w?.createMainWindow?.();
    if (!win) {
      return { ok: false, error: "No window" };
    }
    // Base width remains fixed due to resizable: false
    const [width, height] = win.getSize();
    const compactHeight = 140; // show only title + controls

    // Remember last normal height before entering compact
    if (enabled) {
      if (!lastNormalHeight || height > compactHeight) {
        lastNormalHeight = height;
      }
    }

    const targetHeight = enabled ? compactHeight : lastNormalHeight || 400;

    // Temporarily enable resizable to force size change, then restore
    const wasResizable = win.isResizable();
    if (!wasResizable) win.setResizable(true);
    win.setSize(width, targetHeight);
    if (!wasResizable) win.setResizable(false);
    return { ok: true };
  } catch (error) {
    console.error("IPC: setCompactMode error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

// When Firebase receives new remote state, apply sync commands AND forward to renderer(s)
sync.onRemote(async (state: SessionState) => {
  try {
    console.log("IPC: Processing remote state:", state);

    // First, apply the remote state to the sync engine (this was being skipped!)
    // This is critical for actual VLC synchronization
    console.log("IPC: Applying remote state to sync engine...");
    await (engine as any).applyRemote(state);
    console.log("IPC: Remote state applied to sync engine successfully");

    // Then forward to renderer for UI updates
    console.log("IPC: Forwarding remote state to renderer...");
    const w = await import("./windows.js");
    const win = w?.getMainWindow?.() || w?.createMainWindow?.();
    if (win) {
      win.webContents.send("syncplay:remoteState", state);
      console.log("IPC: Remote state forwarded to renderer");
    } else {
      console.warn("IPC: No window available to send remote state");
    }
  } catch (error) {
    console.error("IPC: Error processing remote state:", error);
  }
});

// Set up room members listener
let membersUnsubscribe: (() => void) | null = null;

// Helper function to setup member listening
function setupMembersListener() {
  // Clean up existing listener
  if (membersUnsubscribe) {
    membersUnsubscribe();
    membersUnsubscribe = null;
  }

  // Set up new listener
  membersUnsubscribe = sync.onMembersChanged(async (members) => {
    try {
      console.log("IPC: Members changed, forwarding to renderer:", members);
      const w = await import("./windows.js");
      const win = w?.getMainWindow?.() || w?.createMainWindow?.();
      if (win) {
        const roomInfo = sync.getRoomInfo();
        win.webContents.send("syncplay:membersChanged", {
          members,
          leadId: roomInfo?.leadId,
        });
        console.log("IPC: Members change forwarded to renderer");
      } else {
        console.warn("IPC: No window available to send member changes");
      }
    } catch (error) {
      console.error("IPC: Error processing member changes:", error);
    }
  });
}

// Setup members listener when joining a session
ipcMain.handle("syncplay:setupMembersListener", async () => {
  try {
    console.log("IPC: setupMembersListener request received");
    setupMembersListener();
    return { ok: true };
  } catch (error) {
    console.error("IPC: setupMembersListener error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

// Enhanced synchronization configuration handlers
ipcMain.handle("syncplay:setDelayedSync", async (_e, enabled: boolean) => {
  try {
    console.log("IPC: setDelayedSync request received:", enabled);
    engine.setDelayedSyncEnabled(enabled);
    console.log("IPC: setDelayedSync completed");
    return { ok: true };
  } catch (error) {
    console.error("IPC: setDelayedSync error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

ipcMain.handle("syncplay:getDelayedSync", async () => {
  try {
    console.log("IPC: getDelayedSync request received");
    const enabled = engine.isDelayedSyncEnabled();
    console.log("IPC: getDelayedSync result:", enabled);
    return { ok: true, enabled };
  } catch (error) {
    console.error("IPC: getDelayedSync error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

ipcMain.handle("syncplay:measureLatency", async () => {
  try {
    console.log("IPC: measureLatency request received");
    const latency = await sync.measureLatency();
    console.log("IPC: measureLatency result:", latency);
    return { ok: true, latency };
  } catch (error) {
    console.error("IPC: measureLatency error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

ipcMain.handle("syncplay:getLatencyStats", async () => {
  try {
    console.log("IPC: getLatencyStats request received");
    const estimated = sync.getEstimatedLatency();
    const lastWrite = sync.getLastWriteLatency();
    console.log("IPC: getLatencyStats result:", { estimated, lastWrite });
    return { ok: true, estimated, lastWrite };
  } catch (error) {
    console.error("IPC: getLatencyStats error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});

// Get room members
ipcMain.handle("syncplay:getRoomMembers", async () => {
  try {
    console.log("IPC: getRoomMembers request received");
    const members = await sync.getRoomMembers();
    const roomInfo = sync.getRoomInfo();
    return {
      ok: true,
      members,
      leadId: roomInfo?.leadId,
    };
  } catch (error) {
    console.error("IPC: getRoomMembers error:", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
});
