import { $, showButtonFeedback, flushUiUpdates } from "./utils.js";
import { appState, resetState } from "./state.js";
import {
  updateControlsState,
  updateControlsVisibility,
  updateMembersList,
  updatePlayPauseButton,
  updateUIState,
  updateStatus,
} from "./ui.js";

export function bindEventHandlers() {
  const sessionInput = $("#session");

  $("#createRoom").onclick = async () => {
    try {
      console.log("Create Room button clicked");
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }

      updateUIState("joining");
      await flushUiUpdates();
      const result = await window.syncplay.createRoom();
      console.log("Create room result:", result);

      if (!result.ok) {
        updateStatus(`Failed to create room: ${result.error}`, "error");
        updateUIState("initial");
        return;
      }

      appState.room.currentSessionId = result.roomId;
      appState.room.isRoomCreator = true;
      appState.room.isRoomLeader = true;

      if (result.media) {
        appState.media.hasLocalVideo = true;
        appState.media.hasRoomWithVideo = true;
        updateControlsVisibility();
        updateStatus(`Room ${result.roomId}`, "success");
      } else {
        updateStatus(`Room ${result.roomId}`, "success");
      }

      updateUIState("inRoom");

      try {
        await window.syncplay.setupMembersListener();
        const initial = await window.syncplay.getRoomMembers();
        if (initial.ok) {
          updateMembersList(initial.members, initial.leadId);
        }
        const membersSection = $("#membersSection");
        if (membersSection) {
          membersSection.classList.remove("hidden");
        }
      } catch (error) {
        console.error("Failed to setup members listener:", error);
      }

      showButtonFeedback("#createRoom");
    } catch (e) {
      console.error("Create room error:", e);
      updateStatus(`Failed to create room: ${e.message || e}`, "error");
      updateUIState("initial");
    }
  };

  $("#join").onclick = async () => {
    try {
      console.log("Join button clicked");
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      const sessionId = sessionInput.value.trim();
      if (!sessionId) {
        updateStatus("Please enter a Room ID", "error");
        return;
      }

      console.log("Attempting to join session:", sessionId);
      updateUIState("joining");

      await flushUiUpdates();
      const result = await window.syncplay.joinRoom(sessionId);
      console.log("Join result:", result);

      if (!result.ok) {
        updateStatus(`Join failed: ${result.error}`, "error");
        updateUIState("initial");
        return;
      } else {
        appState.room.currentSessionId = sessionId;
        appState.room.isRoomCreator = false;
        appState.room.isRoomLeader = false;
        appState.room.roomVideoInfo = result.roomVideoInfo;

        if (result.videoLoadResult) {
          if (result.videoLoadResult.ok && result.videoLoadResult.validated) {
            appState.media.hasLocalVideo = true;
            updateControlsVisibility();
            updateStatus("Joined", "success");
          } else if (result.videoLoadResult.cancelled) {
            updateStatus("Joined", "normal");
          } else {
            let errorMessage =
              result.videoLoadResult.error || "Failed to load video";
            if (result.videoLoadResult.validationError === "duration") {
              errorMessage =
                errorMessage +
                ". Please try again with the exact same video file.";
            } else if (
              result.videoLoadResult.validationError === "fingerprint"
            ) {
              errorMessage = errorMessage;
            }
            updateStatus("Joined - " + errorMessage, "error");
          }
        } else {
          updateStatus("Joined", "success");
        }

        updateUIState("inRoom");

        try {
          await window.syncplay.setupMembersListener();
          const initial = await window.syncplay.getRoomMembers();
          if (initial.ok) {
            updateMembersList(initial.members, initial.leadId);
          }
          const membersSection = $("#membersSection");
          if (membersSection) {
            membersSection.classList.remove("hidden");
          }
        } catch (error) {
          console.error("Failed to setup members listener:", error);
        }

        if (result.roomVideoInfo) {
          appState.media.hasRoomWithVideo = true;
          updateControlsVisibility();
        }

        updateControlsState();
      }
      showButtonFeedback("#join");
    } catch (e) {
      console.error("Join error:", e);
      updateStatus(`Join failed: ${e.message || e}`, "error");
      updateUIState("initial");
    }
  };

  const openBtn = $("#open");
  if (openBtn)
    openBtn.onclick = async () => {
      try {
        console.log("Open button clicked");
        if (!appState.apiReady || !window.syncplay) {
          throw new Error("SyncPlay API not available");
        }
        const res = await window.syncplay.chooseFile();
        console.log("Open file result:", res);
        if (!res.ok) {
          updateStatus(`Open failed: ${res.error}`, "error");
        } else {
          appState.media.hasLocalVideo = true;
          updateControlsVisibility();
          if (appState.room.isRoomCreator && appState.room.currentSessionId) {
            try {
              await window.syncplay.setRoomVideo(res.media);
            } catch (e) {
              console.error("Failed to share video info:", e);
              updateStatus(
                "Video opened but failed to share with room",
                "error"
              );
            }
          }
        }
        showButtonFeedback("#open");
      } catch (e) {
        console.error("Open error:", e);
        updateStatus(`Open failed: ${e.message || e}`, "error");
      }
    };

  $("#playPause").onclick = async () => {
    try {
      console.log(
        "Play/Pause toggle clicked, current state:",
        appState.media.isPlaying
      );
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      if (!appState.room.isRoomLeader) {
        updateStatus("Only room leader can control playback", "error");
        return;
      }
      if (appState.media.isPlaying) {
        await window.syncplay.pause();
      } else {
        await window.syncplay.play();
      }
      showButtonFeedback("#playPause");
    } catch (e) {
      console.error("Play/Pause toggle error:", e);
      updateStatus(`Play/Pause failed: ${e.message || e}`, "error");
    }
  };

  $("#skipForward").onclick = async () => {
    try {
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      if (!appState.room.isRoomLeader) {
        updateStatus("Only room leader can control playback", "error");
        return;
      }
      await window.syncplay.skipForward(10);
      showButtonFeedback("#skipForward");
    } catch (e) {
      console.error("Skip forward error:", e);
      updateStatus(`Skip forward failed: ${e.message || e}`, "error");
    }
  };

  $("#skipBackward").onclick = async () => {
    try {
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      if (!appState.room.isRoomLeader) {
        updateStatus("Only room leader can control playback", "error");
        return;
      }
      await window.syncplay.skipBackward(10);
      showButtonFeedback("#skipBackward");
    } catch (e) {
      console.error("Skip backward error:", e);
      updateStatus(`Skip backward failed: ${e.message || e}`, "error");
    }
  };

  $("#volumeUp").onclick = async () => {
    try {
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      await window.syncplay.volumeUp();
      showButtonFeedback("#volumeUp");
    } catch (e) {
      console.error("Volume up error:", e);
      updateStatus(`Volume up failed: ${e.message || e}`, "error");
    }
  };

  $("#volumeDown").onclick = async () => {
    try {
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      await window.syncplay.volumeDown();
      showButtonFeedback("#volumeDown");
    } catch (e) {
      console.error("Volume down error:", e);
      updateStatus(`Volume down failed: ${e.message || e}`, "error");
    }
  };

  $("#resync").onclick = async () => {
    try {
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      const result = await window.syncplay.resync();
      if (!(result && result.ok)) {
        throw new Error(result?.error || "Resync failed");
      }
      showButtonFeedback("#resync");
    } catch (e) {
      console.error("Resync error:", e);
      updateStatus(`Resync failed: ${e.message || e}`, "error");
    }
  };

  const seek = $("#seek");
  seek.oninput = () => {
    try {
      const duration = appState.durationMs;
      if (!duration) return;
      if (!appState.apiReady || !window.syncplay) {
        console.error("SyncPlay API not available for seek");
        return;
      }
      if (!appState.room.isRoomLeader) {
        updateStatus("Only room leader can control playback", "error");
        return;
      }
      const ms = Math.floor((Number(seek.value) / 1000) * duration);
      window.syncplay.seekMs(ms);
    } catch (e) {
      console.error("Seek error:", e);
    }
  };

  $("#copyRoomId").onclick = async () => {
    try {
      if (appState.room.currentSessionId) {
        await navigator.clipboard.writeText(appState.room.currentSessionId);
        showButtonFeedback("#copyRoomId");
      }
    } catch (e) {
      console.error("Copy error:", e);
      updateStatus("Failed to copy Room ID", "error");
    }
  };

  $("#loadVideo").onclick = async () => {
    try {
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      if (!appState.room.roomVideoInfo) {
        updateStatus("No room video info available", "error");
        return;
      }
      const result = await window.syncplay.loadRoomVideo();
      if (!result.ok) {
        let errorMessage = result.error || "Failed to load video";
        if (result.validationError === "duration") {
          errorMessage =
            errorMessage + ". Please select the exact same video file.";
        } else if (result.validationError === "fingerprint") {
          errorMessage = errorMessage;
        }
        updateStatus(errorMessage, "error");
        return;
      }
      appState.media.hasLocalVideo = true;
      updateControlsVisibility();
      updateUIState("inRoom");
      updateStatus("Video loaded", "success");
      showButtonFeedback("#loadVideo");
    } catch (e) {
      console.error("Load video error:", e);
      updateStatus(`Load video failed: ${e.message || e}`, "error");
    }
  };

  $("#leaveRoom").onclick = async () => {
    try {
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      await window.syncplay.leaveRoom();
      resetState();
      updateControlsVisibility();
      updateUIState("initial");
      updatePlayPauseButton();
      const membersSection = $("#membersSection");
      if (membersSection) {
        membersSection.classList.add("hidden");
      }
      showButtonFeedback("#leaveRoom");
    } catch (e) {
      console.error("Leave room error:", e);
      updateStatus(`Leave failed: ${e.message || e}`, "error");
    }
  };

  $("#close").onclick = async () => {
    try {
      if (!appState.apiReady || !window.syncplay) {
        throw new Error("SyncPlay API not available");
      }
      resetState();
      updateControlsVisibility();
      updateUIState("initial");
      updatePlayPauseButton();
      await window.syncplay.close();
    } catch (e) {
      console.error("Close error:", e);
      updateStatus(`Close failed: ${e.message || e}`, "error");
    }
  };

  $("#compactToggle").onclick = async () => {
    try {
      if (!appState.apiReady || !window.syncplay) return;
      appState.compactMode = !appState.compactMode;
      const { applyCompactMode } = await import("./ui.js");
      applyCompactMode();
      await window.syncplay.setCompactMode(appState.compactMode);
      const icon = document.querySelector("#compactToggle i");
      if (icon) {
        icon.className = appState.compactMode
          ? "ph ph-arrows-out"
          : "ph ph-arrows-in";
      }
    } catch (e) {
      console.error("Compact toggle error:", e);
    }
  };
}
