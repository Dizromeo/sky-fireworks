/**
 * Hybrid Sky & Ground Detector:
 * 1. Exact 3D Gyroscope Elevation (DeviceOrientationEvent) that works in both
 *    portrait and landscape, front and back cameras, and pitch-black night.
 * 2. Real-time Visual Clear-Sky Segmentation (top-down region growing + edge/texture
 *    gating + automatic Day/Twilight/Night adaptation) that masks out buildings,
 *    trees, indoor walls/ceilings, hands, and ground.
 */

const ANALYSIS_W = 96;
const ANALYSIS_H = 64;
const ASSUMED_VFOV_DEG = 62;

export class SkyDetector {
  constructor() {
    this.hasGyro = false;
    this.gyroPermission = "unknown"; // unknown | granted | denied | unsupported
    this.rawBeta = null;
    this.rawGamma = null;
    this.elevationDeg = 22; // smoothed camera pitch above horizon (-90 down .. +90 up)
    this.facingMode = "environment";

    // Low-res analysis canvases (in viewport-aligned coordinates)
    this.sampleCanvas = document.createElement("canvas");
    this.sampleCanvas.width = ANALYSIS_W;
    this.sampleCanvas.height = ANALYSIS_H;
    this.sampleCtx = this.sampleCanvas.getContext("2d", { willReadFrequently: true });

    this.personSampleCanvas = document.createElement("canvas");
    this.personSampleCanvas.width = ANALYSIS_W;
    this.personSampleCanvas.height = ANALYSIS_H;
    this.personSampleCtx = this.personSampleCanvas.getContext("2d", { willReadFrequently: true });

    this.maskCanvas = document.createElement("canvas");
    this.maskCanvas.width = ANALYSIS_W;
    this.maskCanvas.height = ANALYSIS_H;
    this.maskCtx = this.maskCanvas.getContext("2d");
    this.maskImageData = this.maskCtx.createImageData(ANALYSIS_W, ANALYSIS_H);

    // Feathered output mask canvas for silky rooftop/horizon masking
    this.softMaskCanvas = document.createElement("canvas");
    this.softMaskCanvas.width = ANALYSIS_W * 2;
    this.softMaskCanvas.height = ANALYSIS_H * 2;
    this.softMaskCtx = this.softMaskCanvas.getContext("2d");

    // Pre-allocated scratch buffers (zero GC churn per frame)
    const n = ANALYSIS_W * ANALYSIS_H;
    this.luma = new Float32Array(n);
    this.grad = new Float32Array(n);
    this.skyGrid = new Uint8Array(n);
    this.visited = new Uint8Array(n);
    this.queue = new Int32Array(n);
    this.skyColumnBottom = new Float32Array(ANALYSIS_W);

    this.skyRatio = 0;
    this.skyReady = false;
    this.reason = "checking"; // ready | ground | no_sky | checking
    this.reasonDetail = "Scanning sky…";
    this.horizonNormY = 0.72;
    this.isNightScene = false;
    this.frameCounter = 0;

    this._onOrientation = this._onOrientation.bind(this);
  }

  setFacingMode(mode) {
    this.facingMode = mode === "user" ? "user" : "environment";
    if (this.rawBeta !== null && this.rawGamma !== null) {
      this._updateElevationFromAngles(this.rawBeta, this.rawGamma, true);
    }
  }

  async enableSensors() {
    if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
      this.gyroPermission = "unsupported";
      return false;
    }

