import { initializeApp } from "firebase/app";
import {
  getDatabase,
  ref,
  onValue,
  set,
  update,
  serverTimestamp,
  onDisconnect,
} from "firebase/database";
import { getAuth, signInAnonymously, onAuthStateChanged } from "firebase/auth";
import { nanoid } from "nanoid";
import type {
  SessionState,
  MediaInfo,
  RoomInfo,
  RoomMember,
} from "../../../common/types.js";
import { generateRandomName } from "../util/nameGenerator.js";

type RemoteCB = (s: SessionState) => void;

export class FirebaseSync {
  private initialized = false;
  private app: any = null;
  private db: any = null;
  private auth: any = null;
  private clientId = "client_" + nanoid(8);
  private sessionId?: string;
  private remoteCb?: RemoteCB;
  private seq = 0;
  private isRoomLead = false;
  private roomInfo?: RoomInfo;
  private recentLatencies: number[] = [];
  private lastWriteLatency = 0;

  constructor() {}

  getClientId() {
    return this.clientId;
  }

  getSessionId() {
    return this.sessionId;
  }

  isRoomLeader() {
    return this.isRoomLead;
  }

  getRoomInfo() {
    return this.roomInfo;
  }

  onRemote(cb: RemoteCB) {
    this.remoteCb = cb;
  }

  // Latency measurement for sync optimization
  async measureLatency(): Promise<number> {
    if (!this.sessionId) {
      return 100; // Default estimate when no session
    }

    try {
      await this.ensureInit();
      const start = Date.now();

      // Simple ping operation - read current timestamp
      const pingRef = ref(this.db, `sessions/${this.sessionId}/ping`);
      await set(pingRef, Date.now());

      const latency = Date.now() - start;

      // Track recent latencies (rolling window of 10 measurements)
      this.recentLatencies.push(latency);
      if (this.recentLatencies.length > 10) {
        this.recentLatencies.shift();
      }

      console.log(`Measured latency: ${latency}ms`);
      return latency;
    } catch (error) {
      console.warn("Failed to measure latency:", error);
      return this.getEstimatedLatency(); // Fallback to current estimate
    }
  }

  getEstimatedLatency(): number {
    if (this.recentLatencies.length === 0) {
      return 100; // Default estimate
    }

    // Return average of recent measurements
    const avg =
      this.recentLatencies.reduce((a, b) => a + b, 0) /
      this.recentLatencies.length;
    return Math.round(avg);
  }

  getLastWriteLatency(): number {
    return this.lastWriteLatency;
  }

  getSeq(): number {
    return this.seq;
  }

  private async ensureInit() {
    if (this.initialized) return;

    console.log("Initializing Firebase connection...");

    const {
      FIREBASE_API_KEY,
      FIREBASE_AUTH_DOMAIN,
      FIREBASE_DATABASE_URL,
      FIREBASE_PROJECT_ID,
    } = process.env as Record<string, string | undefined>;

    console.log("Checking Firebase environment variables...");
    console.log("- API Key:", FIREBASE_API_KEY ? "Present" : "Missing");
    console.log("- Auth Domain:", FIREBASE_AUTH_DOMAIN ? "Present" : "Missing");
    console.log(
      "- Database URL:",
      FIREBASE_DATABASE_URL ? "Present" : "Missing"
    );
    console.log("- Project ID:", FIREBASE_PROJECT_ID ? "Present" : "Missing");

    if (
      !FIREBASE_API_KEY ||
      !FIREBASE_AUTH_DOMAIN ||
      !FIREBASE_DATABASE_URL ||
      !FIREBASE_PROJECT_ID
    ) {
      const error = new Error(
        "Firebase env missing. Define FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_DATABASE_URL, FIREBASE_PROJECT_ID"
      );
      console.error("Firebase configuration error:", error.message);
      throw error;
    }

    try {
      console.log("Creating Firebase app...");
      this.app = initializeApp({
        apiKey: FIREBASE_API_KEY,
        authDomain: FIREBASE_AUTH_DOMAIN,
        databaseURL: FIREBASE_DATABASE_URL,
        projectId: FIREBASE_PROJECT_ID,
      });

      console.log("Getting database reference...");
      this.db = getDatabase(this.app);

      console.log("Getting auth reference...");
      this.auth = getAuth(this.app);

      console.log("Signing in anonymously...");
      await signInAnonymously(this.auth);
      console.log("Anonymous sign-in successful");

      onAuthStateChanged(this.auth, (user) => {
        if (user) {
          console.log("Auth state changed: User signed in", user.uid);
        } else {
          console.log("Auth state changed: User signed out");
        }
      });

      this.initialized = true;
      console.log("Firebase initialization complete");
    } catch (error) {
      console.error("Firebase initialization failed:", error);
      throw error;
    }
  }

