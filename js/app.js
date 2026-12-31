import { FireworkAudio } from "./audio.js";
import { FireworkEngine } from "./fireworks.js";
import { PersonSegmenter } from "./personSegmenter.js";
import { ARRecorder } from "./recorder.js";
import { SkyDetector } from "./skyDetector.js";

/**
 * SkyBurst AR — Main Camera, Compositor, Video Recorder & Custom Name Controller
 */

const SHELL_TYPES = ["peony", "willow", "chrysanthemum", "saturn", "crackle"];

function formatTimer(sec) {
  const total = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(total / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}

class SkyBurstApp {
  constructor() {
    // DOM references
    this.video = document.getElementById("cameraVideo");
    this.canvas = document.getElementById("arCanvas");
    this.ctx = this.canvas.getContext("2d", { alpha: false });

    this.startOverlay = document.getElementById("startOverlay");
    this.startError = document.getElementById("startError");
    this.topHud = document.getElementById("topHud");
    this.sideRail = document.getElementById("sideRail");
    this.bottomDock = document.getElementById("bottomDock");
    this.modeSubtleTag = document.getElementById("modeSubtleTag");
    this.cameraModeLabel = document.getElementById("cameraModeLabel");
    this.personSegLabel = document.getElementById("personSegLabel");

    this.skyStatusPill = document.getElementById("skyStatusPill");
    this.skyStatusText = document.getElementById("skyStatusText");
    this.pitchBadge = document.getElementById("pitchBadge");
    this.skyGuardBanner = document.getElementById("skyGuardBanner");
    this.guardTitle = document.getElementById("guardTitle");
    this.guardSub = document.getElementById("guardSub");
    this.dockHint = document.getElementById("dockHint");
    this.tapRippleLayer = document.getElementById("tapRippleLayer");

    this.settingsDrawer = document.getElementById("settingsDrawer");
    this.sensorInfoText = document.getElementById("sensorInfoText");
    this.toggleSkyLock = document.getElementById("toggleSkyLock");
    this.togglePersonSeg = document.getElementById("togglePersonSeg");
    this.toggleDebugMask = document.getElementById("toggleDebugMask");
    this.toggleDemoMode = document.getElementById("toggleDemoMode");

    // Side rail & record controls
    this.btnAutoShow = document.getElementById("btnAutoShow");
    this.btnLaunch = document.getElementById("btnLaunch");
    this.btnNameFirework = document.getElementById("btnNameFirework");
    this.railNameLabel = document.getElementById("railNameLabel");
    this.btnFinale = document.getElementById("btnFinale");

    this.btnRecord = document.getElementById("btnRecord");
    this.recTimerPill = document.getElementById("recTimerPill");
    this.recTimerText = document.getElementById("recTimerText");
    this.clipToast = document.getElementById("clipToast");
    this.clipToastMeta = document.getElementById("clipToastMeta");
    this.btnSaveClip = document.getElementById("btnSaveClip");
    this.btnDismissClip = document.getElementById("btnDismissClip");

    // Custom Name Firework modal
    this.nameModal = document.getElementById("nameModal");
    this.customNameInput = document.getElementById("customNameInput");
    this.toggleAutoName = document.getElementById("toggleAutoName");
    this.btnLaunchCustomName = document.getElementById("btnLaunchCustomName");

    this.btnSound = document.getElementById("btnSound");
    this.iconSoundOn = document.getElementById("iconSoundOn");
    this.iconSoundOff = document.getElementById("iconSoundOff");

    // Offscreen compositing buffers
    this.bgCanvas = document.createElement("canvas");
    this.bgCtx = this.bgCanvas.getContext("2d", { alpha: false });

    this.maskedFwCanvas = document.createElement("canvas");
    this.maskedFwCtx = this.maskedFwCanvas.getContext("2d", { alpha: true });

    this.personCutoutCanvas = document.createElement("canvas");
    this.personCutoutCtx = this.personCutoutCanvas.getContext("2d", { alpha: true });

    // Subsystems
    this.audio = new FireworkAudio();
    this.fireworks = new FireworkEngine(this.audio);
    this.skyDetector = new SkyDetector();
    this.personSegmenter = new PersonSegmenter();
    this.recorder = new ARRecorder(this.canvas, this.audio);

    // App state
    this.started = false;
    this.demoMode = false;
    this.facingMode = "environment";
    this.stream = null;
    this.strictSkyLock = true;
    this.personSegEnabled = true;
    this.showDebugMask = false;
    this.soundEnabled = true;
    this.autoShow = false;
    this.nextAutoLaunchMs = 0;
    this.autoShowBurstCounter = 0;

    // Custom name firework state
    this.customName = "";
    this.customNameTheme = "gold";
    this.includeNameInAuto = true;

    this.viewportW = window.innerWidth;
    this.viewportH = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.demoStars = Array.from({ length: 75 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.62,
      r: 0.6 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2,
    }));

    this.lastFrameTime = performance.now();
    this._bindEvents();
    this._handleResize();
  }

  _bindEvents() {
    window.addEventListener("resize", () => this._handleResize());
    window.addEventListener("orientationchange", () => {
      setTimeout(() => this._handleResize(), 200);
    });

    // Launch screen buttons
    document.getElementById("btnStartBack").addEventListener("click", () => {
      this._startExperience("environment", false);
    });
    document.getElementById("btnStartFront").addEventListener("click", () => {
      this._startExperience("user", false);
    });
    document.getElementById("btnStartDemo").addEventListener("click", () => {
      this._startExperience("environment", true);
    });

    // Top HUD controls
    document.getElementById("btnFlipCam").addEventListener("click", () => {
      this._flipCamera();
    });

    this.btnSound.addEventListener("click", () => {
      this.audio.unlock();
      this.soundEnabled = !this.soundEnabled;
      this.audio.setEnabled(this.soundEnabled);
      this.btnSound.classList.toggle("active", this.soundEnabled);
      this.iconSoundOn.classList.toggle("hidden", !this.soundEnabled);
      this.iconSoundOff.classList.toggle("hidden", this.soundEnabled);
    });

    document.getElementById("btnSettings").addEventListener("click", () => {
      this.settingsDrawer.classList.toggle("hidden");
    });
    document.getElementById("btnCloseSettings").addEventListener("click", () => {
      this.settingsDrawer.classList.add("hidden");
    });

    // Settings toggles
    this.toggleSkyLock.addEventListener("change", (e) => {
      this.strictSkyLock = e.target.checked;
    });
    this.togglePersonSeg.addEventListener("change", (e) => {
      this.personSegEnabled = e.target.checked;
      if (this.personSegEnabled && this.facingMode === "user" && !this.demoMode) {
        this.personSegmenter.init();
      }
      this._updateModeLabels();
    });
    this.toggleDebugMask.addEventListener("change", (e) => {
      this.showDebugMask = e.target.checked;
    });
    this.toggleDemoMode.addEventListener("change", async (e) => {
      const wantDemo = e.target.checked;
      if (wantDemo) {
        this._stopCameraStream();
        this.demoMode = true;
        this._updateModeLabels();
      } else {
        this.demoMode = false;
        const ok = await this._openCamera(this.facingMode);
        if (!ok) {
          this.demoMode = true;
          this.toggleDemoMode.checked = true;
        }
        this._updateModeLabels();
      }
    });

    // Side rail: Auto Show
    this.btnAutoShow.addEventListener("click", () => {
      this.audio.unlock();
      this.autoShow = !this.autoShow;
      this.btnAutoShow.classList.toggle("active", this.autoShow);
      this.btnAutoShow.setAttribute("aria-pressed", String(this.autoShow));
      if (this.autoShow) {
        this.nextAutoLaunchMs = performance.now() + 180;
      }
    });

    // Side rail: Launch random realistic firework
    this.btnLaunch.addEventListener("click", () => {
      this.audio.unlock();
      const shell = SHELL_TYPES[Math.floor(Math.random() * SHELL_TYPES.length)];
      this._launchFromButton(shell);
    });

    // Side rail: Custom Name Firework modal
    this.btnNameFirework.addEventListener("click", () => {
      this.audio.unlock();
      this.settingsDrawer.classList.add("hidden");
      this.customNameInput.value = this.customName;
      this.nameModal.classList.remove("hidden");
      setTimeout(() => this.customNameInput.focus(), 60);
    });

    document.getElementById("btnCloseNameModal").addEventListener("click", () => {
      this.nameModal.classList.add("hidden");
    });

    this.nameModal.addEventListener("click", (e) => {
      if (e.target === this.nameModal) {
        this.nameModal.classList.add("hidden");
      }
    });

    // Color theme chips inside custom name modal
    document.querySelectorAll(".theme-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll(".theme-chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        this.customNameTheme = chip.dataset.theme || "gold";
      });
    });

    this.toggleAutoName.addEventListener("change", (e) => {
      this.includeNameInAuto = e.target.checked;
    });

    const submitCustomName = () => {
      this.audio.unlock();
      const text = this.customNameInput.value.trim();
      this.customName = text;
      this._updateNameBadge();
      this.nameModal.classList.add("hidden");
      if (text) {
        this._launchCustomName(text, this.customNameTheme);
      }
    };

    this.btnLaunchCustomName.addEventListener("click", submitCustomName);
    this.customNameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitCustomName();
      }
    });

    // Side rail: Finale barrage
    this.btnFinale.addEventListener("click", () => {
      this.audio.unlock();
      this._launchFinale();
    });

    // Bottom center: Camera Record button
    this.btnRecord.addEventListener("click", () => {
      this.audio.unlock();
      this._toggleRecording();
    });

    // Saved video toast controls
    this.btnSaveClip.addEventListener("click", () => {
      this.recorder.saveOrShareLastClip();
    });
    this.btnDismissClip.addEventListener("click", () => {
      this.clipToast.classList.add("hidden");
    });

    // Direct canvas tap-to-launch in sky
    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.started) return;
      if (!this.settingsDrawer.classList.contains("hidden")) {
        this.settingsDrawer.classList.add("hidden");
        return;
      }
      if (!this.nameModal.classList.contains("hidden")) return;
      this.audio.unlock();
      this._handleCanvasTap(e.clientX, e.clientY);
    });
  }

  _updateNameBadge() {
    const hasName = Boolean(this.customName);
    this.btnNameFirework.classList.toggle("has-name", hasName);
    this.railNameLabel.textContent = hasName ? this.customName.slice(0, 6).toUpperCase() : "Name";
  }

  async _toggleRecording() {
    if (!this.recorder.isSupported()) {
      this.dockHint.textContent = "Video recording isn't supported in this browser";
      return;
    }

    if (!this.recorder.isRecording) {
      this.clipToast.classList.add("hidden");
      const started = this.recorder.start();
      if (started) {
        this.btnRecord.classList.add("recording");
        this.btnRecord.setAttribute("aria-pressed", "true");
        this.btnRecord.setAttribute("aria-label", "Stop recording");
        this.recTimerPill.classList.remove("hidden");
        this.recTimerText.textContent = "00:00";
      }
    } else {
      this.btnRecord.classList.remove("recording");
      this.btnRecord.setAttribute("aria-pressed", "false");
      this.btnRecord.setAttribute("aria-label", "Start recording");
      this.recTimerPill.classList.add("hidden");

      const result = await this.recorder.stop();
      if (result && result.blob && result.blob.size > 0) {
        this.clipToastMeta.textContent = `${formatTimer(result.durationSec)} · Ready to save`;
        this.clipToast.classList.remove("hidden");
      }
    }
  }

  _handleResize() {
    this.viewportW = window.innerWidth;
    this.viewportH = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    const cw = Math.round(this.viewportW * this.dpr);
    const ch = Math.round(this.viewportH * this.dpr);

    for (const c of [this.canvas, this.bgCanvas, this.maskedFwCanvas, this.personCutoutCanvas]) {
      c.width = cw;
      c.height = ch;
    }
    this.fireworks.resize(cw, ch);
  }

  async _startExperience(initialFacing, useDemo) {
    this.startError.classList.add("hidden");
    this.audio.unlock();

    this.skyDetector.setFacingMode(initialFacing);
    await this.skyDetector.enableSensors();

    this.facingMode = initialFacing;
    this.demoMode = useDemo;
    this.toggleDemoMode.checked = useDemo;

    if (!useDemo) {
      const ok = await this._openCamera(initialFacing);
      if (!ok) return;
    }

    if (initialFacing === "user" && !useDemo && this.personSegEnabled) {
      this.personSegmenter.init();
    }

    this.started = true;
    this.startOverlay.classList.add("hidden");
    this.topHud.classList.remove("hidden");
    this.sideRail.classList.remove("hidden");
    this.bottomDock.classList.remove("hidden");
    this.modeSubtleTag.classList.remove("hidden");
    this._updateModeLabels();

    this.lastFrameTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));

    if (useDemo) {
      setTimeout(() => this._launchFromButton("chrysanthemum"), 550);
    }
  }

  async _openCamera(facingMode) {
    this._stopCameraStream();
    this.personSegmenter.reset();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this._showStartError(
        "Camera access requires HTTPS (like GitHub Pages) or localhost. You can try Demo Night Sky mode below."
      );
      return false;
    }

    const constraints = {
      audio: false,
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      this.facingMode = facingMode;
      this.skyDetector.setFacingMode(facingMode);
      return true;
    } catch {
      try {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        this.stream = fallbackStream;
        this.video.srcObject = fallbackStream;
        await this.video.play();
        this.facingMode = facingMode;
        this.skyDetector.setFacingMode(facingMode);
        return true;
      } catch (err2) {
        const msg =
          err2?.name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access in your browser settings, or try Demo Night Sky."
            : "No camera found on this device. Try Demo Night Sky to test the fireworks and sky mask!";
        this._showStartError(msg);
        return false;
      }
    }
  }

  _stopCameraStream() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.video.srcObject = null;
  }

  async _flipCamera() {
    this.audio.unlock();
    const nextFacing = this.facingMode === "environment" ? "user" : "environment";
    this.facingMode = nextFacing;
    this.skyDetector.setFacingMode(nextFacing);

    if (!this.demoMode) {
      await this._openCamera(nextFacing);
      if (nextFacing === "user" && this.personSegEnabled) {
        this.personSegmenter.init();
      }
    }
    this._updateModeLabels();
  }

  _showStartError(text) {
    this.startError.textContent = text;
    this.startError.classList.remove("hidden");
  }

  _updateModeLabels() {
    if (this.demoMode) {
      this.cameraModeLabel.textContent =
        this.facingMode === "user" ? "Demo · Front Cam" : "Demo · Back Cam";
      this.personSegLabel.classList.toggle("hidden", this.facingMode !== "user" || !this.personSegEnabled);
      this.personSegLabel.textContent = "• Behind Person ON";
      return;
    }

    this.cameraModeLabel.textContent = this.facingMode === "user" ? "Front Cam" : "Back Cam";
    const showPersonTag = this.facingMode === "user" && this.personSegEnabled;
    this.personSegLabel.classList.toggle("hidden", !showPersonTag);

    if (showPersonTag) {
      if (this.personSegmenter.status === "loading") {
        this.personSegLabel.textContent = "• Loading Person AI…";
      } else if (this.personSegmenter.status === "ready") {
        this.personSegLabel.textContent = "• Behind Person ON";
      } else if (this.personSegmenter.status === "error") {
        this.personSegLabel.textContent = "• Person AI Unavailable";
      }
    }
  }

  _pulseSkyGuard() {
    this.skyGuardBanner.style.transform = "translate(-50%, -50%) scale(1.04)";
    setTimeout(() => {
      this.skyGuardBanner.style.transform = "";
    }, 160);
  }

  _handleCanvasTap(clientX, clientY) {
    const normX = clientX / Math.max(1, this.viewportW);
    const normY = clientY / Math.max(1, this.viewportH);
    const sky = this.skyDetector.getState();

    if (this.strictSkyLock && (!sky.skyReady || !this.skyDetector.isSkyPoint(normX, normY))) {
      this._spawnTapRipple(clientX, clientY, true);
      return;
    }

    this._spawnTapRipple(clientX, clientY, false);
    const randomShell = SHELL_TYPES[Math.floor(Math.random() * SHELL_TYPES.length)];
    this.fireworks.launch(normX * this.canvas.width, normY * this.canvas.height, randomShell);
  }

  _launchFromButton(shellType) {
    const target = this.skyDetector.pickSkyTarget();
    if (!target) {
      this._pulseSkyGuard();
      return;
    }

    this.fireworks.launch(
      target.normX * this.canvas.width,
      target.normY * this.canvas.height,
      shellType
    );
  }

  _launchCustomName(text, theme = "gold") {
    const target = this.skyDetector.pickSkyTarget();
    if (!target) {
      this._pulseSkyGuard();
      return;
    }

    // Bias name burst slightly toward the upper center of detected sky for crisp readability
    const centeredX = target.normX * 0.45 + 0.5 * 0.55;
    const upperY = Math.min(target.normY, 0.42);
    const useX = this.skyDetector.isSkyPoint(centeredX, upperY) ? centeredX : target.normX;
    const useY = this.skyDetector.isSkyPoint(centeredX, upperY) ? upperY : target.normY;

    this.fireworks.launchText(
      useX * this.canvas.width,
      useY * this.canvas.height,
      text,
      theme
    );
  }

  _launchFinale() {
    if (!this.skyDetector.getState().skyReady) {
      this._pulseSkyGuard();
      return;
    }
    this.audio.playFinale();
    const sequence = ["peony", "willow", "saturn", "chrysanthemum", "crackle", "willow", "chrysanthemum"];
    sequence.forEach((shell, i) => {
      setTimeout(() => {
        if (!this.started) return;
        const target = this.skyDetector.pickSkyTarget();
        if (target) {
          this.fireworks.launch(
            target.normX * this.canvas.width,
            target.normY * this.canvas.height,
            shell
          );
        }
      }, i * 240);
    });

    // If the user configured a custom name, fire it proudly right in the finale climax!
    if (this.customName) {
      setTimeout(() => {
        if (this.started && this.skyDetector.getState().skyReady) {
          this._launchCustomName(this.customName, this.customNameTheme);
        }
      }, 920);
    }
  }

  _spawnTapRipple(x, y, blocked) {
    const el = document.createElement("div");
    el.className = blocked ? "tap-ripple blocked" : "tap-ripple";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.tapRippleLayer.appendChild(el);
    setTimeout(() => el.remove(), 550);
  }

  _getVideoCoverRect(vw, vh, cw, ch) {
    const videoAspect = vw / Math.max(1, vh);
    const canvasAspect = cw / Math.max(1, ch);
    let sx = 0, sy = 0, sw = vw, sh = vh;

    if (videoAspect > canvasAspect) {
      sw = vh * canvasAspect;
      sx = (vw - sw) * 0.5;
    } else {
      sh = vw / canvasAspect;
      sy = (vh - sh) * 0.5;
    }
    return { sx, sy, sw, sh };
  }

  _drawCameraBackground() {
    const cw = this.bgCanvas.width;
    const ch = this.bgCanvas.height;
    const bctx = this.bgCtx;

    if (this.demoMode) {
      this._drawDemoNightScene(bctx, cw, ch);
      return null;
    }

    if (this.video.readyState < 2 || this.video.videoWidth === 0) {
      bctx.fillStyle = "#05070d";
      bctx.fillRect(0, 0, cw, ch);
      return null;
    }

    const crop = this._getVideoCoverRect(this.video.videoWidth, this.video.videoHeight, cw, ch);
    const mirror = this.facingMode === "user";

    bctx.save();
    if (mirror) {
      bctx.translate(cw, 0);
      bctx.scale(-1, 1);
    }
    bctx.drawImage(this.video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, cw, ch);
    bctx.restore();

    return { crop, mirror };
  }

  _drawDemoNightScene(ctx, w, h) {
    const horizonY = h * 0.72;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, "#050a18");
    skyGrad.addColorStop(0.58, "#0c1833");
    skyGrad.addColorStop(1, "#1e2e52");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, horizonY);

    const t = performance.now() * 0.0016;
    for (const s of this.demoStars) {
      const a = 0.28 + 0.42 * Math.sin(t + s.phase);
      ctx.fillStyle = `rgba(220, 235, 255, ${a})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r * this.dpr, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "#12192b";
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(w * 0.16, horizonY - h * 0.05);
    ctx.lineTo(w * 0.36, horizonY - h * 0.015);
    ctx.lineTo(w * 0.62, horizonY - h * 0.065);
    ctx.lineTo(w * 0.84, horizonY - h * 0.025);
    ctx.lineTo(w, horizonY - h * 0.05);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    const buildings = [
      [0.0, 0.09, 0.15],
      [0.08, 0.07, 0.21],
      [0.14, 0.08, 0.12],
      [0.21, 0.06, 0.18],
      [0.26, 0.09, 0.10],
      [0.68, 0.08, 0.13],
      [0.75, 0.07, 0.23],
      [0.81, 0.09, 0.16],
      [0.89, 0.11, 0.19],
    ];

    for (const [bx, bw, bh] of buildings) {
      const rx = bx * w;
      const rw = bw * w;
      const rh = bh * h;
      const ry = horizonY - rh + h * 0.03;

      ctx.fillStyle = "#181d2b";
      ctx.fillRect(rx, ry, rw, rh + h * 0.3);

      ctx.fillStyle = "rgba(255, 224, 150, 0.52)";
      const cols = Math.max(2, Math.floor(rw / (11 * this.dpr)));
      const rows = Math.max(3, Math.floor(rh / (14 * this.dpr)));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if ((r * 7 + c * 13 + Math.floor(bx * 100)) % 5 < 2) {
            ctx.fillRect(
              rx + 4 * this.dpr + c * ((rw - 8 * this.dpr) / cols),
              ry + 6 * this.dpr + r * ((rh - 10 * this.dpr) / rows),
              4 * this.dpr,
              5 * this.dpr
            );
          }
        }
      }
    }

    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    groundGrad.addColorStop(0, "#1d2230");
    groundGrad.addColorStop(1, "#0d1017");
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, horizonY + h * 0.02, w, h - horizonY);
  }

  _drawDemoPersonForeground(ctx, w, h) {
    const cx = w * 0.5;
    const headY = h * 0.54;
    const headR = Math.min(w, h) * 0.105;

    ctx.save();
    const grad = ctx.createLinearGradient(cx, headY - headR, cx, h);
    grad.addColorStop(0, "#1c2233");
    grad.addColorStop(1, "#0b0e17");
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(cx - headR * 2.5, h);
    ctx.quadraticCurveTo(cx - headR * 2.1, headY + headR * 1.15, cx - headR * 0.55, headY + headR * 0.95);
    ctx.lineTo(cx + headR * 0.55, headY + headR * 0.95);
    ctx.quadraticCurveTo(cx + headR * 2.1, headY + headR * 1.15, cx + headR * 2.5, h);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(cx, headY, headR * 0.86, headR * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 215, 165, 0.25)";
    ctx.lineWidth = 2 * this.dpr;
    ctx.stroke();
    ctx.restore();
  }

  _updateHud(skyState, personPresent) {
    this.skyStatusPill.classList.remove("status-ready", "status-blocked", "status-checking");
    if (skyState.skyReady) {
      this.skyStatusPill.classList.add("status-ready");
      this.skyStatusText.textContent = skyState.reasonDetail;
    } else if (skyState.reason === "ground" || skyState.reason === "no_sky") {
      this.skyStatusPill.classList.add("status-blocked");
      this.skyStatusText.textContent = skyState.reasonDetail;
    } else {
      this.skyStatusPill.classList.add("status-checking");
      this.skyStatusText.textContent = "Scanning sky…";
    }

    if (skyState.hasGyro && !this.demoMode) {
      this.pitchBadge.classList.remove("hidden");
      const deg = Math.round(skyState.elevationDeg);
      this.pitchBadge.textContent = `${deg >= 0 ? "+" : ""}${deg}°`;
      this.sensorInfoText.textContent = `Gyroscope active · Pitch ${deg}° · Sky ${Math.round(skyState.skyRatio * 100)}%`;
    } else {
      this.pitchBadge.classList.add("hidden");
      this.sensorInfoText.textContent = this.demoMode
        ? `Demo Night Sky · Sky area ${Math.round(skyState.skyRatio * 100)}%`
        : `Visual Sky Detection · Sky ${Math.round(skyState.skyRatio * 100)}%`;
    }

    if (this.recorder.isRecording) {
      this.recTimerText.textContent = formatTimer(this.recorder.getElapsedSeconds());
    }

    const blocked = this.strictSkyLock && !skyState.skyReady;
    this.skyGuardBanner.classList.toggle("hidden", !blocked);
    this.sideRail.classList.toggle("sky-blocked", blocked);

    if (blocked) {
      if (skyState.reason === "ground") {
        this.guardTitle.textContent = "Point Camera Up at the Sky";
        this.guardSub.textContent = "Camera is angled toward the ground";
      } else {
        this.guardTitle.textContent = "No Clear Sky Detected";
        this.guardSub.textContent = "Aim at open sky away from walls or floor";
      }
      this.dockHint.textContent = "Aim at open sky to unlock fireworks";
    } else if (this.recorder.isRecording) {
      this.dockHint.textContent = "Recording live AR display · Tap red button to stop";
    } else if (this.facingMode === "user" && personPresent) {
      this.dockHint.textContent = "Behind-person active · Tap sky or press Record";
    } else {
      this.dockHint.textContent = "Tap sky to launch · Press center to record";
    }

    this._updateModeLabels();
  }

  _loop(nowMs) {
    const dt = (nowMs - this.lastFrameTime) / 1000;
    this.lastFrameTime = nowMs;

    const cw = this.canvas.width;
    const ch = this.canvas.height;

    // 1. Draw camera feed (or simulated night skyline) into bgCanvas
    const videoInfo = this._drawCameraBackground();

    // 2. Front-cam AI person segmentation + cutout preparation
    let hasPersonMask = false;
    if (!this.demoMode && this.facingMode === "user" && this.personSegEnabled) {
      hasPersonMask = this.personSegmenter.processVideo(this.video, nowMs);
      if (hasPersonMask && videoInfo && this.personSegmenter.hasMask) {
        this._preparePersonCutout(videoInfo, cw, ch);
      }
    } else if (this.demoMode && this.facingMode === "user" && this.personSegEnabled) {
      hasPersonMask = true;
    }

    // 3. Analyze sky mask
    const skyState = this.skyDetector.analyzeFrame(this.bgCanvas, {
      strictSkyLock: this.strictSkyLock,
      demoMode: this.demoMode,
      personPresent: hasPersonMask,
      personOverlayCanvas: !this.demoMode && hasPersonMask ? this.personCutoutCanvas : null,
    });

    // 4. Auto Show scheduler (mixes custom name fireworks every 4th burst when configured!)
    if (this.autoShow && skyState.skyReady && nowMs >= this.nextAutoLaunchMs) {
      this.autoShowBurstCounter++;
      if (this.customName && this.includeNameInAuto && this.autoShowBurstCounter % 4 === 0) {
        this._launchCustomName(this.customName, this.customNameTheme);
        this.nextAutoLaunchMs = nowMs + 2200 + Math.random() * 800;
      } else {
        const shell = SHELL_TYPES[Math.floor(Math.random() * SHELL_TYPES.length)];
        this._launchFromButton(shell);
        this.nextAutoLaunchMs = nowMs + 850 + Math.random() * 1100;
      }
    }

    // 5. Update fireworks physics
    this.fireworks.update(dt);

    // 6. Composite Layer 1: Background video
    this.ctx.drawImage(this.bgCanvas, 0, 0);

    // 7. Composite Layer 2: Fireworks strictly clipped to sky mask
    if (skyState.skyReady && this.fireworks.getActiveCount() > 0) {
      const fwCanvas = this.fireworks.render();
      const mctx = this.maskedFwCtx;
      mctx.clearRect(0, 0, cw, ch);
      mctx.globalCompositeOperation = "source-over";
      mctx.drawImage(fwCanvas, 0, 0);

      if (this.strictSkyLock) {
        mctx.globalCompositeOperation = "destination-in";
        mctx.drawImage(skyState.maskCanvas, 0, 0, cw, ch);
        mctx.globalCompositeOperation = "source-over";
      }

      this.ctx.save();
      this.ctx.globalCompositeOperation = "lighter";
      this.ctx.drawImage(this.maskedFwCanvas, 0, 0);
      this.ctx.restore();
    }

    // 8. Composite Layer 3 (Front Cam): Place segmented person ON TOP of fireworks
    if (hasPersonMask) {
      if (this.demoMode) {
        this._drawDemoPersonForeground(this.ctx, cw, ch);
      } else if (videoInfo && this.personSegmenter.hasMask) {
        this.ctx.drawImage(this.personCutoutCanvas, 0, 0);
      }
    }

    // 9. Optional debug overlay
    if (this.showDebugMask) {
      this._drawDebugOverlay(skyState, videoInfo, hasPersonMask);
    }

    // 10. Refresh HUD state
    this._updateHud(skyState, hasPersonMask);

    requestAnimationFrame((t) => this._loop(t));
  }

  _preparePersonCutout(videoInfo, cw, ch) {
    const pctx = this.personCutoutCtx;
    const mCanvas = this.personSegmenter.maskCanvas;
    const { crop, mirror } = videoInfo;

    const scaleX = mCanvas.width / Math.max(1, this.video.videoWidth);
    const scaleY = mCanvas.height / Math.max(1, this.video.videoHeight);

    pctx.clearRect(0, 0, cw, ch);
    pctx.save();
    pctx.globalCompositeOperation = "source-over";
    if (mirror) {
      pctx.translate(cw, 0);
      pctx.scale(-1, 1);
    }
    pctx.filter = "blur(1.5px)";
    pctx.drawImage(
      mCanvas,
      crop.sx * scaleX,
      crop.sy * scaleY,
      crop.sw * scaleX,
      crop.sh * scaleY,
      0,
      0,
      cw,
      ch
    );
    pctx.filter = "none";
    pctx.globalCompositeOperation = "source-in";
    pctx.drawImage(this.video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, cw, ch);
    pctx.restore();
  }

  _drawDebugOverlay(skyState, videoInfo, hasPersonMask) {
    const cw = this.canvas.width;
    const ch = this.canvas.height;

    this.maskedFwCtx.clearRect(0, 0, cw, ch);
    this.maskedFwCtx.globalCompositeOperation = "source-over";
    this.maskedFwCtx.fillStyle = "rgba(34, 211, 238, 0.28)";
    this.maskedFwCtx.fillRect(0, 0, cw, ch);
    this.maskedFwCtx.globalCompositeOperation = "destination-in";
    this.maskedFwCtx.drawImage(skyState.maskCanvas, 0, 0, cw, ch);
    this.maskedFwCtx.globalCompositeOperation = "source-over";
    this.ctx.drawImage(this.maskedFwCanvas, 0, 0);

    if (skyState.hasGyro && !this.demoMode) {
      const hy = skyState.horizonNormY * ch;
      this.ctx.save();
      this.ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
      this.ctx.lineWidth = 2 * this.dpr;
      this.ctx.setLineDash([8 * this.dpr, 6 * this.dpr]);
      this.ctx.beginPath();
      this.ctx.moveTo(0, hy);
      this.ctx.lineTo(cw, hy);
      this.ctx.stroke();
      this.ctx.restore();
    }

    if (hasPersonMask && !this.demoMode && videoInfo && this.personSegmenter.hasMask) {
      const mCanvas = this.personSegmenter.maskCanvas;
      const { crop, mirror } = videoInfo;
      const scaleX = mCanvas.width / Math.max(1, this.video.videoWidth);
      const scaleY = mCanvas.height / Math.max(1, this.video.videoHeight);

      this.personCutoutCtx.clearRect(0, 0, cw, ch);
      this.personCutoutCtx.save();
      if (mirror) {
        this.personCutoutCtx.translate(cw, 0);
        this.personCutoutCtx.scale(-1, 1);
      }
      this.personCutoutCtx.drawImage(
        mCanvas,
        crop.sx * scaleX,
        crop.sy * scaleY,
        crop.sw * scaleX,
        crop.sh * scaleY,
        0,
        0,
        cw,
        ch
      );
      this.personCutoutCtx.globalCompositeOperation = "source-in";
      this.personCutoutCtx.fillStyle = "rgba(244, 114, 182, 0.35)";
      this.personCutoutCtx.fillRect(0, 0, cw, ch);
      this.personCutoutCtx.restore();
      this.ctx.drawImage(this.personCutoutCanvas, 0, 0);
    }
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new SkyBurstApp();
});
