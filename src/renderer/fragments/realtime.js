import { $, flushUiUpdates } from "./utils.js";
import { appState } from "./state.js";
import {
  updateControlsState,
  updateControlsVisibility,
  updateMembersList,
  updatePlayPauseButton,
  updateTimeDisplay,
  showMembersSectionIfAny,
  updateStatus,
} from "./ui.js";

export function attachRealtimeListeners() {
  window.syncplay.onRemoteState((state) => {
    try {
      console.log("Remote state update:", state);
      if (
        state &&
        (state.playing !== undefined || state.positionMs !== undefined)
      ) {
        if (!appState.media.hasRoomWithVideo) {
          appState.media.hasRoomWithVideo = true;
          updateControlsVisibility();
          if (appState.room.currentSessionId) {
            showMembersSectionIfAny();
          }
        }
      }
    } catch (e) {
      console.error("Remote state handler error:", e);
    }
  });

  window.syncplay.onMembersChanged((data) => {
    try {
      console.log("Members changed:", data);
      updateMembersList(data.members, data.leadId);
      if (data.members && Object.keys(data.members).length > 0) {
        showMembersSectionIfAny();
      }
    } catch (e) {
      console.error("Members changed handler error:", e);
    }
  });
}

export function startRefreshLoop() {
  async function refresh() {
    try {
      if (!appState.apiReady || !window.syncplay) {
        console.error("SyncPlay API not available in refresh");
        updateStatus("API not ready...", "error");
        setTimeout(refresh, 1000);
        return;
      }
      const s = await window.syncplay.getStatus();
      if (s.ok) {
        appState.durationMs = s.durationMs;
        const seek = $("#seek");
        const duration = appState.durationMs;
        const pct = duration
          ? Math.min(1000, Math.floor((s.positionMs / duration) * 1000))
          : 0;
        seek.value = String(pct);

        if (s.playing !== appState.media.isPlaying) {
          appState.media.isPlaying = s.playing;
          updatePlayPauseButton();
        }

        if (
          s.isRoomLeader !== undefined &&
          s.isRoomLeader !== appState.room.isRoomLeader
        ) {
          appState.room.isRoomLeader = s.isRoomLeader;
          updateControlsState();
        }

        updateTimeDisplay(s.positionMs, duration);

        const hasActiveMedia = duration > 0;
        if (hasActiveMedia !== appState.media.hasRoomWithVideo) {
          appState.media.hasRoomWithVideo = hasActiveMedia;
          updateControlsVisibility();
          if (hasActiveMedia && appState.room.currentSessionId) {
            showMembersSectionIfAny();
          }
        }
      } else {
        updateStatus("Status unavailable", "error");
      }
    } catch (e) {
      console.error("Refresh error:", e);
      updateStatus("Connection error", "error");
    }
    setTimeout(refresh, 500);
  }

  refresh();
}
