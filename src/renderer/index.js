const $ = (q) => document.querySelector(q);
const fmt = (ms) => new Date(ms).toISOString().substring(11, 19);

// Debug: Check if syncplay API is available
console.log("SyncPlay API available:", !!window.syncplay);
console.log("SyncPlay API methods:", Object.keys(window.syncplay || {}));

// Wait for API to be available
function waitForSyncPlayAPI() {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const maxAttempts = 100; // 10 seconds total

    const checkAPI = () => {
      attempts++;
      if (window.syncplay) {
        console.log(
          "SyncPlay API is now available after",
          attempts,
          "attempts!"
        );
        resolve();
      } else {
        console.log("Waiting for SyncPlay API... attempt", attempts);
        if (attempts >= maxAttempts) {
          reject(
            new Error(
              "Timeout waiting for SyncPlay API after " + attempts + " attempts"
            )
          );
        } else {
          setTimeout(checkAPI, 100);
        }
      }
    };

    checkAPI();
  });
}

// Wait for DOM to be ready and API to be available
document.addEventListener("DOMContentLoaded", async () => {
  console.log("DOM loaded, waiting for SyncPlay API...");

  try {
    await waitForSyncPlayAPI();

    // Test basic API availability
    console.log("Testing API methods...");
    const status = await window.syncplay.getStatus();
    console.log("Initial status:", status);

    // Enable buttons now that API is available
    enableButtons();
  } catch (error) {
    console.error("SyncPlay API not available:", error);
    updateStatus("API not available", "error");
  }
});

// Compact mode support
let compactMode = false;
function applyCompactMode() {
  const container = document.querySelector(".container");
  const createSection = document.querySelector("#createSection");
  const joinSection = document.querySelector("#joinSection");
  const roomInfo = document.querySelector("#roomInfo");
  const loadVideoSection = document.querySelector("#loadVideoSection");
  const membersSection = document.querySelector("#membersSection");
  const statusLabel = document.querySelector("#label");
  const seekRow = document.querySelector(".seek-row");
  const controlRow = document.querySelector(".control-row");

  if (compactMode) {
    // Hide non-control sections
    createSection?.classList.add("hidden");
    joinSection?.classList.add("hidden");
    roomInfo?.classList.add("hidden");
    loadVideoSection?.classList.add("hidden");
    membersSection?.classList.add("hidden");
    statusLabel?.classList.add("hidden");

    // Show only control rows
    seekRow?.classList.remove("hidden");
    controlRow?.classList.remove("hidden");
  } else {
    // Restore state-driven UI
    updateUIState(mediaState.currentSessionId ? "inRoom" : "initial");
    updateControlsVisibility();
    const status = document.querySelector("#label");
    status?.classList.remove("hidden");
  }
}

// Global variable to track if API is ready
let apiReady = false;

// Track media and room state
let mediaState = {
  hasLocalVideo: false,
  hasRoomWithVideo: false,
  currentSessionId: null,
  isRoomCreator: false,
  roomVideoInfo: null,
  isPlaying: false,
  isRoomLeader: false,
};

function enableButtons() {
  apiReady = true;
  console.log("Buttons enabled - SyncPlay API is ready!");
  updateStatus("Ready", "ready");
  // Ensure controls are hidden initially
  updateControlsVisibility();
}

function updateStatus(message, type = "normal") {
  const label = $("#label span");
  const indicator = $(".status-indicator");

  if (label) {
    label.textContent = message;
  }

  if (indicator) {
    indicator.className = "status-indicator";
    if (type === "error") {
      indicator.style.background = "#ef4444";
    } else if (type === "success") {
      indicator.style.background = "#10b981";
    } else if (type === "synced") {
      indicator.style.background = "#3b82f6";
    } else {
      indicator.style.background = "#10b981";
    }
  }
}

function showButtonFeedback(buttonId) {
  const button = $(buttonId);
  if (button) {
    const originalTransform = button.style.transform;
    button.style.transform = "scale(0.95)";
    setTimeout(() => {
      button.style.transform = originalTransform;
    }, 150);
  }
}

