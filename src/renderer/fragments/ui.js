import { $, fmt } from "./utils.js";
import { appState } from "./state.js";

export function updateStatus(message, type = "normal") {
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

export function updateControlsState() {
  const playPauseBtn = $("#playPause");
  const seekSlider = $("#seek");
  const skipForwardBtn = $("#skipForward");
  const skipBackwardBtn = $("#skipBackward");

  const canControl = appState.room.isRoomLeader;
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

  const volumeUpBtn = $("#volumeUp");
  const volumeDownBtn = $("#volumeDown");
  const resyncBtn = $("#resync");

  [volumeUpBtn, volumeDownBtn, resyncBtn].forEach((button) => {
    if (button) {
      button.disabled = false;
      button.classList.remove("disabled");
    }
  });

  if (resyncBtn) {
    if (canControl) {
      resyncBtn.title = "Broadcast current state to participants";
    } else {
      resyncBtn.title = "Resync with room leader";
    }
  }
}

export function updateControlsVisibility() {
  const seekRow = $(".seek-row");
  const controlRow = $(".control-row");
  const shouldShow =
    appState.media.hasLocalVideo || appState.media.hasRoomWithVideo;

  if (shouldShow) {
    seekRow.classList.remove("hidden");
    controlRow.classList.remove("hidden");
  } else {
    seekRow.classList.add("hidden");
    controlRow.classList.add("hidden");
  }

  updateControlsState();
}

export function updatePlayPauseButton() {
  const button = $("#playPause");
  const icon = button?.querySelector("i");

  if (icon) {
    if (appState.media.isPlaying) {
      icon.className = "ph ph-pause";
    } else {
      icon.className = "ph ph-play";
    }
  }
}

export function updateTimeDisplay(currentMs, totalMs) {
  const currentTimeElement = $("#currentTime");
  const totalTimeElement = $("#totalTime");

  if (currentTimeElement) {
    currentTimeElement.textContent = fmt(currentMs);
  }

  if (totalTimeElement) {
    totalTimeElement.textContent = fmt(totalMs);
  }
}

export function clearMembersList() {
  const membersList = $("#membersList");
  const memberCount = $("#memberCount");
  membersList.innerHTML = "";
  memberCount.textContent = "0";
}

export function updateMembersList(members, leadId) {
  const membersList = $("#membersList");
  const memberCount = $("#memberCount");

  if (!members) {
    membersList.innerHTML = "";
    memberCount.textContent = "0";
    return;
  }

  const memberEntries = Object.entries(members);
  memberCount.textContent = memberEntries.length.toString();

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
}

export function updateUIState(state) {
  const createSection = $("#createSection");
  const joinSection = $("#joinSection");
  const roomInfo = $("#roomInfo");
  const loadVideoSection = $("#loadVideoSection");
  const roomIdDisplay = $("#roomIdDisplay");
  const loadVideoText = $("#loadVideoText");
  const createRoomButton = $("#createRoom");
  const openButton = $("#open");

  createSection.classList.add("hidden");
  joinSection.classList.add("hidden");
  roomInfo.classList.add("hidden");
  loadVideoSection.classList.add("hidden");

  switch (state) {
    case "initial":
      createSection.classList.remove("hidden");
      joinSection.classList.remove("hidden");
      if (createRoomButton) createRoomButton.classList.remove("hidden");
      if (openButton) openButton.classList.remove("hidden");
      break;
    case "joining":
      createSection.classList.add("hidden");
      joinSection.classList.add("hidden");
      break;
    case "inRoom":
      roomInfo.classList.remove("hidden");
      if (appState.room.currentSessionId) {
        roomIdDisplay.textContent = appState.room.currentSessionId;
      }
      if (
        !appState.room.isRoomCreator &&
        !appState.media.hasLocalVideo &&
        appState.room.roomVideoInfo
      ) {
        loadVideoSection.classList.remove("hidden");
        loadVideoText.textContent = `Load video: ${appState.room.roomVideoInfo.name}`;
      }
      joinSection.classList.add("hidden");
      createSection.classList.remove("hidden");
      if (createRoomButton) createRoomButton.classList.add("hidden");
      if (openButton) openButton.classList.remove("hidden");
      break;
  }
}

export function applyCompactMode() {
  const container = document.querySelector(".container");
  const createSection = document.querySelector("#createSection");
  const joinSection = document.querySelector("#joinSection");
  const roomInfo = document.querySelector("#roomInfo");
  const loadVideoSection = document.querySelector("#loadVideoSection");
  const membersSection = document.querySelector("#membersSection");
  const statusLabel = document.querySelector("#label");
  const seekRow = document.querySelector(".seek-row");
  const controlRow = document.querySelector(".control-row");

  if (appState.compactMode) {
    createSection?.classList.add("hidden");
    joinSection?.classList.add("hidden");
    roomInfo?.classList.add("hidden");
    loadVideoSection?.classList.add("hidden");
    membersSection?.classList.add("hidden");
    statusLabel?.classList.add("hidden");
    seekRow?.classList.remove("hidden");
    controlRow?.classList.remove("hidden");
  } else {
    updateUIState(appState.room.currentSessionId ? "inRoom" : "initial");
    updateControlsVisibility();
    const status = document.querySelector("#label");
    status?.classList.remove("hidden");
  }
}

export function showMembersSectionIfAny() {
  const membersSection = $("#membersSection");
  if (membersSection) {
    membersSection.classList.remove("hidden");
  }
}