  async join(sessionId: string, media?: MediaInfo, isCreator = false) {
    try {
      console.log("Joining session:", sessionId, "as creator:", isCreator);
      await this.ensureInit();
      this.sessionId = sessionId;
      const uid = this.auth.currentUser?.uid ?? "anon";
      console.log("User ID:", uid);

      // Check if room exists or create it
      const roomInfoRef = ref(this.db, `sessions/${sessionId}/info`);

      if (isCreator) {
        // Creator sets up the room and becomes the leader
        console.log("Setting up room as creator...");
        const roomInfo: RoomInfo = {
          leadId: uid,
          createdAt: Date.now(),
          createdBy: uid,
        };
        await set(roomInfoRef, roomInfo);
        this.isRoomLead = true;
        this.roomInfo = roomInfo;
        console.log("Room created with", uid, "as leader");
      } else {
        // Joining existing room, check who the leader is
        console.log("Joining existing room, checking leadership...");
        const roomInfoSnap = await new Promise((resolve, reject) => {
          const unsubscribe = onValue(
            roomInfoRef,
            (snapshot) => {
              unsubscribe();
              resolve(snapshot);
            },
            (error) => {
              unsubscribe();
              reject(error);
            }
          );
        });

        const roomInfo = (roomInfoSnap as any).val() as RoomInfo | null;
        if (roomInfo) {
          this.isRoomLead = roomInfo.leadId === uid;
          this.roomInfo = roomInfo;
          console.log("Room info loaded, isLead:", this.isRoomLead);
        } else {
          console.warn("Room info not found, cannot join non-existent room");
          this.isRoomLead = false;
          throw new Error("Room not found");
        }
      }

      const memberRef = ref(this.db, `sessions/${sessionId}/members/${uid}`);

      console.log("Setting member data in Firebase...");
      const randomName = generateRandomName();
      console.log("Generated random name:", randomName);
      const memberData: RoomMember = {
        name: randomName,
        joinedAt: Date.now(),
        lastSeenAt: serverTimestamp() as any,
        mediaId: media?.id ?? null,
      };
      await set(memberRef, memberData);

      console.log("Setting up disconnect handler...");
      onDisconnect(memberRef).remove();

      // Set up leadership transfer on disconnect if we're the leader
      if (this.isRoomLead) {
        console.log("Setting up leadership transfer on disconnect...");
        onDisconnect(
          ref(this.db, `sessions/${sessionId}/info/leadId`)
        ).remove();
      }

      console.log("Setting up state listener...");
      // listen for state changes
      onValue(
        ref(this.db, `sessions/${sessionId}/state`),
        (snap) => {
          const val = snap.val() as SessionState | null;
          console.log("Received remote state update:", val);
          if (val && this.remoteCb) {
            console.log("Calling remote callback with state");
            this.remoteCb(val);
          }
        },
        (error) => {
          console.error("Error listening to state changes:", error);
        }
      );

      // Listen for room info changes (leadership changes)
      console.log("Setting up room info listener...");
      onValue(
        roomInfoRef,
        (snap) => {
          const roomInfo = snap.val() as RoomInfo | null;
          if (roomInfo) {
            const wasLead = this.isRoomLead;
            this.isRoomLead = roomInfo.leadId === uid;
            this.roomInfo = roomInfo;

            if (wasLead !== this.isRoomLead) {
              console.log(
                "Leadership status changed. Now lead:",
                this.isRoomLead
              );
            }
          }
        },
        (error) => {
          console.error("Error listening to room info changes:", error);
        }
      );

      console.log("Successfully joined session:", sessionId);
    } catch (error) {
      console.error("Failed to join session:", error);
      throw error;
    }
  }

  async roomExists(sessionId: string): Promise<boolean> {
    try {
      await this.ensureInit();
      const infoRef = ref(this.db, `sessions/${sessionId}/info`);
      const snap = await new Promise((resolve, reject) => {
        const unsubscribe = onValue(
          infoRef,
          (snapshot) => {
            unsubscribe();
            resolve(snapshot);
          },
          (error) => {
            unsubscribe();
            reject(error);
          }
        );
      });
      const exists = Boolean((snap as any).val());
      console.log("roomExists check for", sessionId, ":", exists);
      return exists;
    } catch (error) {
      console.error("roomExists check failed:", error);
      return false;
    }
  }