    try {
      if (typeof DeviceOrientationEvent.requestPermission === "function") {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== "granted") {
          this.gyroPermission = "denied";
          return false;
        }
      }
      this.gyroPermission = "granted";
      window.addEventListener("deviceorientation", this._onOrientation, true);
      return true;
    } catch {
      this.gyroPermission = "denied";
      return false;
    }
  }

  _onOrientation(event) {
    if (typeof event.beta !== "number" || typeof event.gamma !== "number") return;
    this.rawBeta = event.beta;
    this.rawGamma = event.gamma;
    this._updateElevationFromAngles(event.beta, event.gamma, !this.hasGyro);
    this.hasGyro = true;
  }

  /**
   * Exact W3C DeviceOrientation 3D camera axis elevation:
   * Local +Z (front camera) has world-up component = cos(beta) * cos(gamma).
   * Local -Z (back camera)  has world-up component = -cos(beta) * cos(gamma).
   * Works identically in portrait, landscape-left, and landscape-right!
   */
  _updateElevationFromAngles(betaDeg, gammaDeg, snap = false) {
    const b = (betaDeg * Math.PI) / 180;
    const g = (gammaDeg * Math.PI) / 180;
    const frontUp = Math.cos(b) * Math.cos(g);
    const camUp = this.facingMode === "user" ? frontUp : -frontUp;
    const clamped = Math.max(-1, Math.min(1, camUp));
    const deg = (Math.asin(clamped) * 180) / Math.PI;

    if (snap) {
      this.elevationDeg = deg;
    } else {
      // Smooth low-pass filter to avoid jitter
      this.elevationDeg = this.elevationDeg * 0.8 + deg * 0.2;
    }
  }

  /**
   * Analyze the current viewport-aligned background frame to produce a clear-sky mask.
   * @param {HTMLCanvasElement|HTMLVideoElement} sourceCanvas - already cover-cropped & mirrored to viewport
   * @param {Object} opts - { strictSkyLock: boolean, demoMode: boolean, personPresent: boolean }
   */
  analyzeFrame(sourceCanvas, opts = {}) {
    const {
      strictSkyLock = true,
      demoMode = false,
      personPresent = false,
      personOverlayCanvas = null,
    } = opts;
    this.frameCounter++;

    // Run full pixel segmentation at ~20Hz (every 3rd frame) for crisp mobile battery efficiency
    if (this.frameCounter % 3 !== 1 && this.frameCounter > 2) {
      return this.getState();
    }

    // Compute horizon Y from gyroscope if available (or sensible default if desktop/no gyro)
    if (this.hasGyro && !demoMode) {
      // At elevation 0°, horizon is at y = 0.52 (slight tolerance); at +31°, horizon drops below frame (1.0)
      this.horizonNormY = Math.max(0, Math.min(1.0, 0.52 + this.elevationDeg / ASSUMED_VFOV_DEG));
    } else {
      // Desktop / no gyro fallback: allow visual segmentation up to 78% of frame height
      this.horizonNormY = 0.78;
    }

    // If strict Sky Lock is turned OFF by user in settings, open full sky mask
    if (!strictSkyLock) {
      this._fillFullMask();
      this.skyRatio = 1;
      this.skyReady = true;
      this.reason = "ready";
      this.reasonDetail = "Sky Lock Off (Free Mode)";
      return this.getState();
    }

    // Hard Ground Gate from gyroscope (works even in pitch black or indoor carpet)
    const minPitchDeg = this.facingMode === "user" ? -14 : -10;
    if (this.hasGyro && !demoMode && this.elevationDeg < minPitchDeg) {
      this._clearMask();
      this.skyRatio = 0;
      this.skyReady = false;
      this.reason = "ground";
      this.reasonDetail = "Camera pointed down";
      return this.getState();
    }

    // Downsample viewport frame into ANALYSIS_W x ANALYSIS_H
    this.sampleCtx.drawImage(sourceCanvas, 0, 0, ANALYSIS_W, ANALYSIS_H);
    const pixels = this.sampleCtx.getImageData(0, 0, ANALYSIS_W, ANALYSIS_H).data;

    const w = ANALYSIS_W;
    const h = ANALYSIS_H;
    const total = w * h;
    const luma = this.luma;
    const grad = this.grad;

    // 1. Compute luminance map & upper-frame brightness stats
    let topLumaSum = 0;
    let topCount = 0;
    const topBandEnd = Math.max(4, Math.floor(h * 0.28));

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = i * 4;
        const l = 0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2];
        luma[i] = l;
        if (y < topBandEnd) {
          topLumaSum += l;
          topCount++;
        }
      }
    }

    const avgTopLuma = topLumaSum / Math.max(1, topCount);
    this.isNightScene = avgTopLuma < 64;

    // 2. Compute simple Sobel-like edge magnitude to reject textured walls, foliage, buildings
    grad.fill(0);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = luma[i + 1] - luma[i - 1];
        const gy = luma[i + w] - luma[i - w];
        grad[i] = Math.abs(gx) + Math.abs(gy);
      }
    }

    // 3. Identify clear-sky seed pixels along top edge & upper corners
    const maxHorizonRow = Math.min(h - 1, Math.max(2, Math.floor(this.horizonNormY * h)));
    this.skyGrid.fill(0);
    this.visited.fill(0);

    let qHead = 0;
    let qTail = 0;

    // Compute upper-sky color prototype from smooth top pixels
    let seedR = 0, seedG = 0, seedB = 0, seedL = 0, seedCount = 0;

    for (let y = 0; y < Math.min(5, maxHorizonRow); y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (this._isSkySeedPixel(pixels, i, grad[i], luma[i], this.isNightScene)) {
          const p = i * 4;
          seedR += pixels[p];
          seedG += pixels[p + 1];
          seedB += pixels[p + 2];
          seedL += luma[i];
          seedCount++;

          this.visited[i] = 1;
          this.skyGrid[i] = 1;
          this.queue[qTail++] = i;
        }
      }
    }

    // On front camera, a tall person's head can touch the top-center; also seed along
    // the upper-left and upper-right margins down to 35% height so sky beside them connects.
    if (this.facingMode === "user" && personPresent) {
      const sideLimit = Math.min(maxHorizonRow, Math.floor(h * 0.42));
      for (let y = 2; y < sideLimit; y++) {
        for (const x of [1, 2, w - 3, w - 2]) {
          const i = y * w + x;
          if (!this.visited[i] && this._isSkySeedPixel(pixels, i, grad[i], luma[i], this.isNightScene)) {
            const p = i * 4;
            seedR += pixels[p];
            seedG += pixels[p + 1];
            seedB += pixels[p + 2];
            seedL += luma[i];
            seedCount++;
            this.visited[i] = 1;
            this.skyGrid[i] = 1;
            this.queue[qTail++] = i;
          }
        }
      }
    }

    // If no valid clear-sky seeds found at top, block fireworks
    if (seedCount < 10) {
      this._clearMask();
      this.skyRatio = 0;
      this.skyReady = false;
      this.reason = "no_sky";
      this.reasonDetail = "No clear sky detected";
      return this.getState();
    }

    const avgR = seedR / seedCount;
    const avgG = seedG / seedCount;
    const avgB = seedB / seedCount;
    const avgL = seedL / seedCount;

    // 4. Connected region-growing flood fill from top sky seeds downward above horizon
    const maxEdge = this.isNightScene ? 24 : 34;
    const maxColorDist = this.isNightScene ? 48 : 84;
    const maxNeighborDiff = this.isNightScene ? 18 : 26;

    let skyPixelCount = seedCount;

    while (qHead < qTail) {
      const curr = this.queue[qHead++];
      const cx = curr % w;
      const cy = (curr / w) | 0;
      const cp = curr * 4;
      const cR = pixels[cp];
      const cG = pixels[cp + 1];
      const cB = pixels[cp + 2];

      // 4-connected neighbors
      const neighbors = [
        cx > 0 ? curr - 1 : -1,
        cx < w - 1 ? curr + 1 : -1,
        cy > 0 ? curr - w : -1,
        cy < maxHorizonRow ? curr + w : -1,
      ];

      for (let k = 0; k < 4; k++) {
        const ni = neighbors[k];
        if (ni < 0 || this.visited[ni]) continue;
        this.visited[ni] = 1;

        const gVal = grad[ni];
        if (gVal > maxEdge) continue;

        const np = ni * 4;
        const nR = pixels[np];
        const nG = pixels[np + 1];
        const nB = pixels[np + 2];
        const nL = luma[ni];

        // Reject abrupt jumps from neighbor (rooflines, tree silhouettes, ceilings)
        const stepDiff =
          (Math.abs(nR - cR) + Math.abs(nG - cG) + Math.abs(nB - cB)) * 0.333;
        if (stepDiff > maxNeighborDiff) continue;

        // Reject drift too far from sky seed color
        const seedDiff =
          Math.abs(nR - avgR) * 0.35 +
          Math.abs(nG - avgG) * 0.35 +
          Math.abs(nB - avgB) * 0.3;
        if (seedDiff > maxColorDist) continue;

        // In daytime, reject dark/green/brown foreground sneaking in
        if (!this.isNightScene) {
          if (nL < Math.max(42, avgL * 0.45)) continue;
          // Reject lush green foliage / grass
          if (nG > nR + 18 && nG > nB + 14) continue;
        } else {
          // In night sky, reject bright lit windows / warm indoor ceiling bulbs
          if (nL > Math.min(110, avgL + 42)) continue;
        }

        this.skyGrid[ni] = 1;
        skyPixelCount++;
        this.queue[qTail++] = ni;
      }
    }

    // 5. Texture/clutter rejection check: real clear sky has low average edge noise
    let skyGradSum = 0;
    this.skyColumnBottom.fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (this.skyGrid[i]) {
          skyGradSum += grad[i];
          this.skyColumnBottom[x] = y / h;
        }
      }
    }
    const meanSkyGrad = skyGradSum / Math.max(1, skyPixelCount);
    const ratio = skyPixelCount / total;

    // Require enough open sky and smooth sky appearance
    const minSkyRatio = this.facingMode === "user" && personPresent ? 0.06 : 0.1;

    if (ratio < minSkyRatio || meanSkyGrad > 19) {
      this._clearMask();
      this.skyRatio = ratio;
      this.skyReady = false;
      this.reason = "no_sky";
      this.reasonDetail = "No clear sky detected";
      return this.getState();
    }

    // 6. Write mask with smooth bottom feather near horizon
    // If a segmented person is in frame and real sky was found, include person pixels
    // above the horizon in the render mask so fireworks meet the crisp AI hair/shoulder
    // cutout with zero dark halo gap (the person cutout is drawn ON TOP afterward).
    let personAlphaData = null;
    if (personPresent && personOverlayCanvas) {
      this.personSampleCtx.clearRect(0, 0, ANALYSIS_W, ANALYSIS_H);
      this.personSampleCtx.drawImage(personOverlayCanvas, 0, 0, ANALYSIS_W, ANALYSIS_H);
      personAlphaData = this.personSampleCtx.getImageData(0, 0, ANALYSIS_W, ANALYSIS_H).data;
    }

    const rgba = this.maskImageData.data;
    const featherRows = 5;
    for (let y = 0; y < h; y++) {
      const distToHorizon = maxHorizonRow - y;
      const horizonFade =
        distToHorizon < featherRows
          ? Math.max(0, distToHorizon / featherRows)
          : 1;

      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = i * 4;
        const isSky = this.skyGrid[i] === 1;
        const isPersonAboveHorizon =
          personAlphaData !== null && y <= maxHorizonRow && personAlphaData[p + 3] > 60;
        const alpha = (isSky || isPersonAboveHorizon) ? Math.round(255 * horizonFade) : 0;
        rgba[p] = 255;
        rgba[p + 1] = 255;
        rgba[p + 2] = 255;
        rgba[p + 3] = alpha;
      }
    }

    this.maskCtx.putImageData(this.maskImageData, 0, 0);
    this._renderSoftMask();

    this.skyRatio = ratio;
    this.skyReady = true;
    this.reason = "ready";
    this.reasonDetail = this.isNightScene ? "Night Sky Locked" : "Clear Sky Locked";
    return this.getState();
  }

  _isSkySeedPixel(pixels, idx, edgeMag, lumaVal, isNight) {
    // Reject textured / high-edge surfaces (indoor ceilings, trees, walls, hands)
    if (edgeMag > (isNight ? 14 : 20)) return false;

    const p = idx * 4;
    const r = pixels[p];
    const g = pixels[p + 1];
    const b = pixels[p + 2];

    if (isNight) {
      // Clear night sky: dark, cool-neutral or deep indigo/black, not heavily warm/red
      const tooWarm = r > b + 30 && r > 55;
      return lumaVal < 68 && !tooWarm;
    }

    // Day / twilight / sunset / overcast sky:
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

    // 1. Blue / cyan / twilight sky (blue strongest or close to strongest)
    const isBlueSky = b >= r - 12 && b >= g - 16 && lumaVal > 52;
    // 2. Bright overcast / hazy white-silver sky
    const isOvercastSky = lumaVal > 125 && sat < 0.24;
    // 3. Golden/pink sunset sky (bright, warm, smooth)
    const isSunsetSky = lumaVal > 95 && r >= g && b > 65 && sat < 0.62;
    // Reject vivid green grass/leaves
    const isFoliage = g > r + 14 && g > b + 14;

    return !isFoliage && (isBlueSky || isOvercastSky || isSunsetSky);
  }

  _renderSoftMask() {
    const ctx = this.softMaskCtx;
    ctx.clearRect(0, 0, this.softMaskCanvas.width, this.softMaskCanvas.height);
    ctx.save();
    ctx.filter = "blur(2.5px)";
    ctx.drawImage(this.maskCanvas, 0, 0, this.softMaskCanvas.width, this.softMaskCanvas.height);
    ctx.restore();
  }

  _clearMask() {
    this.skyGrid.fill(0);
    this.maskCtx.clearRect(0, 0, ANALYSIS_W, ANALYSIS_H);
    this.softMaskCtx.clearRect(0, 0, this.softMaskCanvas.width, this.softMaskCanvas.height);
  }

  _fillFullMask() {
    this.skyGrid.fill(1);
    this.maskCtx.fillStyle = "#ffffff";
    this.maskCtx.fillRect(0, 0, ANALYSIS_W, ANALYSIS_H);
    this.softMaskCtx.fillStyle = "#ffffff";
    this.softMaskCtx.fillRect(0, 0, this.softMaskCanvas.width, this.softMaskCanvas.height);
  }

  /** Check whether a normalized viewport point (0..1, 0..1) lies inside detected sky */
  isSkyPoint(normX, normY) {
    if (!this.skyReady) return false;
    const x = Math.max(0, Math.min(ANALYSIS_W - 1, Math.floor(normX * ANALYSIS_W)));
    const y = Math.max(0, Math.min(ANALYSIS_H - 1, Math.floor(normY * ANALYSIS_H)));
    // Check 3x3 neighborhood so taps right near a sky edge still feel forgiving
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = Math.max(0, Math.min(ANALYSIS_W - 1, x + dx));
        const ny = Math.max(0, Math.min(ANALYSIS_H - 1, y + dy));
        if (this.skyGrid[ny * ANALYSIS_W + nx] === 1) return true;
      }
    }
    return false;
  }

  /**
   * Pick an aesthetically pleasing target point strictly inside detected sky pixels.
   * Returns { normX, normY } or null if no sky is currently available.
   */
  pickSkyTarget() {
    if (!this.skyReady) return null;

    // Sample candidate sky pixels with comfortable margins from screen borders
    const xMin = Math.floor(ANALYSIS_W * 0.14);
    const xMax = Math.floor(ANALYSIS_W * 0.86);
    const yMin = Math.floor(ANALYSIS_H * 0.12);
    const yMax = Math.floor(ANALYSIS_H * 0.72);

    // Try fast random sampling first
    for (let attempt = 0; attempt < 36; attempt++) {
      const rx = xMin + Math.floor(Math.random() * (xMax - xMin));
      const ry = yMin + Math.floor(Math.random() * (yMax - yMin));
      if (this.skyGrid[ry * ANALYSIS_W + rx] === 1) {
        return {
          normX: (rx + 0.5) / ANALYSIS_W,
          normY: (ry + 0.5) / ANALYSIS_H,
        };
      }
    }

    // Fallback: scan all valid sky cells
    const valid = [];
    for (let y = 2; y < ANALYSIS_H - 4; y++) {
      for (let x = 4; x < ANALYSIS_W - 4; x++) {
        if (this.skyGrid[y * ANALYSIS_W + x] === 1) {
          valid.push([x, y]);
        }
      }
    }
    if (valid.length === 0) return null;
    const chosen = valid[Math.floor(Math.random() * valid.length)];
    return {
      normX: (chosen[0] + 0.5) / ANALYSIS_W,
      normY: (chosen[1] + 0.5) / ANALYSIS_H,
    };
  }

  getState() {
    return {
      skyReady: this.skyReady,
      reason: this.reason,
      reasonDetail: this.reasonDetail,
      skyRatio: this.skyRatio,
      elevationDeg: this.elevationDeg,
      hasGyro: this.hasGyro,
      gyroPermission: this.gyroPermission,
      horizonNormY: this.horizonNormY,
      isNightScene: this.isNightScene,
      maskCanvas: this.softMaskCanvas,
    };
  }
}
