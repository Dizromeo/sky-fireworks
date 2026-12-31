/**
 * Live AR Camera + Firework SFX Video Recorder.
 * Records the composited AR canvas (camera + sky-masked fireworks + person foreground)
 * together with the synthesized/sample Web Audio firework sound stream.
 */

const CANDIDATE_MIMES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=h264,opus",
  "video/webm",
];

export class ARRecorder {
  constructor(canvas, audio) {
    this.canvas = canvas;
    this.audio = audio;
    this.recorder = null;
    this.chunks = [];
    this.isRecording = false;
    this.startMs = 0;
    this.mimeType = "";
    this.stream = null;
    this.lastBlobUrl = null;
    this.lastBlob = null;
    this.lastFilename = "";
  }

  isSupported() {
    return (
      typeof window !== "undefined" &&
      typeof MediaRecorder !== "undefined" &&
      typeof this.canvas?.captureStream === "function"
    );
  }

  _pickMimeType() {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return "";
    }
    for (const mime of CANDIDATE_MIMES) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return "";
  }

  start() {
    if (this.isRecording || !this.isSupported()) return false;

    this.chunks = [];
    const canvasStream = this.canvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks()];

    const audioStream = this.audio?.getRecordStream?.();
    if (audioStream) {
      const audioTracks = audioStream.getAudioTracks();
      if (audioTracks.length > 0) {
        tracks.push(audioTracks[0]);
      }
    }

    this.stream = new MediaStream(tracks);
    this.mimeType = this._pickMimeType();

    const options = { videoBitsPerSecond: 5_000_000 };
    if (this.mimeType) options.mimeType = this.mimeType;

    try {
      this.recorder = new MediaRecorder(this.stream, options);
    } catch {
      this.recorder = new MediaRecorder(this.stream);
      this.mimeType = this.recorder.mimeType || "video/webm";
    }

    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };

    this.recorder.start(250);
    this.startMs = performance.now();
    this.isRecording = true;
    return true;
  }

  getElapsedSeconds() {
    if (!this.isRecording) return 0;
    return Math.max(0, (performance.now() - this.startMs) / 1000);
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.isRecording || !this.recorder) {
        resolve(null);
        return;
      }

      const durationSec = this.getElapsedSeconds();
      this.isRecording = false;

      this.recorder.onstop = () => {
        const finalMime = this.mimeType || this.recorder?.mimeType || "video/webm";
        const ext = finalMime.includes("mp4") ? "mp4" : "webm";
        const blob = new Blob(this.chunks, { type: finalMime });

        if (this.lastBlobUrl) {
          URL.revokeObjectURL(this.lastBlobUrl);
        }
        this.lastBlob = blob;
        this.lastBlobUrl = URL.createObjectURL(blob);

        const now = new Date();
        const stamp = [
          now.getFullYear(),
          String(now.getMonth() + 1).padStart(2, "0"),
          String(now.getDate()).padStart(2, "0"),
          "-",
          String(now.getHours()).padStart(2, "0"),
          String(now.getMinutes()).padStart(2, "0"),
          String(now.getSeconds()).padStart(2, "0"),
        ].join("");
        this.lastFilename = `skyburst-${stamp}.${ext}`;

        // Clean up only the captureStream video tracks (keep audio destination alive)
        if (this.stream) {
          this.stream.getVideoTracks().forEach((t) => t.stop());
          this.stream = null;
        }

        resolve({
          blob,
          url: this.lastBlobUrl,
          filename: this.lastFilename,
          durationSec,
          mimeType: finalMime,
        });
      };

      try {
        this.recorder.stop();
      } catch {
        resolve(null);
      }
    });
  }

  async saveOrShareLastClip() {
    if (!this.lastBlob || !this.lastBlobUrl) return;

    // Prefer native mobile Share Sheet when available (lets iOS/Android save directly to Photos)
    if (typeof navigator.share === "function" && typeof File !== "undefined") {
      try {
        const file = new File([this.lastBlob], this.lastFilename, {
          type: this.lastBlob.type || "video/mp4",
        });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: "SkyBurst AR Fireworks",
          });
          return;
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }

    // Fallback direct download (desktop browsers & Android Chrome)
    const a = document.createElement("a");
    a.href = this.lastBlobUrl;
    a.download = this.lastFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}