  async isJoined(sessionId?: string): Promise<boolean> {
    try {
      const currentSessionId = sessionId || this.sessionId;
      if (!currentSessionId) return false;
      await this.ensureInit();
      const uid = this.auth?.currentUser?.uid;
      if (!uid) return false;
      const memberRef = ref(
        this.db,
        `sessions/${currentSessionId}/members/${uid}`
      );
      const snap = await new Promise((resolve, reject) => {
        const unsubscribe = onValue(
          memberRef,
          (snapshot) => {
            unsubscribe();
            resolve(snapshot);
          },
          (error) => {
            unsubscribe();
            reject(error);
          }
        );
      });
      const joined = Boolean((snap as any).val());
      console.log("isJoined check for", currentSessionId, ":", joined);
      return joined;
    } catch (error) {
      console.error("isJoined check failed:", error);
      return false;
    }
  }

  async leave() {
    try {
      console.log("Leaving session...");
      await this.ensureInit().catch(() => {});
      const uid = this.auth?.currentUser?.uid;

      if (this.sessionId && uid) {
        console.log(`Removing member ${uid} from session ${this.sessionId}`);

        // If we're the room leader, transfer leadership to another member
        if (this.isRoomLead) {
          await this.transferLeadership();
        }

        await set(
          ref(this.db, `sessions/${this.sessionId}/members/${uid}`),
          null
        );
        console.log("Member removed from session");
      } else {
        console.log("No session to leave or no user ID");
      }

      this.sessionId = undefined;
      this.isRoomLead = false;
      this.roomInfo = undefined;
      console.log("Session left successfully");
    } catch (error) {
      console.error("Error leaving session:", error);
      throw error;
    }
  }

  private async transferLeadership() {
    try {
      if (!this.sessionId) return;

      console.log("Transferring leadership...");

      // Get all current members
      const membersRef = ref(this.db, `sessions/${this.sessionId}/members`);
      const membersSnap = await new Promise((resolve, reject) => {
        const unsubscribe = onValue(
          membersRef,
          (snapshot) => {
            unsubscribe();
            resolve(snapshot);
          },
          (error) => {
            unsubscribe();
            reject(error);
          }
        );
      });

      const members = (membersSnap as any).val();
      const currentUid = this.auth?.currentUser?.uid;

      if (members) {
        // Find another member to transfer leadership to
        const otherMembers = Object.keys(members).filter(
          (uid) => uid !== currentUid
        );

        if (otherMembers.length > 0) {
          const newLeadId = otherMembers[0]; // Transfer to first available member
          console.log("Transferring leadership to:", newLeadId);

          await update(ref(this.db, `sessions/${this.sessionId}/info`), {
            leadId: newLeadId,
          });

          console.log("Leadership transferred successfully");
        } else {
          console.log("No other members to transfer leadership to");
        }
      }
    } catch (error) {
      console.error("Error transferring leadership:", error);
    }
  }

  async setMedia(media: MediaInfo) {
    try {
      if (!this.sessionId) {
        console.log("No session active, skipping media update");
        return;
      }
      console.log("Setting media info in session:", media);
      await this.ensureInit();
      await update(ref(this.db, `sessions/${this.sessionId}/media`), {
        id: media.id,
        name: media.name,
        durationMs: media.durationMs,
      });
      console.log("Media info updated successfully");
    } catch (error) {
      console.error("Failed to set media info:", error);
      throw error;
    }
  }

  async getRoomVideoInfo(sessionId: string): Promise<MediaInfo | null> {
    try {
      console.log("Getting room video info for session:", sessionId);
      await this.ensureInit();

      const mediaRef = ref(this.db, `sessions/${sessionId}/media`);

      return new Promise((resolve, reject) => {
        // Use onValue with once: true equivalent by immediately unsubscribing
        const unsubscribe = onValue(
          mediaRef,
          (snapshot) => {
            unsubscribe(); // Unsubscribe immediately after first read
            const mediaData = snapshot.val();
            console.log("Room video info retrieved:", mediaData);

            if (mediaData && mediaData.id && mediaData.name) {
              resolve({
                id: mediaData.id,
                name: mediaData.name,
                durationMs: mediaData.durationMs || 0,
              });
            } else {
              resolve(null);
            }
          },
          (error) => {
            unsubscribe();
            console.error("Error getting room video info:", error);
            reject(error);
          }
        );
      });
    } catch (error) {
      console.error("Failed to get room video info:", error);
      throw error;
    }
  }

