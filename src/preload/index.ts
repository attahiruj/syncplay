import { contextBridge, ipcRenderer } from "electron";
import type { RendererAPI } from "../../common/types.js";

const api: RendererAPI = {
  chooseFile: () => ipcRenderer.invoke("syncplay:chooseFile"),
  createOrJoin: (sessionId) =>
    ipcRenderer.invoke("syncplay:createOrJoin", sessionId),
  createRoom: () => ipcRenderer.invoke("syncplay:createRoom"),
  joinRoom: (sessionId) => ipcRenderer.invoke("syncplay:joinRoom", sessionId),
  loadRoomVideo: () => ipcRenderer.invoke("syncplay:loadRoomVideo"),
  setRoomVideo: (mediaInfo) =>
    ipcRenderer.invoke("syncplay:setRoomVideo", mediaInfo),
  leaveRoom: () => ipcRenderer.invoke("syncplay:leaveRoom"),
  leave: () => ipcRenderer.invoke("syncplay:leave"),
  play: () => ipcRenderer.invoke("syncplay:play"),
  pause: () => ipcRenderer.invoke("syncplay:pause"),
  seekMs: (ms) => ipcRenderer.invoke("syncplay:seekMs", ms),
  skipForward: (seconds?) =>
    ipcRenderer.invoke("syncplay:skipForward", seconds),
  skipBackward: (seconds?) =>
    ipcRenderer.invoke("syncplay:skipBackward", seconds),
  volumeUp: () => ipcRenderer.invoke("syncplay:volumeUp"),
  volumeDown: () => ipcRenderer.invoke("syncplay:volumeDown"),
  setVolume: (volume) => ipcRenderer.invoke("syncplay:setVolume", volume),
  resync: () => ipcRenderer.invoke("syncplay:resync"),
  getStatus: () => ipcRenderer.invoke("syncplay:status"),
  isRoomLeader: () => ipcRenderer.invoke("syncplay:isRoomLeader"),
  onRemoteState: (cb) => {
    ipcRenderer.removeAllListeners("syncplay:remoteState");
    ipcRenderer.on("syncplay:remoteState", (_e, s) => cb(s));
  },
  close: () => ipcRenderer.invoke("syncplay:close"),

  // Enhanced synchronization configuration
  setDelayedSync: (enabled) =>
    ipcRenderer.invoke("syncplay:setDelayedSync", enabled),
  getDelayedSync: () => ipcRenderer.invoke("syncplay:getDelayedSync"),
  measureLatency: () => ipcRenderer.invoke("syncplay:measureLatency"),
  getLatencyStats: () => ipcRenderer.invoke("syncplay:getLatencyStats"),

  // Room members management
  getRoomMembers: () => ipcRenderer.invoke("syncplay:getRoomMembers"),
  setupMembersListener: () =>
    ipcRenderer.invoke("syncplay:setupMembersListener"),
  onMembersChanged: (cb) => {
    ipcRenderer.removeAllListeners("syncplay:membersChanged");
    ipcRenderer.on("syncplay:membersChanged", (_e, data) => cb(data));
  },
  // Window/UI controls
  setCompactMode: (enabled) =>
    ipcRenderer.invoke("syncplay:setCompactMode", enabled),
};

contextBridge.exposeInMainWorld("syncplay", api);
