import createVlc from "@richienb/vlc";

type RawInfo = {
  // subset of VLC status.json fields
  state: "playing" | "paused" | "stopped";
  time?: number; // seconds
  length?: number; // seconds
  rate?: number; // may not always be present
};

export class VlcService {
  private vlc!: Awaited<ReturnType<typeof createVlc>>;
  private ready = false;

  async ensure() {
    if (this.ready) return;
    try {
      console.log("Initializing VLC service...");
      this.vlc = await createVlc(); // spawns VLC + web/RC interface
      this.ready = true;
      console.log("VLC service ready");
    } catch (error) {
      console.error("Failed to initialize VLC:", error);
      throw error;
    }
  }

  async open(filePath: string) {
    try {
      console.log("Opening file in VLC:", filePath);
      await this.ensure();
      // Start/replace media
      await this.vlc.command("in_play", { input: filePath });
      console.log("File opened successfully in VLC");
    } catch (error) {
      console.error("Failed to open file in VLC:", error);
      throw error;
    }
  }

  async play() {
    try {
      console.log("Sending play command to VLC");
      await this.ensure();
      await this.vlc.command("pl_play");
      console.log("Play command sent successfully");
    } catch (error) {
      console.error("Failed to send play command:", error);
      throw error;
    }
  }

  async pauseToggle() {
    try {
      console.log("Sending pause/toggle command to VLC");
      await this.ensure();
      await this.vlc.command("pl_pause"); // toggles
      console.log("Pause/toggle command sent successfully");
    } catch (error) {
      console.error("Failed to send pause command:", error);
      throw error;
    }
  }

  async seekMs(ms: number) {
    try {
      await this.ensure();
      const s = Math.max(0, Math.floor(ms / 1000));
      console.log(`Seeking to ${s}s (${ms}ms) in VLC`);
      await this.vlc.command("seek", { val: s }); // absolute seconds
      console.log("Seek command sent successfully");
    } catch (error) {
      console.error("Failed to seek in VLC:", error);
      throw error;
    }
  }

  async skipForward(seconds: number = 10) {
    try {
      console.log(`Skipping forward ${seconds} seconds in VLC`);
      await this.ensure();
      await this.vlc.command("seek", { val: `+${seconds}` }); // relative seek forward
      console.log("Skip forward command sent successfully");
    } catch (error) {
      console.error("Failed to skip forward in VLC:", error);
      throw error;
    }
  }

  async skipBackward(seconds: number = 10) {
    try {
      console.log(`Skipping backward ${seconds} seconds in VLC`);
      await this.ensure();
      await this.vlc.command("seek", { val: `-${seconds}` }); // relative seek backward
      console.log("Skip backward command sent successfully");
    } catch (error) {
      console.error("Failed to skip backward in VLC:", error);
      throw error;
    }
  }

  async volumeUp() {
    try {
      console.log("Increasing volume in VLC");
      await this.ensure();
      await this.vlc.command("volume", { val: "+20" }); // increase by 20
      console.log("Volume up command sent successfully");
    } catch (error) {
      console.error("Failed to increase volume in VLC:", error);
      throw error;
    }
  }

  async volumeDown() {
    try {
      console.log("Decreasing volume in VLC");
      await this.ensure();
      await this.vlc.command("volume", { val: "-20" }); // decrease by 20
      console.log("Volume down command sent successfully");
    } catch (error) {
      console.error("Failed to decrease volume in VLC:", error);
      throw error;
    }
  }

  async setVolume(volume: number) {
    try {
      console.log(`Setting volume to ${volume} in VLC`);
      await this.ensure();
      const normalizedVolume = Math.max(0, Math.min(512, volume)); // VLC uses 0-512 range
      await this.vlc.command("volume", { val: normalizedVolume.toString() });
      console.log("Set volume command sent successfully");
    } catch (error) {
      console.error("Failed to set volume in VLC:", error);
      throw error;
    }
  }

  async status(): Promise<{
    playing: boolean;
    positionMs: number;
    durationMs: number;
    rate: number;
  }> {
    try {
      await this.ensure();
      const info = (await this.vlc.info()) as RawInfo;
      const playing = info.state === "playing";
      const positionMs = Math.max(0, Math.floor((info.time ?? 0) * 1000));
      const durationMs = Math.max(
        positionMs,
        Math.floor((info.length ?? 0) * 1000)
      );
      const rate = info.rate ?? 1.0;
      const status = { playing, positionMs, durationMs, rate };
      // Only log status occasionally to avoid spam
      if (Math.random() < 0.01) {
        // ~1% of the time
        console.log("VLC Status:", status);
      }
      return status;
    } catch (error) {
      console.error("Failed to get VLC status:", error);
      throw error;
    }
  }
}
