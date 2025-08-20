import type { SessionState, MediaInfo } from "../../../common/types.js";
import type { VlcService } from "./VlcService.js";
import type { FirebaseSync } from "./FirebaseSync.js";

const DEAD_BAND_MS = 400;
const HEARTBEAT_PLAYING_MS = 2000;
const HEARTBEAT_PAUSED_MS = 10000;
const PERIODIC_SYNC_MS = 60000; // 1 minute

// Sync timing configuration
const LEADER_DELAY_MS = 100; // Default delay for better sync
const MIN_DELAY_MS = 50; // Minimum delay for fast networks
const MAX_DELAY_MS = 500; // Maximum delay for slow networks
const PROCESSING_BUFFER_MS = 50; // Extra buffer for processing time

export class SyncEngine {
  private vlc: VlcService;
  private net: FirebaseSync;
  private lastBroadcast?: SessionState;
  private hb?: NodeJS.Timeout;
  private periodicSync?: NodeJS.Timeout;
  private enableDelayedSync = true; // Enable improved sync timing
  private recentActionStates: { seq: number; timestamp: number }[] = []; // Track recent action states

  constructor(vlc: VlcService, net: FirebaseSync) {
    console.log("Initializing SyncEngine...");
    this.vlc = vlc;
    this.net = net;
    // Note: onRemote callback is now handled in IPC layer to chain with UI updates
    console.log("SyncEngine initialized");
  }

  // Utility methods for improved synchronization
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private calculateOptimalDelay(
    actionType: "action" | "heartbeat" | "periodic" = "action"
  ): number {
    // Only use delay for user action events, not maintenance updates
    if (!this.enableDelayedSync || actionType !== "action") {
      return 0;
    }

    const estimatedLatency = this.net.getEstimatedLatency();
    const baseDelay = Math.max(
      MIN_DELAY_MS,
      Math.min(MAX_DELAY_MS, estimatedLatency + PROCESSING_BUFFER_MS)
    );

    console.log(
      `Calculated sync delay: ${baseDelay}ms for ${actionType} (based on latency: ${estimatedLatency}ms)`
    );
    return baseDelay;
  }

  private trackActionState(seq: number) {
    const now = Date.now();
    this.recentActionStates.push({ seq, timestamp: now });

    // Keep only recent states (last 10 seconds)
    this.recentActionStates = this.recentActionStates.filter(
      (state) => now - state.timestamp < 10000
    );
  }

  private isRecentActionState(seq: number): boolean {
    const now = Date.now();
    return this.recentActionStates.some(
      (state) => state.seq === seq && now - state.timestamp < 5000 // Within 5 seconds
    );
  }

  async openMedia(filePath: string): Promise<MediaInfo | null> {
    try {
      console.log("Opening media in SyncEngine:", filePath);
      await this.vlc.open(filePath);
      const st = await this.vlc.status();
      console.log("VLC status after opening:", st);

      console.log("Generating media fingerprint...");
      const media: MediaInfo = {
        id: await import("../util/fingerprint.js").then((m) =>
          m.fingerprintFile(filePath, st.durationMs)
        ),
        name: filePath.split(/[\\/]/).pop() ?? "media",
        durationMs: st.durationMs,
      };
      console.log("📺 Media info created:", media);

      await this.net.setMedia(media);
      console.log("Media opened and synced successfully");
      return media;
    } catch (error) {
      console.error("Failed to open media:", error);
      return null;
    }
  }

  async joinSession(id: string, isCreator = false) {
    try {
      console.log("SyncEngine joining session:", id, "as creator:", isCreator);
      await this.net.join(id, undefined, isCreator);
      console.log("Starting heartbeat...");
      this.startHeartbeat();

      // Start periodic sync if we're the room leader
      if (this.net.isRoomLeader()) {
        console.log("Starting periodic sync (room leader)...");
        this.startPeriodicSync();
      }

      console.log("Session joined successfully");
    } catch (error) {
      console.error("Failed to join session:", error);
      throw error;
    }
  }