  async getLatestRoomState(): Promise<SessionState | null> {
    try {
      console.log("Getting latest room state for session:", this.sessionId);
      if (!this.sessionId) {
        console.log("No active session for getting latest state");
        return null;
      }

      await this.ensureInit();

      const stateRef = ref(this.db, `sessions/${this.sessionId}/state`);

      return new Promise((resolve, reject) => {
        // Use onValue with once: true equivalent by immediately unsubscribing
        const unsubscribe = onValue(
          stateRef,
          (snapshot) => {
            unsubscribe(); // Unsubscribe immediately after first read
            const stateData = snapshot.val() as SessionState | null;
            console.log("Latest room state retrieved:", stateData);
            resolve(stateData);
          },
          (error) => {
            unsubscribe();
            console.error("Error getting latest room state:", error);
            reject(error);
          }
        );
      });
    } catch (error) {
      console.error("Failed to get latest room state:", error);
      throw error;
    }
  }

  async getRoomMembers(
    sessionId?: string
  ): Promise<Record<string, RoomMember> | null> {
    try {
      const targetSessionId = sessionId || this.sessionId;
      console.log("Getting room members for session:", targetSessionId);
      if (!targetSessionId) {
        console.log("No session ID provided for getting members");
        return null;
      }

      await this.ensureInit();

      const membersRef = ref(this.db, `sessions/${targetSessionId}/members`);

      return new Promise((resolve, reject) => {
        const unsubscribe = onValue(
          membersRef,
          (snapshot) => {
            unsubscribe(); // Unsubscribe immediately after first read
            const membersData = snapshot.val() as Record<
              string,
              RoomMember
            > | null;
            console.log("Room members retrieved:", membersData);
            resolve(membersData);
          },
          (error) => {
            unsubscribe();
            console.error("Error getting room members:", error);
            reject(error);
          }
        );
      });
    } catch (error) {
      console.error("Failed to get room members:", error);
      throw error;
    }
  }

  onMembersChanged(
    callback: (members: Record<string, RoomMember> | null) => void
  ): () => void {
    if (!this.sessionId) {
      console.log("No active session for member listener");
      return () => {};
    }

    console.log("Setting up members listener for session:", this.sessionId);
    const membersRef = ref(this.db, `sessions/${this.sessionId}/members`);

    const unsubscribe = onValue(
      membersRef,
      (snapshot) => {
        const membersData = snapshot.val() as Record<string, RoomMember> | null;
        console.log("Members changed:", membersData);
        callback(membersData);
      },
      (error) => {
        console.error("Error listening to member changes:", error);
      }
    );

    return unsubscribe;
  }

  // Broadcast a new state; ignore heavy validation here (engine does it)
  // Only room leader can write state
  async writeState(
    partial: Omit<SessionState, "updatedAt" | "seq" | "origin">,
    publishStartTime?: number,
    actionType: "action" | "heartbeat" | "periodic" = "action"
  ) {
    try {
      if (!this.sessionId) {
        console.log("No session active, skipping state write");
        return;
      }

      if (!this.isRoomLead) {
        console.log("Only room leader can write state, skipping");
        return;
      }

      await this.ensureInit();
      this.seq += 1;

      const now = Date.now();
      const publishLatency = publishStartTime ? now - publishStartTime : 0;

      const full: SessionState = {
        ...partial,
        origin: this.clientId,
        updatedAt: now, // local stamp for immediate calculations
        seq: this.seq,
        networkLatency: this.getEstimatedLatency(),
        publishLatency: publishLatency,
        actionType: actionType,
      };

      console.log("Writing state to Firebase (as room leader):", full);

      const writeStart = Date.now();
      await update(ref(this.db, `sessions/${this.sessionId}/state`), {
        ...full,
        updatedAt: serverTimestamp(), // authoritative timestamp from server
      });

      this.lastWriteLatency = Date.now() - writeStart;
      console.log(
        `State written successfully (write latency: ${this.lastWriteLatency}ms)`
      );
    } catch (error) {
      console.error("Failed to write state:", error);
      throw error;
    }
  }
}
