export type SessionState = {
  playing: boolean;
  positionMs: number;
  rate: number;
  updatedAt: number; // server ms
  seq: number;
  origin: string;
  scheduledStartTime?: number; // Coordinated start time for sync
  publishLatency?: number; // Time from action to publish
  networkLatency?: number; // Estimated network latency
  actionType?: "action" | "heartbeat" | "periodic"; // Type of state update
};

export type RoomMember = {
  name: string;
  joinedAt: number;
  lastSeenAt: number;
  mediaId?: string | null;
};

export type RoomInfo = {
  leadId: string; // UID of the room leader
  createdAt: number;
  createdBy: string; // UID of the room creator
};

export type MediaInfo = { id: string; name: string; durationMs: number };

export interface RendererAPI {
  chooseFile(): Promise<{
    ok: boolean;
    path?: string;
    media?: MediaInfo;
    error?: string;
  }>;
  createOrJoin(sessionId: string): Promise<{ ok: boolean; error?: string }>;
  createRoom(): Promise<{
    ok: boolean;
    error?: string;
    roomId?: string;
    media?: MediaInfo;
  }>;
  joinRoom(sessionId: string): Promise<{
    ok: boolean;
    error?: string;
    roomVideoInfo?: MediaInfo | null;
    videoLoadResult?: {
      ok: boolean;
      error?: string;
      media?: MediaInfo;
      validated?: boolean;
      cancelled?: boolean;
      validationError?: string;
    };
  }>;
  loadRoomVideo(): Promise<{
    ok: boolean;
    error?: string;
    media?: MediaInfo;
    validated?: boolean;
    roomVideoInfo?: MediaInfo;
    validationError?: string;
  }>;
  setRoomVideo(mediaInfo: MediaInfo): Promise<{ ok: boolean; error?: string }>;
  leaveRoom(): Promise<{ ok: boolean; error?: string }>;
  leave(): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seekMs(ms: number): Promise<void>;
  skipForward(seconds?: number): Promise<void>;
  skipBackward(seconds?: number): Promise<void>;
  volumeUp(): Promise<void>;
  volumeDown(): Promise<void>;
  setVolume(volume: number): Promise<void>;
  resync(): Promise<{ ok: boolean; error?: string }>;
  getStatus(): Promise<{
    ok: boolean;
    positionMs: number;
    playing: boolean;
    durationMs: number;
    isRoomLeader?: boolean;
  }>;
  isRoomLeader(): Promise<{
    ok: boolean;
    isRoomLeader?: boolean;
    error?: string;
  }>;
  onRemoteState(cb: (s: SessionState) => void): void;
  close(): Promise<void>;

  // Enhanced synchronization configuration
  setDelayedSync(enabled: boolean): Promise<{ ok: boolean; error?: string }>;
  getDelayedSync(): Promise<{ ok: boolean; enabled?: boolean; error?: string }>;
  measureLatency(): Promise<{ ok: boolean; latency?: number; error?: string }>;
  getLatencyStats(): Promise<{
    ok: boolean;
    estimated?: number;
    lastWrite?: number;
    error?: string;
  }>;

  // Room members management
  getRoomMembers(): Promise<{
    ok: boolean;
    members?: Record<string, RoomMember> | null;
    leadId?: string;
    error?: string;
  }>;
  setupMembersListener(): Promise<{ ok: boolean; error?: string }>;
  onMembersChanged(
    cb: (data: {
      members: Record<string, RoomMember> | null;
      leadId?: string;
    }) => void
  ): void;

  // Window/UI controls
  setCompactMode(enabled: boolean): Promise<{ ok: boolean; error?: string }>;
}

declare global {
  interface Window {
    syncplay: RendererAPI;
  }
}