  // Method to perform initial sync when joining a room with existing state
  async performInitialSync() {
    try {
      console.log("Performing initial sync with room state...");

      if (this.net.isRoomLeader()) {
        console.log("Room leader doesn't need initial sync");
        return;
      }

      // Ensure video is paused before syncing (pause-first behavior)
      console.log("Ensuring video is paused before initial sync...");
      const currentStatus = await this.vlc.status();
      if (currentStatus.playing) {
        await this.vlc.pauseToggle();
        console.log("Video paused before initial sync");
      } else {
        console.log("Video was already paused");
      }

      // Get the current room state
      const currentState = await this.net.getLatestRoomState();

      if (currentState) {
        console.log("Found existing room state for initial sync:");
        console.log(
          `- Leader is ${currentState.playing ? "PLAYING" : "PAUSED"} at ${
            currentState.positionMs
          }ms`
        );

        // Apply position and other state first
        await this.applyRemotePosition(currentState);

        // Keep video paused regardless of leader's current state
        // Followers will only start playing when leader sends a new play command
        if (currentState.playing) {
          console.log(
            "Leader is playing - but keeping participant video paused until leader sends new play command"
          );
        } else {
          console.log("Leader is paused - keeping participant video paused");
        }
        // Video remains paused from above - followers wait for explicit play command

        console.log("Initial sync completed successfully");
      } else {
        console.log("No existing room state found, keeping video paused");
      }
    } catch (error) {
      console.error("Failed to perform initial sync:", error);
      // Don't throw error as this is not critical for basic functionality
    }
  }

  // Helper method to apply position and other state without play/pause
  private async applyRemotePosition(remote: SessionState) {
    try {
      const s = await this.vlc.status();
      const now = Date.now();
      let targetNowMs = remote.positionMs;

      // Calculate target position using same logic as applyRemote
      if (remote.scheduledStartTime) {
        const timeUntilScheduled = remote.scheduledStartTime - now;
        if (timeUntilScheduled > 0) {
          await this.sleep(timeUntilScheduled);
          targetNowMs = remote.positionMs;
        } else {
          const elapsedSinceScheduled = now - remote.scheduledStartTime;
          targetNowMs =
            remote.positionMs +
            (remote.playing ? elapsedSinceScheduled * remote.rate : 0);
        }
      } else {
        const elapsed = Math.max(0, now - remote.updatedAt);
        const networkCompensation =
          (remote.networkLatency || 0) + (remote.publishLatency || 0);
        const totalDelay = elapsed + networkCompensation;
        targetNowMs =
          remote.positionMs + (remote.playing ? totalDelay * remote.rate : 0);
      }

      const drift = targetNowMs - s.positionMs;
      const DEAD_BAND_MS = 400;

      // Apply position correction if needed
      if (Math.abs(drift) > DEAD_BAND_MS) {
        const seekTarget = Math.max(0, Math.floor(targetNowMs));
        console.log(
          `Syncing position: drift ${drift}ms -> seeking to ${seekTarget}ms`
        );
        await this.vlc.seekMs(seekTarget);
      } else {
        console.log(`Position in sync: drift ${drift}ms within tolerance`);
      }
    } catch (error) {
      console.error("Failed to apply remote position:", error);
    }
  }

  async leaveSession() {
    try {
      console.log("SyncEngine leaving session...");
      console.log("Stopping heartbeat...");
      clearInterval(this.hb as any);
      console.log("Stopping periodic sync...");
      clearInterval(this.periodicSync as any);
      await this.net.leave();
      console.log("Session left successfully");
    } catch (error) {
      console.error("Failed to leave session:", error);
      throw error;
    }
  }

