// Centralized renderer state

export const appState = {
  apiReady: false,
  compactMode: false,
  durationMs: 0,
  media: {
    hasLocalVideo: false,
    hasRoomWithVideo: false,
    isPlaying: false,
  },
  room: {
    currentSessionId: null,
    isRoomCreator: false,
    isRoomLeader: false,
    roomVideoInfo: null,
  },
};

export function resetState() {
  appState.compactMode = false;
  appState.durationMs = 0;
  appState.media.hasLocalVideo = false;
  appState.media.hasRoomWithVideo = false;
  appState.media.isPlaying = false;
  appState.room.currentSessionId = null;
  appState.room.isRoomCreator = false;
  appState.room.isRoomLeader = false;
  appState.room.roomVideoInfo = null;
}
