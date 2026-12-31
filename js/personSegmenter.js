/**
 * Real-time in-browser person segmentation powered by MediaPipe Tasks Vision
 * (`selfie_segmenter.tflite`). Places fireworks cleanly BEHIND a person on
 * the front camera (or back camera if enabled).
 */

const MEDIAPIPE_BUNDLE_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const SELFIE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

export class PersonSegmenter {
  constructor() {
    this.segmenter = null;
    this.status = "idle"; // idle | loading | ready | error
    this.errorMessage = "";
    this.lastVideoTime = -1;
    this.lastRunMs = 0;
    this.minIntervalMs = 38; // ~26 fps segmentation while main AR stays 60 fps

    this.maskCanvas = document.createElement("canvas");
    this.maskCtx = this.maskCanvas.getContext("2d", { willReadFrequently: false });
    this.maskImageData = null;

    this.personCoverage = 0; // 0..1 fraction of frame containing a person
    this.hasMask = false;
  }

  async init() {
    if (this.status === "ready" || this.status === "loading") return;
    this.status = "loading";

    try {
      const visionModule = await import(MEDIAPIPE_BUNDLE_URL);
      const { FilesetResolver, ImageSegmenter } = visionModule;
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

      const makeOptions = (delegate) => ({
        baseOptions: {
          modelAssetPath: SELFIE_MODEL_URL,
          delegate,
        },
        runningMode: "VIDEO",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });

      try {
        this.segmenter = await ImageSegmenter.createFromOptions(vision, makeOptions("GPU"));
      } catch {
        // Fallback to CPU delegate on older mobile GPUs
        this.segmenter = await ImageSegmenter.createFromOptions(vision, makeOptions("CPU"));
      }

      this.status = "ready";
    } catch (err) {
      this.status = "error";
      this.errorMessage = err?.message || "Could not load MediaPipe segmenter";
      console.warn("[PersonSegmenter] Failed to initialize:", err);
    }
  }

  reset() {
    this.hasMask = false;
    this.personCoverage = 0;
    this.lastVideoTime = -1;
  }

  /**
   * Run segmentation on the current video frame (throttled for smooth 60fps mobile rendering).
   * Returns true if a valid mask is available.
   */
  processVideo(video, nowMs) {
    if (this.status !== "ready" || !this.segmenter) return false;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return false;

    if (nowMs - this.lastRunMs < this.minIntervalMs && this.hasMask) {
      return this.hasMask;
    }
    if (video.currentTime === this.lastVideoTime && this.hasMask) {
      return this.hasMask;
    }

    this.lastRunMs = nowMs;
    this.lastVideoTime = video.currentTime;

    let result = null;
    try {
      result = this.segmenter.segmentForVideo(video, nowMs);
      const masks = result?.confidenceMasks;
      if (!masks || masks.length === 0) {
        this.hasMask = false;
        return false;
      }

      // Binary selfie_segmenter.tflite outputs 1 mask (foreground person probability).
      // If a 2-channel variant is served, index 0 = background and index 1 = person.
      const personMask = masks.length === 1 ? masks[0] : masks[1];
      const w = personMask.width;
      const h = personMask.height;
      const floatData = personMask.getAsFloat32Array();

      if (this.maskCanvas.width !== w || this.maskCanvas.height !== h) {
        this.maskCanvas.width = w;
        this.maskCanvas.height = h;
        this.maskImageData = this.maskCtx.createImageData(w, h);
      }

      const rgba = this.maskImageData.data;
      const total = w * h;
      let personPixels = 0;

      // Smooth soft-thresholding for crisp hair/shoulder edges without harsh aliasing
      for (let i = 0; i < total; i++) {
        const p = floatData[i];
        let alpha = 0;
        if (p > 0.34) {
          // Smoothstep from 0.34 -> 0.66
          const t = Math.min(1, (p - 0.34) / 0.32);
          alpha = t * t * (3 - 2 * t);
          if (alpha > 0.5) personPixels++;
        }
        const idx = i * 4;
        rgba[idx] = 255;
        rgba[idx + 1] = 255;
        rgba[idx + 2] = 255;
        rgba[idx + 3] = (alpha * 255) | 0;
      }

      this.maskCtx.putImageData(this.maskImageData, 0, 0);
      this.personCoverage = personPixels / total;
      this.hasMask = this.personCoverage > 0.015;
      return this.hasMask;
    } catch (err) {
      console.warn("[PersonSegmenter] Frame error:", err);
      return this.hasMask;
    } finally {
      if (result && typeof result.close === "function") {
        result.close();
      }
    }
  }
}