  // local actions -> broadcast (only if room leader)
  async localPlay() {
    try {
      console.log("SyncEngine local play triggered");

      if (!this.net.isRoomLeader()) {
        console.log("Only room leader can control playback");
        throw new Error("Only room leader can control playback");
      }

      const publishStartTime = Date.now();
      const delay = this.calculateOptimalDelay("action");

      if (delay > 0) {
        console.log(
          `Using delayed sync execution (${delay}ms delay) for play action`
        );

        // Get current position before play command
        const currentStatus = await this.vlc.status();

        // Publish state first with scheduled timing
        const scheduledStartTime = Date.now() + delay;
        const stateWritePromise = this.net.writeState(
          {
            playing: true,
            positionMs: currentStatus.positionMs,
            rate: currentStatus.rate,
            scheduledStartTime: scheduledStartTime,
          },
          publishStartTime,
          "action"
        );

        // Execute play command after delay
        const executePromise = this.sleep(delay).then(async () => {
          console.log("Executing delayed play command");
          await this.vlc.play();
        });

        // Wait for both to complete
        await Promise.all([stateWritePromise, executePromise]);

        // Track this action state to prevent pullback
        this.trackActionState(this.net.getSeq());

        console.log("Delayed play execution completed");
      } else {
        // Fallback to immediate execution
        console.log("Using immediate sync execution for play action");
        await this.vlc.play();
        const s = await this.vlc.status();
        await this.net.writeState(
          {
            playing: true,
            positionMs: s.positionMs,
            rate: s.rate,
          },
          publishStartTime,
          "action"
        );

        // Track this action state to prevent pullback
        this.trackActionState(this.net.getSeq());
      }

      this.lastBroadcast = undefined;
      console.log("Local play broadcast successfully");
    } catch (error) {
      console.error("Failed to execute local play:", error);
      throw error;
    }
  }

  async localPause() {
    try {
      console.log("SyncEngine local pause triggered");

      if (!this.net.isRoomLeader()) {
        console.log("Only room leader can control playback");
        throw new Error("Only room leader can control playback");
      }

      const publishStartTime = Date.now();
      const delay = this.calculateOptimalDelay("action");

      if (delay > 0) {
        console.log(
          `Using delayed sync execution (${delay}ms delay) for pause action`
        );

        // Get current position before pause command
        const currentStatus = await this.vlc.status();

        // Publish state first with scheduled timing
        const scheduledStartTime = Date.now() + delay;
        const stateWritePromise = this.net.writeState(
          {
            playing: false,
            positionMs: currentStatus.positionMs,
            rate: currentStatus.rate,
            scheduledStartTime: scheduledStartTime,
          },
          publishStartTime,
          "action"
        );

        // Execute pause command after delay
        const executePromise = this.sleep(delay).then(async () => {
          console.log("Executing delayed pause command");
          await this.vlc.pauseToggle();
        });

        // Wait for both to complete
        await Promise.all([stateWritePromise, executePromise]);

        // Track this action state to prevent pullback
        this.trackActionState(this.net.getSeq());

        console.log("Delayed pause execution completed");
      } else {
        // Fallback to immediate execution
        console.log("Using immediate sync execution for pause action");
        await this.vlc.pauseToggle();
        const s = await this.vlc.status();
        await this.net.writeState(
          {
            playing: false,
            positionMs: s.positionMs,
            rate: s.rate,
          },
          publishStartTime,
          "action"
        );

        // Track this action state to prevent pullback
        this.trackActionState(this.net.getSeq());
      }

      this.lastBroadcast = undefined;
      console.log("Local pause broadcast successfully");
    } catch (error) {
      console.error("Failed to execute local pause:", error);
      throw error;
    }
  }