// Ensure DOM paints before potentially blocking operations (e.g., native file dialogs)
async function flushUiUpdates() {
  await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function updateControlsVisibility() {
  const seekRow = $(".seek-row");
  const controlRow = $(".control-row");
  const shouldShow = mediaState.hasLocalVideo || mediaState.hasRoomWithVideo;

  if (shouldShow) {
    seekRow.classList.remove("hidden");
    controlRow.classList.remove("hidden");
    console.log(
      "Media controls shown - hasLocalVideo:",
      mediaState.hasLocalVideo,
      "hasRoomWithVideo:",
      mediaState.hasRoomWithVideo
    );
  } else {
    seekRow.classList.add("hidden");
    controlRow.classList.add("hidden");
    console.log("Media controls hidden - no active video");
  }

  // Enable/disable controls based on room leadership
  updateControlsState();
}

function updateControlsState() {
  const playPauseBtn = $("#playPause");
  const seekSlider = $("#seek");
  const skipForwardBtn = $("#skipForward");
  const skipBackwardBtn = $("#skipBackward");

  // Only room leader can control playback for these controls
  const canControl = mediaState.isRoomLeader;

  const leaderOnlyControls = [playPauseBtn, skipForwardBtn, skipBackwardBtn];

  leaderOnlyControls.forEach((button) => {
    if (button) {
      button.disabled = !canControl;
      if (!canControl) {
        button.title = "Only room leader can control playback";
        button.classList.add("disabled");
      } else {
        button.title = "";
        button.classList.remove("disabled");
      }
    }
  });

  if (seekSlider) {
    seekSlider.disabled = !canControl;
    if (!canControl) {
      seekSlider.title = "Only room leader can control playback";
      seekSlider.classList.add("disabled");
    } else {
      seekSlider.title = "";
      seekSlider.classList.remove("disabled");
    }
  }

  // Volume controls and resync are available to everyone
  const volumeUpBtn = $("#volumeUp");
  const volumeDownBtn = $("#volumeDown");
  const resyncBtn = $("#resync");

  [volumeUpBtn, volumeDownBtn, resyncBtn].forEach((button) => {
    if (button) {
      button.disabled = false;
      button.classList.remove("disabled");
    }
  });

  // Special handling for resync button - show different tooltip based on role
  if (resyncBtn) {
    if (canControl) {
      resyncBtn.title = "Broadcast current state to participants";
    } else {
      resyncBtn.title = "Resync with room leader";
    }
  }
}

function resetMediaState() {
  mediaState.hasLocalVideo = false;
  mediaState.hasRoomWithVideo = false;
  mediaState.currentSessionId = null;
  mediaState.isRoomCreator = false;
  mediaState.roomVideoInfo = null;
  mediaState.isPlaying = false;
  mediaState.isRoomLeader = false;
  updateControlsVisibility();
  updateUIState("initial");
  updatePlayPauseButton();
  clearMembersList();

  // Hide members section when leaving/resetting
  const membersSection = $("#membersSection");
  if (membersSection) {
    membersSection.classList.add("hidden");
  }
}

// Members management functions
function updateMembersList(members, leadId) {
  const membersList = $("#membersList");
  const memberCount = $("#memberCount");

  if (!members) {
    membersList.innerHTML = "";
    memberCount.textContent = "0";
    return;
  }

  const memberEntries = Object.entries(members);
  memberCount.textContent = memberEntries.length.toString();

  // Sort members: leader first, then by join time
  memberEntries.sort(([uidA, memberA], [uidB, memberB]) => {
    if (uidA === leadId) return -1;
    if (uidB === leadId) return 1;
    return memberA.joinedAt - memberB.joinedAt;
  });

  membersList.innerHTML = memberEntries
    .map(([uid, member]) => {
      const isLeader = uid === leadId;
      const leaderIcon = isLeader
        ? '<i class="ph ph-crown leader-icon"></i>'
        : "";

      return `
        <div class="member-item">
          <div class="member-info">
            <span class="member-name">${member.name}</span>
            ${leaderIcon}
          </div>
        </div>
      `;
    })
    .join("");

  console.log("Members list updated:", memberEntries.length, "members");
}

function clearMembersList() {
  const membersList = $("#membersList");
  const memberCount = $("#memberCount");
  membersList.innerHTML = "";
  memberCount.textContent = "0";
}

async function setupMembersListener() {
  try {
    console.log("Setting up members listener...");
    await window.syncplay.setupMembersListener();

    // Get initial members list
    const result = await window.syncplay.getRoomMembers();
    if (result.ok) {
      updateMembersList(result.members, result.leadId);
    }

    console.log("Members listener setup complete");
  } catch (error) {
    console.error("Failed to setup members listener:", error);
  }
}

function updatePlayPauseButton() {
  const button = $("#playPause");
  const icon = button?.querySelector("i");

  if (icon) {
    if (mediaState.isPlaying) {
      icon.className = "ph ph-pause";
    } else {
      icon.className = "ph ph-play";
    }
  }
}

function updateUIState(state) {
  const createSection = $("#createSection");
  const joinSection = $("#joinSection");
  const roomInfo = $("#roomInfo");
  const loadVideoSection = $("#loadVideoSection");
  const roomIdDisplay = $("#roomIdDisplay");
  const loadVideoText = $("#loadVideoText");
  const createRoomButton = $("#createRoom");
  const openButton = $("#open");

  // Hide all sections first
  createSection.classList.add("hidden");
  joinSection.classList.add("hidden");
  roomInfo.classList.add("hidden");
  loadVideoSection.classList.add("hidden");

  switch (state) {
    case "initial":
      createSection.classList.remove("hidden");
      joinSection.classList.remove("hidden");
      // Ensure both buttons visible in initial state
      if (createRoomButton) createRoomButton.classList.remove("hidden");
      if (openButton) openButton.classList.remove("hidden");
      break;
    case "joining":
      // Hide both join and create sections while we are in the process of entering a room
      createSection.classList.add("hidden");
      joinSection.classList.add("hidden");
      break;
    case "inRoom":
      roomInfo.classList.remove("hidden");
      if (mediaState.currentSessionId) {
        roomIdDisplay.textContent = mediaState.currentSessionId;
      }

      // Show load video section if we're not the room creator and don't have local video
      // and the room has video info (indicating room creator has video)
      if (
        !mediaState.isRoomCreator &&
        !mediaState.hasLocalVideo &&
        mediaState.roomVideoInfo
      ) {
        loadVideoSection.classList.remove("hidden");
        loadVideoText.textContent = `Load video: ${mediaState.roomVideoInfo.name}`;
        console.log(
          "Showing load video section for:",
          mediaState.roomVideoInfo.name
        );
      }

      // While in a room, hide the join UI
      joinSection.classList.add("hidden");

      // Keep the Open button available but hide Create Room button for everyone in-room
      createSection.classList.remove("hidden");
      if (createRoomButton) createRoomButton.classList.add("hidden");
      if (openButton) openButton.classList.remove("hidden");
      break;
  }
}

const session = $("#session");

// Initialize control visibility on page load
updateControlsVisibility();
updateUIState("initial");

// Create Room Handler
$("#createRoom").onclick = async () => {
  try {
    console.log("Create Room button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    // Immediately hide join/create UI while creating
    updateUIState("joining");

    // Create room with no sessionId (will generate one)
    await flushUiUpdates();
    const result = await window.syncplay.createRoom();
    console.log("Create room result:", result);

    if (!result.ok) {
      updateStatus(`Failed to create room: ${result.error}`, "error");
      // Restore initial UI on failure
      updateUIState("initial");
      return;
    }

    // Update state
    mediaState.currentSessionId = result.roomId;
    mediaState.isRoomCreator = true;
    mediaState.isRoomLeader = true; // Room creator is always the leader

    // Check if video was loaded automatically
    if (result.media) {
      console.log("Video loaded automatically:", result.media);
      mediaState.hasLocalVideo = true;
      mediaState.hasRoomWithVideo = true;
      updateControlsVisibility();
      updateStatus(`Room ${result.roomId}`, "success");
    } else {
      updateStatus(`Room ${result.roomId}`, "success");
      // If there was an error loading video but room was created
      if (result.error) {
        setTimeout(() => {}, 2000);
      }
    }

    updateUIState("inRoom");

    // Setup members listener for real-time updates
    await setupMembersListener();

    // Show members section when creating room
    const membersSection = $("#membersSection");
    if (membersSection) {
      membersSection.classList.remove("hidden");
    }

    showButtonFeedback("#createRoom");
  } catch (e) {
    console.error("Create room error:", e);
    updateStatus(`Failed to create room: ${e.message || e}`, "error");
    // Restore initial UI on failure
    updateUIState("initial");
  }
};

// Join Room Handler
$("#join").onclick = async () => {
  try {
    console.log("Join button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }
    const sessionId = session.value.trim();
    if (!sessionId) {
      updateStatus("Please enter a Room ID", "error");
      return;
    }

    console.log("Attempting to join session:", sessionId);

    // Immediately hide join/create UI while joining
    updateUIState("joining");

    await flushUiUpdates();
    const result = await window.syncplay.joinRoom(sessionId);
    console.log("Join result:", result);

    if (!result.ok) {
      updateStatus(`Join failed: ${result.error}`, "error");
      // Restore initial UI on failure
      updateUIState("initial");
      return;
    } else {
      // Store session info
      mediaState.currentSessionId = sessionId;
      mediaState.isRoomCreator = false;
      mediaState.isRoomLeader = false; // Joiners are not leaders initially
      mediaState.roomVideoInfo = result.roomVideoInfo;

      // Handle automatic video loading result
      if (result.videoLoadResult) {
        console.log(
          "Processing automatic video load result:",
          result.videoLoadResult
        );

        if (result.videoLoadResult.ok && result.videoLoadResult.validated) {
          // Video was successfully loaded and validated
          mediaState.hasLocalVideo = true;
          updateControlsVisibility();
          updateStatus("Joined", "success");
        } else if (result.videoLoadResult.cancelled) {
          // User cancelled video selection
          updateStatus("Joined", "normal");
        } else {
          // Video loading failed - but we still joined the room successfully
          let errorMessage =
            result.videoLoadResult.error || "Failed to load video";

          // Provide specific feedback based on validation error type
          if (result.videoLoadResult.validationError === "duration") {
            errorMessage =
              errorMessage +
              ". Please try again with the exact same video file.";
          } else if (result.videoLoadResult.validationError === "fingerprint") {
            errorMessage = errorMessage;
          }

          updateStatus("Joined - " + errorMessage, "error");
        }
      } else {
        // Room joined successfully, no video in room
        updateStatus("Joined", "success");
      }

      updateUIState("inRoom");

      // Setup members listener for real-time updates
      await setupMembersListener();

      // Show members section when joining room
      const membersSection = $("#membersSection");
      if (membersSection) {
        membersSection.classList.remove("hidden");
      }

      // If room has video, make sure we show controls for participants too
      if (result.roomVideoInfo) {
        mediaState.hasRoomWithVideo = true;
        updateControlsVisibility();
        console.log("Participant joining room with video, showing controls");
      }

      // Update control states to reflect participant role (disabled for non-leaders)
      updateControlsState();

      // If room has video info but loading failed/cancelled, show load video section
      if (
        result.roomVideoInfo &&
        (!result.videoLoadResult || !result.videoLoadResult.ok)
      ) {
        console.log(
          "Showing load video section since automatic loading didn't succeed"
        );
        // The updateUIState will handle showing the load video section
      }
    }
    showButtonFeedback("#join");
  } catch (e) {
    console.error("Join error:", e);
    updateStatus(`Join failed: ${e.message || e}`, "error");
    // Restore initial UI on failure
    updateUIState("initial");
  }
};
$("#open").onclick = async () => {
  try {
    console.log("Open button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    const res = await window.syncplay.chooseFile();
    console.log("Open file result:", res);

    if (!res.ok) {
      updateStatus(`Open failed: ${res.error}`, "error");
    } else {
      // Update media state and show controls
      mediaState.hasLocalVideo = true;
      updateControlsVisibility();

      // If we're the room creator and in a room, share the video info
      if (mediaState.isRoomCreator && mediaState.currentSessionId) {
        try {
          await window.syncplay.setRoomVideo(res.media);
        } catch (e) {
          console.error("Failed to share video info:", e);
          updateStatus("Video opened but failed to share with room", "error");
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
      mediaState.isPlaying
    );
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    if (!mediaState.isRoomLeader) {
      updateStatus("Only room leader can control playback", "error");
      return;
    }

    if (mediaState.isPlaying) {
      await window.syncplay.pause();
      console.log("Pause command sent successfully");
    } else {
      await window.syncplay.play();
      console.log("Play command sent successfully");
    }

    showButtonFeedback("#playPause");
  } catch (e) {
    console.error("Play/Pause toggle error:", e);
    updateStatus(`Play/Pause failed: ${e.message || e}`, "error");
  }
};

// Skip Forward Handler
$("#skipForward").onclick = async () => {
  try {
    console.log("Skip Forward button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    if (!mediaState.isRoomLeader) {
      updateStatus("Only room leader can control playback", "error");
      return;
    }

    await window.syncplay.skipForward(10); // Skip 10 seconds forward
    console.log("Skip forward command sent successfully");

    showButtonFeedback("#skipForward");
  } catch (e) {
    console.error("Skip forward error:", e);
    updateStatus(`Skip forward failed: ${e.message || e}`, "error");
  }
};

// Skip Backward Handler
$("#skipBackward").onclick = async () => {
  try {
    console.log("Skip Backward button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    if (!mediaState.isRoomLeader) {
      updateStatus("Only room leader can control playback", "error");
      return;
    }

    await window.syncplay.skipBackward(10); // Skip 10 seconds backward
    console.log("Skip backward command sent successfully");

    showButtonFeedback("#skipBackward");
  } catch (e) {
    console.error("Skip backward error:", e);
    updateStatus(`Skip backward failed: ${e.message || e}`, "error");
  }
};

// Volume Up Handler
$("#volumeUp").onclick = async () => {
  try {
    console.log("Volume Up button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    await window.syncplay.volumeUp();
    console.log("Volume up command sent successfully");

    showButtonFeedback("#volumeUp");
  } catch (e) {
    console.error("Volume up error:", e);
    updateStatus(`Volume up failed: ${e.message || e}`, "error");
  }
};

// Volume Down Handler
$("#volumeDown").onclick = async () => {
  try {
    console.log("Volume Down button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    await window.syncplay.volumeDown();
    console.log("Volume down command sent successfully");

    showButtonFeedback("#volumeDown");
  } catch (e) {
    console.error("Volume down error:", e);
    updateStatus(`Volume down failed: ${e.message || e}`, "error");
  }
};

// Resync Handler
$("#resync").onclick = async () => {
  try {
    console.log("Resync button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    if (mediaState.isRoomLeader) {
    } else {
    }

    const result = await window.syncplay.resync();
    console.log("Resync command sent successfully", result);

    if (result && result.ok) {
      if (mediaState.isRoomLeader) {
      } else {
      }
    } else {
      throw new Error(result?.error || "Resync failed");
    }

    showButtonFeedback("#resync");
  } catch (e) {
    console.error("Resync error:", e);
    updateStatus(`Resync failed: ${e.message || e}`, "error");
  }
};

const seek = $("#seek");
let duration = 0;

seek.oninput = () => {
  try {
    if (!duration) return;
    if (!apiReady || !window.syncplay) {
      console.error("SyncPlay API not available for seek");
      return;
    }

    if (!mediaState.isRoomLeader) {
      updateStatus("Only room leader can control playback", "error");
      return;
    }

    const ms = Math.floor((Number(seek.value) / 1000) * duration);
    console.log("Seeking to:", ms, "ms");
    window.syncplay.seekMs(ms);
  } catch (e) {
    console.error("Seek error:", e);
  }
};

async function refresh() {
  try {
    if (!apiReady || !window.syncplay) {
      console.error("SyncPlay API not available in refresh");
      updateStatus("API not ready...", "error");
      setTimeout(refresh, 1000); // Retry less frequently
      return;
    }
    const s = await window.syncplay.getStatus();
    if (s.ok) {
      duration = s.durationMs;
      const pct = duration
        ? Math.min(1000, Math.floor((s.positionMs / duration) * 1000))
        : 0;
      seek.value = String(pct);

      // Update playing state and button if it changed
      if (s.playing !== mediaState.isPlaying) {
        mediaState.isPlaying = s.playing;
        updatePlayPauseButton();
      }

      // Update room leadership status if it changed
      if (
        s.isRoomLeader !== undefined &&
        s.isRoomLeader !== mediaState.isRoomLeader
      ) {
        mediaState.isRoomLeader = s.isRoomLeader;
        updateControlsState();
        console.log("Room leadership status changed:", s.isRoomLeader);
      }

      // Update time display
      updateTimeDisplay(s.positionMs, duration);

      // Check if there's active media in the room (duration > 0 means media is loaded)
      const hasActiveMedia = duration > 0;
      if (hasActiveMedia !== mediaState.hasRoomWithVideo) {
        mediaState.hasRoomWithVideo = hasActiveMedia;
        updateControlsVisibility();

        // If we're in a room and there's active media, show members section
        if (hasActiveMedia && mediaState.currentSessionId) {
          const membersSection = $("#membersSection");
          if (membersSection) {
            membersSection.classList.remove("hidden");
          }
        }
      }

      // Status updates removed - time display and controls show the state
    } else {
      updateStatus("Status unavailable", "error");
    }
  } catch (e) {
    console.error("Refresh error:", e);
    updateStatus("Connection error", "error");
  }
  setTimeout(refresh, 500);
}

function updateTimeDisplay(currentMs, totalMs) {
  const currentTimeElement = $("#currentTime");
  const totalTimeElement = $("#totalTime");

  if (currentTimeElement) {
    currentTimeElement.textContent = fmt(currentMs);
  }

  if (totalTimeElement) {
    totalTimeElement.textContent = fmt(totalMs);
  }
}
refresh();

window.syncplay.onRemoteState((state) => {
  try {
    console.log("Remote state update:", state);

    // Check if remote state indicates active media (someone else has media playing/paused)
    // This handles the case where we join a room that already has media active
    if (
      state &&
      (state.playing !== undefined || state.positionMs !== undefined)
    ) {
      if (!mediaState.hasRoomWithVideo) {
        console.log("Remote state indicates active media in room");
        mediaState.hasRoomWithVideo = true;
        updateControlsVisibility();

        // Show members section when we detect active media via remote state
        if (mediaState.currentSessionId) {
          const membersSection = $("#membersSection");
          if (membersSection) {
            membersSection.classList.remove("hidden");
          }
        }
      }
    }

    // Remote state received - no need to show status update
  } catch (e) {
    console.error("Remote state handler error:", e);
  }
});

// Listen for member changes
window.syncplay.onMembersChanged((data) => {
  try {
    console.log("Members changed:", data);
    updateMembersList(data.members, data.leadId);

    // Ensure members section is visible when we have members
    if (data.members && Object.keys(data.members).length > 0) {
      const membersSection = $("#membersSection");
      if (membersSection) {
        membersSection.classList.remove("hidden");
      }
    }
  } catch (e) {
    console.error("Members changed handler error:", e);
  }
});

// Copy Room ID Handler
$("#copyRoomId").onclick = async () => {
  try {
    if (mediaState.currentSessionId) {
      await navigator.clipboard.writeText(mediaState.currentSessionId);

      showButtonFeedback("#copyRoomId");
    }
  } catch (e) {
    console.error("Copy error:", e);
    updateStatus("Failed to copy Room ID", "error");
  }
};

// Load Video Handler
$("#loadVideo").onclick = async () => {
  try {
    console.log("Load Video button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    if (!mediaState.roomVideoInfo) {
      updateStatus("No room video info available", "error");
      return;
    }

    const result = await window.syncplay.loadRoomVideo();
    console.log("Load room video result:", result);

    if (!result.ok) {
      let errorMessage = result.error || "Failed to load video";

      // Provide specific feedback based on validation error type
      if (result.validationError === "duration") {
        errorMessage =
          errorMessage + ". Please select the exact same video file.";
      } else if (result.validationError === "fingerprint") {
        errorMessage = errorMessage;
      }

      updateStatus(errorMessage, "error");
      return;
    }

    // Success - video loaded and validated
    mediaState.hasLocalVideo = true;
    updateControlsVisibility();
    updateUIState("inRoom"); // This will hide the load video section

    updateStatus("Video loaded", "success");

    showButtonFeedback("#loadVideo");
  } catch (e) {
    console.error("Load video error:", e);
    updateStatus(`Load video failed: ${e.message || e}`, "error");
  }
};

// Leave Room Handler
$("#leaveRoom").onclick = async () => {
  try {
    console.log("Leave Room button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }

    await window.syncplay.leaveRoom();

    // Reset state and UI
    resetMediaState();

    showButtonFeedback("#leaveRoom");
  } catch (e) {
    console.error("Leave room error:", e);
    updateStatus(`Leave failed: ${e.message || e}`, "error");
  }
};

document.querySelector("#close").onclick = async () => {
  try {
    console.log("Close button clicked");
    if (!apiReady || !window.syncplay) {
      throw new Error("SyncPlay API not available");
    }
    // Reset media state when closing
    resetMediaState();
    await window.syncplay.close();
    console.log("Close command sent successfully");
  } catch (e) {
    console.error("Close error:", e);
    updateStatus(`Close failed: ${e.message || e}`, "error");
  }
};

// Compact toggle button behavior
document.querySelector("#compactToggle").onclick = async () => {
  try {
    if (!apiReady || !window.syncplay) return;
    compactMode = !compactMode;
    applyCompactMode();
    await window.syncplay.setCompactMode(compactMode);
    const icon = document.querySelector("#compactToggle i");
    if (icon) {
      icon.className = compactMode ? "ph ph-arrows-out" : "ph ph-arrows-in";
    }
  } catch (e) {
    console.error("Compact toggle error:", e);
  }
};