  async localSeek(ms: number) {
    try {
      console.log("SyncEngine local seek triggered to:", ms, "ms");

      if (!this.net.isRoomLeader()) {
        console.log("Only room leader can control playback");
        throw new Error("Only room leader can control playback");
      }

      const publishStartTime = Date.now();
      const delay = this.calculateOptimalDelay("action");

      if (delay > 0) {
        console.log(
          `Using delayed sync execution (${delay}ms delay) for seek action`
        );

        // Get current playing state before seek command
        const currentStatus = await this.vlc.status();

        // Publish state first with scheduled timing
        const scheduledStartTime = Date.now() + delay;
        const stateWritePromise = this.net.writeState(
          {
            playing: currentStatus.playing,
            positionMs: ms, // Target position
            rate: currentStatus.rate,
            scheduledStartTime: scheduledStartTime,
          },
          publishStartTime,
          "action"
        );

        // Execute seek command after delay
        const executePromise = this.sleep(delay).then(async () => {
          console.log("Executing delayed seek command");
          await this.vlc.seekMs(ms);
        });

        // Wait for both to complete
        await Promise.all([stateWritePromise, executePromise]);

        // Track this action state to prevent pullback
        this.trackActionState(this.net.getSeq());

        console.log("Delayed seek execution completed");
      } else {
        // Fallback to immediate execution
        console.log("Using immediate sync execution for seek action");
        await this.vlc.seekMs(ms);
        const s = await this.vlc.status();
        await this.net.writeState(
          {
            playing: s.playing,
            positionMs: s.positionMs,
            rate: s.rate,
          },
          publishStartTime,
          "action"
        );

        // Track this action state to prevent pullback
        this.trackActionState(this.net.getSeq());
      }

      this.lastBroadcast = undefined;
      console.log("Local seek broadcast successfully");
    } catch (error) {
      console.error("Failed to execute local seek:", error);
      throw error;
    }
  }

  private startHeartbeat() {
    console.log("Starting heartbeat system...");
    clearInterval(this.hb as any);
    this.hb = setInterval(async () => {
      try {
        const s = await this.vlc.status();
        const period = s.playing ? HEARTBEAT_PLAYING_MS : HEARTBEAT_PAUSED_MS;
        console.log(
          `Heartbeat: ${s.playing ? "playing" : "paused"}, next in ${period}ms`
        );
        // only heartbeat when playing and we're the room leader
        if (s.playing && this.net.isRoomLeader()) {
          console.log("Sending heartbeat state update (room leader)...");
          await this.net.writeState(
            {
              playing: s.playing,
              positionMs: s.positionMs,
              rate: s.rate,
            },
            undefined,
            "heartbeat"
          );
        }
        clearInterval(this.hb as any);
        this.hb = setInterval(() => this.startHeartbeat(), period);
      } catch (error) {
        console.error("Heartbeat error:", error);
      }
    }, HEARTBEAT_PLAYING_MS);
  }

  private startPeriodicSync() {
    console.log("Starting periodic sync system...");
    clearInterval(this.periodicSync as any);
    this.periodicSync = setInterval(async () => {
      try {
        // Only sync if we're still the room leader
        if (!this.net.isRoomLeader()) {
          console.log("No longer room leader, stopping periodic sync");
          clearInterval(this.periodicSync as any);
          return;
        }

        console.log("Periodic sync: Broadcasting current state...");
        const s = await this.vlc.status();
        await this.net.writeState(
          {
            playing: s.playing,
            positionMs: s.positionMs,
            rate: s.rate,
          },
          undefined,
          "periodic"
        );
        console.log("Periodic sync completed");
      } catch (error) {
        console.error("Periodic sync error:", error);
      }
    }, PERIODIC_SYNC_MS);
  }

  // Check if current user is room leader
  isRoomLeader(): boolean {
    return this.net.isRoomLeader();
  }

  // Resync method for participants to manually sync with leader's data
  async resync() {
    try {
      console.log("SyncEngine resync triggered by participant");

      if (this.net.isRoomLeader()) {
        console.log(
          "Room leader doesn't need to resync, broadcasting current state instead"
        );
        // If leader calls resync, just broadcast current state
        const s = await this.vlc.status();
        await this.net.writeState(
          {
            playing: s.playing,
            positionMs: s.positionMs,
            rate: s.rate,
          },
          undefined,
          "action"
        );
        console.log("Leader state broadcasted for resync");
        return;
      }

      // For participants, request fresh sync from the Firebase backend
      console.log("Requesting fresh sync data from room leader...");
      const latestState = await this.net.getLatestRoomState();

      if (latestState) {
        console.log("Applying latest room state for resync:", latestState);
        await this.applyRemote(latestState);
        console.log("Resync completed successfully");
      } else {
        console.log("No room state available for resync");
        throw new Error("No room state available for resync");
      }
    } catch (error) {
      console.error("Failed to resync:", error);
      throw error;
    }
  }

  // Skip forward/backward methods for leader-controlled seeking
  async localSkipForward(seconds: number = 10) {
    try {
      console.log(`SyncEngine local skip forward triggered (${seconds}s)`);

      if (!this.net.isRoomLeader()) {
        console.log("Only room leader can control playback");
        throw new Error("Only room leader can control playback");
      }

      // Get current position and calculate target
      const currentStatus = await this.vlc.status();
      const targetMs = Math.min(
        currentStatus.durationMs,
        currentStatus.positionMs + seconds * 1000
      );

      await this.localSeek(targetMs);
      console.log(`Local skip forward completed to ${targetMs}ms`);
    } catch (error) {
      console.error("Failed to execute local skip forward:", error);
      throw error;
    }
  }

  async localSkipBackward(seconds: number = 10) {
    try {
      console.log(`SyncEngine local skip backward triggered (${seconds}s)`);

      if (!this.net.isRoomLeader()) {
        console.log("Only room leader can control playback");
        throw new Error("Only room leader can control playback");
      }

      // Get current position and calculate target
      const currentStatus = await this.vlc.status();
      const targetMs = Math.max(0, currentStatus.positionMs - seconds * 1000);

      await this.localSeek(targetMs);
      console.log(`Local skip backward completed to ${targetMs}ms`);
    } catch (error) {
      console.error("Failed to execute local skip backward:", error);
      throw error;
    }
  }

  // Configuration methods for sync behavior
  setDelayedSyncEnabled(enabled: boolean) {
    this.enableDelayedSync = enabled;
    console.log(`Delayed sync ${enabled ? "enabled" : "disabled"}`);
  }

  isDelayedSyncEnabled(): boolean {
    return this.enableDelayedSync;
  }

  // Initialize latency measurement
  async initializeLatencyMeasurement() {
    try {
      console.log("Initializing latency measurement...");
      await this.net.measureLatency();
      console.log("Latency measurement initialized");
    } catch (error) {
      console.warn("Failed to initialize latency measurement:", error);
    }
  }

  async applyRemote(remote: SessionState) {
    try {
      console.log("Applying remote state:", remote);

      if (remote.origin === this.net.getClientId()) {
        // If this is the leader's own recent action state, don't apply drift correction
        if (
          this.net.isRoomLeader() &&
          remote.actionType === "action" &&
          this.isRecentActionState(remote.seq)
        ) {
          console.log(
            "Ignoring leader's own recent action state to prevent pullback"
          );
          return;
        }
        // For heartbeat and periodic updates from self, just ignore completely
        if (
          remote.actionType === "heartbeat" ||
          remote.actionType === "periodic"
        ) {
          console.log("Ignoring self-originated maintenance update");
          return;
        }
        console.log("Ignoring self-originated state update");
        return; // ignore self
      }

      const s = await this.vlc.status();
      console.log("Current local status:", s);

      const now = Date.now();
      let targetNowMs = remote.positionMs;

      // Enhanced timing calculation with new latency information
      if (remote.scheduledStartTime) {
        // Use coordinated timing if available
        const timeUntilScheduled = remote.scheduledStartTime - now;
        if (timeUntilScheduled > 0) {
          console.log(
            `Waiting ${timeUntilScheduled}ms for scheduled sync execution`
          );
          await this.sleep(timeUntilScheduled);
          // After waiting, the target position is exactly what was scheduled
          targetNowMs = remote.positionMs;
        } else {
          // Calculate current position based on scheduled time
          const elapsedSinceScheduled = now - remote.scheduledStartTime;
          targetNowMs =
            remote.positionMs +
            (remote.playing ? elapsedSinceScheduled * remote.rate : 0);
        }
      } else {
        // Traditional timing calculation with enhanced latency compensation
        const elapsed = Math.max(0, now - remote.updatedAt);
        const networkCompensation =
          (remote.networkLatency || 0) + (remote.publishLatency || 0);
        const totalDelay = elapsed + networkCompensation;

        targetNowMs =
          remote.positionMs + (remote.playing ? totalDelay * remote.rate : 0);

        console.log(
          `Enhanced timing: elapsed=${elapsed}ms, network=${remote.networkLatency}ms, ` +
            `publish=${remote.publishLatency}ms, total_delay=${totalDelay}ms`
        );
      }

      const drift = targetNowMs - s.positionMs;
      console.log(
        `Time calculation: now=${now}, target=${targetNowMs}ms, current=${s.positionMs}ms, drift=${drift}ms`
      );

      // Handle scheduled execution for coordinated state changes
      if (remote.scheduledStartTime && remote.scheduledStartTime > now) {
        console.log("Coordinated sync execution - applying at scheduled time");
        // For scheduled execution, be more aggressive about sync
        const reducedDeadBand = DEAD_BAND_MS / 2; // Tighter tolerance for scheduled sync

        // reconcile play/pause
        if (remote.playing !== s.playing) {
          console.log(
            `Play/pause state mismatch: remote=${remote.playing}, local=${s.playing}. Toggling...`
          );
          await this.vlc.pauseToggle();
        }

        // correct drift with tighter tolerance
        if (Math.abs(drift) > reducedDeadBand) {
          const seekTarget = Math.max(0, Math.floor(targetNowMs));
          console.log(
            `Drift ${drift}ms > reduced dead band ${reducedDeadBand}ms. Seeking to ${seekTarget}ms`
          );
          await this.vlc.seekMs(seekTarget);
        }
      } else {
        // Normal execution path - adjust behavior based on action type
        const isMaintenanceUpdate =
          remote.actionType === "heartbeat" || remote.actionType === "periodic";
        const deadBandThreshold = isMaintenanceUpdate
          ? DEAD_BAND_MS * 2
          : DEAD_BAND_MS; // More lenient for maintenance updates

        // reconcile play/pause (only for action events or significant mismatch)
        if (remote.playing !== s.playing) {
          if (!isMaintenanceUpdate) {
            console.log(
              `Play/pause state mismatch: remote=${remote.playing}, local=${s.playing}. Toggling...`
            );
            await this.vlc.pauseToggle();
          } else {
            console.log(
              `Play/pause mismatch in maintenance update (${remote.actionType}), ignoring to prevent flutter`
            );
          }
        }

        // correct drift with action-type-appropriate tolerance
        if (Math.abs(drift) > deadBandThreshold) {
          if (!isMaintenanceUpdate) {
            const seekTarget = Math.max(0, Math.floor(targetNowMs));
            console.log(
              `Drift ${drift}ms > dead band ${deadBandThreshold}ms for ${
                remote.actionType || "action"
              }. Seeking to ${seekTarget}ms`
            );
            await this.vlc.seekMs(seekTarget);
          } else {
            console.log(
              `Drift ${drift}ms > maintenance dead band ${deadBandThreshold}ms, but ignoring ${remote.actionType} update to prevent jitter`
            );
          }
        } else {
          console.log(
            `Drift ${drift}ms within dead band ${deadBandThreshold}ms for ${
              remote.actionType || "action"
            }, no seek needed`
          );
        }
      }

      console.log("Remote state applied successfully");
    } catch (error) {
      console.error("Failed to apply remote state:", error);
    }
  }
}
