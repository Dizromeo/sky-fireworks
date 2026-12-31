/**
 * Realistic 3D-projected physics firework engine + Custom Name Text-Burst fireworks.
 * Renders onto a transparent offscreen canvas so the AR compositor can
 * strictly mask it to the sky and place people in front of it.
 */

const PALETTES = {
  peony: [
    [348, 22, 48],
    [198, 222, 48],
    [292, 330, 50],
    [142, 168, 52],
  ],
  willow: [
    [40, 34, 46],
    [36, 28, 44],
  ],
  chrysanthemum: [
    [200, 345, 46],
    [45, 18, 210],
    [325, 275, 48],
    [155, 195, 44],
  ],
  saturn: [
    [275, 46, 320],
    [195, 38, 160],
    [345, 48, 200],
  ],
  crackle: [
    [44, 30, 55],
    [210, 46, 340],
  ],
};

const TEXT_THEMES = {
  gold: { mode: "solid", hue: 43, sat: 98, light: 70, flashHue: 42 },
  cyan: { mode: "solid", hue: 196, sat: 98, light: 68, flashHue: 196 },
  rose: { mode: "solid", hue: 342, sat: 96, light: 68, flashHue: 342 },
  violet: { mode: "solid", hue: 278, sat: 95, light: 72, flashHue: 278 },
  rainbow: { mode: "rainbow", hue: 45, sat: 98, light: 68, flashHue: 46 },
};

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

class Rocket {
  constructor(startX, startY, targetX, targetY, type, scale, customMeta = null) {
    this.x = startX;
    this.y = startY;
    this.targetX = targetX;
    this.targetY = targetY;
    this.type = type;
    this.scale = scale;
    this.customMeta = customMeta;

    const flightTime = type === "text" ? rand(0.68, 0.85) : rand(0.62, 0.92);
    const gravity = 280 * scale;
    this.gravity = gravity;
    this.vx = (targetX - startX) / flightTime;
    this.vy = (targetY - startY - 0.5 * gravity * flightTime * flightTime) / flightTime;
    this.flightTime = flightTime;
    this.elapsed = 0;

    this.hue =
      type === "text"
        ? (TEXT_THEMES[customMeta?.theme]?.flashHue ?? 43)
        : pick(PALETTES[type] || PALETTES.peony)[0];
    this.trail = [];
    this.dead = false;
  }

  update(dt, emitSpark) {
    this.elapsed += dt;
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 10) this.trail.shift();

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vy += this.gravity * dt;

    if (Math.random() < 0.85) {
      emitSpark(
        this.x + rand(-1.5, 1.5),
        this.y + rand(-1.5, 1.5),
        this.vx * 0.08 + rand(-18, 18),
        this.vy * 0.1 + rand(10, 45)
      );
    }

    if (this.elapsed >= this.flightTime || this.vy > 25 * this.scale) {
      this.dead = true;
    }
  }

  draw(ctx) {
    if (this.trail.length < 2) return;
    ctx.save();
    ctx.lineCap = "round";
    for (let i = 1; i < this.trail.length; i++) {
      const a = i / this.trail.length;
      ctx.strokeStyle = `hsla(42, 100%, ${65 + a * 30}%, ${a * 0.85})`;
      ctx.lineWidth = Math.max(1.2, a * 2.8 * this.scale);
      ctx.beginPath();
      ctx.moveTo(this.trail[i - 1].x, this.trail[i - 1].y);
      ctx.lineTo(this.trail[i].x, this.trail[i].y);
      ctx.stroke();
    }

    const grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, 7 * this.scale);
    grad.addColorStop(0, "rgba(255, 252, 235, 1)");
    grad.addColorStop(0.4, "rgba(255, 200, 110, 0.8)");
    grad.addColorStop(1, "rgba(255, 150, 40, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(this.x, this.y, 7 * this.scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

class Particle {
  constructor(opts) {
    this.x = opts.x;
    this.y = opts.y;
    this.vx = opts.vx;
    this.vy = opts.vy;
    this.drag = opts.drag ?? 0.965;
    this.gravity = opts.gravity ?? 85;
    this.hue = opts.hue;
    this.sat = opts.sat ?? 96;
    this.light = opts.light ?? 64;
    this.size = opts.size ?? 2.2;
    this.life = opts.life ?? 1.4;
    this.age = 0;
    this.trailLen = opts.trailLen ?? 6;
    this.history = [{ x: opts.x, y: opts.y }];
    this.twinkle = opts.twinkle ?? false;
    this.crackleAt = opts.crackleAt ?? 0;
    this.hasCrackled = false;
    this.isEmber = opts.isEmber ?? false;
  }

  update(dt, windX, spawnCrackle) {
    this.age += dt;
    const frameDrag = Math.pow(this.drag, dt * 60);
    this.vx = this.vx * frameDrag + windX * dt;
    this.vy = this.vy * frameDrag + this.gravity * dt;

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    if (this.trailLen > 1) {
      this.history.push({ x: this.x, y: this.y });
      if (this.history.length > this.trailLen) this.history.shift();
    }

    if (this.crackleAt > 0 && !this.hasCrackled && this.age >= this.crackleAt) {
      this.hasCrackled = true;
      spawnCrackle(this.x, this.y, this.hue);
    }

    return this.age < this.life;
  }

  draw(ctx) {
    const t = this.age / this.life;
    let alpha = 1 - Math.pow(t, 1.65);

    if (this.twinkle && t > 0.35) {
      const flicker = 0.45 + 0.55 * Math.sin(this.age * 38 + this.hue);
      alpha *= flicker;
    }

    if (alpha <= 0.015) return;

    const light =
      t < 0.16
        ? Math.min(98, this.light + (1 - t / 0.16) * 34)
        : Math.max(42, this.light - t * 14);

    if (this.history.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(this.history[0].x, this.history[0].y);
      for (let i = 1; i < this.history.length; i++) {
        ctx.lineTo(this.history[i].x, this.history[i].y);
      }
      ctx.strokeStyle = `hsla(${this.hue}, ${this.sat}%, ${light}%, ${alpha * 0.88})`;
      ctx.lineWidth = Math.max(0.9, this.size * (1 - t * 0.45));
      ctx.lineCap = "round";
      ctx.stroke();
    }

    if (!this.isEmber && alpha > 0.12) {
      const r = this.size * (1.25 - t * 0.5);
      ctx.fillStyle = `hsla(${this.hue}, ${Math.min(100, this.sat)}%, ${Math.min(98, light + 18)}%, ${alpha})`;
      ctx.beginPath();
      ctx.arc(this.x, this.y, Math.max(0.8, r), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Pyrotechnic letter-forming star particle:
 * Bursts explosively outward from the shell apex to its exact glyph coordinate,
 * glitters legibly in the sky, then gracefully drifts downward like real embers.
 */
class TextSparkParticle {
  constructor(opts) {
    this.originX = opts.originX;
    this.originY = opts.originY;
    this.x = opts.originX;
    this.y = opts.originY;
    this.targetX = opts.targetX;
    this.targetY = opts.targetY;
    this.hue = opts.hue;
    this.sat = opts.sat ?? 98;
    this.light = opts.light ?? 70;
    this.size = opts.size ?? 2.3;
    this.expandDur = opts.expandDur ?? 0.36;
    this.holdDur = opts.holdDur ?? 1.75;
    this.life = opts.life ?? 3.15;
    this.age = 0;

    // Gentle drift & fall velocity after the name finishes holding
    this.driftVx = rand(-14, 14);
    this.driftVy = rand(6, 26);
    this.gravity = opts.gravity ?? 44;
    this.jitterPhase = Math.random() * Math.PI * 2;
    this.history = [{ x: this.x, y: this.y }];
  }

  update(dt, windX) {
    this.age += dt;
    if (this.age < this.expandDur) {
      // Explosive fast burst outward into exact letter shape (cubic ease-out)
      const p = this.age / this.expandDur;
      const ease = 1 - Math.pow(1 - p, 3);
      this.x = this.originX + (this.targetX - this.originX) * ease;
      this.y = this.originY + (this.targetY - this.originY) * ease;
    } else if (this.age < this.expandDur + this.holdDur) {
      // Hold crisp readable shape in the sky with micro-shimmer & tiny air float
      const holdT = this.age - this.expandDur;
      const micro = Math.sin(this.age * 16 + this.jitterPhase) * 0.45;
      this.x = this.targetX + windX * holdT * 0.25 + micro;
      this.y = this.targetY + holdT * 6.5;
    } else {
      // Graceful gravity cascade as the letters dissolve into falling golden sparks
      this.driftVx += windX * dt * 0.5;
      this.driftVy += this.gravity * dt;
      this.x += this.driftVx * dt;
      this.y += this.driftVy * dt;
    }

    this.history.push({ x: this.x, y: this.y });
    if (this.history.length > 5) this.history.shift();
    return this.age < this.life;
  }

  draw(ctx) {
    const t = this.age / this.life;
    let alpha;
    if (this.age < this.expandDur * 0.5) {
      alpha = Math.min(1, this.age / (this.expandDur * 0.35));
    } else if (this.age < this.expandDur + this.holdDur) {
      // Sparkling shimmer while readable
      alpha = 0.78 + 0.22 * Math.sin(this.age * 32 + this.jitterPhase);
    } else {
      const fadeT = (this.age - (this.expandDur + this.holdDur)) / Math.max(0.1, this.life - (this.expandDur + this.holdDur));
      alpha = (1 - Math.pow(fadeT, 1.4)) * (0.6 + 0.4 * Math.sin(this.age * 42 + this.jitterPhase));
    }

    if (alpha <= 0.02) return;

    const hotBoost = t < 0.22 ? (1 - t / 0.22) * 28 : 0;
    const light = Math.min(98, this.light + hotBoost);

    // Subtle spark tail during expansion and fall
    if (this.history.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(this.history[0].x, this.history[0].y);
      for (let i = 1; i < this.history.length; i++) {
        ctx.lineTo(this.history[i].x, this.history[i].y);
      }
      ctx.strokeStyle = `hsla(${this.hue}, ${this.sat}%, ${light}%, ${alpha * 0.6})`;
      ctx.lineWidth = Math.max(0.9, this.size * 0.75);
      ctx.lineCap = "round";
      ctx.stroke();
    }

    // Crisp bright star core
    const r = this.size * (this.age < this.expandDur + this.holdDur ? 1.1 : 0.85);
    ctx.fillStyle = `hsla(${this.hue}, ${this.sat}%, ${Math.min(99, light + 16)}%, ${alpha})`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, Math.max(0.9, r), 0, Math.PI * 2);
    ctx.fill();
  }
}

class SkyFlash {
  constructor(x, y, hue, radius) {
    this.x = x;
    this.y = y;
    this.hue = hue;
    this.radius = radius;
    this.age = 0;
    this.life = 0.36;
  }

  update(dt) {
    this.age += dt;
    return this.age < this.life;
  }

  draw(ctx) {
    const t = this.age / this.life;
    const alpha = (1 - t) * (1 - t) * 0.42;
    const r = this.radius * (0.65 + t * 0.55);
    const grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, r);
    grad.addColorStop(0, `hsla(${this.hue}, 85%, 90%, ${alpha * 1.3})`);
    grad.addColorStop(0.35, `hsla(${this.hue}, 90%, 62%, ${alpha * 0.65})`);
    grad.addColorStop(1, `hsla(${this.hue}, 90%, 50%, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

export class FireworkEngine {
  constructor(audio) {
    this.audio = audio;
    this.rockets = [];
    this.particles = [];
    this.textParticles = [];
    this.flashes = [];
    this.width = 1280;
    this.height = 720;
    this.windX = 6;

    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d", { alpha: true });

    // Offscreen rasterizer for custom name fireworks
    this.textCanvas = document.createElement("canvas");
    this.textCtx = this.textCanvas.getContext("2d", { willReadFrequently: true });
  }

  resize(width, height) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (this.width === w && this.height === h) return;
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;
  }

  clear() {
    this.rockets.length = 0;
    this.particles.length = 0;
    this.textParticles.length = 0;
    this.flashes.length = 0;
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  getActiveCount() {
    return this.rockets.length + this.particles.length + this.textParticles.length;
  }

  launch(targetX, targetY, type = "chrysanthemum") {
    const scale = Math.min(this.width, this.height) / 560;
    const clampedScale = Math.max(0.75, Math.min(1.55, scale));

    const startX = targetX + rand(-this.width * 0.12, this.width * 0.12);
    const startY = this.height * rand(0.92, 1.03);

    this.rockets.push(new Rocket(startX, startY, targetX, targetY, type, clampedScale));

    const pan = (targetX / Math.max(1, this.width)) * 2 - 1;
    this.audio?.playLaunch(pan);
  }

  /** Launch a custom pyrotechnic shell that explodes into a glowing name in the sky */
  launchText(targetX, targetY, rawText, theme = "gold") {
    const clean = String(rawText || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 22)
      .toUpperCase();
    if (!clean) return;

    const scale = Math.min(this.width, this.height) / 560;
    const clampedScale = Math.max(0.75, Math.min(1.55, scale));

    // Keep text centered enough horizontally so the full name stays inside the sky frame
    const safeX = Math.max(this.width * 0.24, Math.min(this.width * 0.76, targetX));
    const safeY = Math.max(this.height * 0.16, Math.min(this.height * 0.56, targetY));

    const startX = safeX + rand(-this.width * 0.08, this.width * 0.08);
    const startY = this.height * rand(0.92, 1.02);

    this.rockets.push(
      new Rocket(startX, startY, safeX, safeY, "text", clampedScale, {
        text: clean,
        theme,
      })
    );

    const pan = (safeX / Math.max(1, this.width)) * 2 - 1;
    this.audio?.playLaunch(pan);
  }

  _sampleTextPoints(text) {
    // Split long multi-word names onto 2 balanced lines for crisp readability on vertical phones
    let lines = [text];
    if (text.length > 9 && text.includes(" ")) {
      const words = text.split(" ");
      let line1 = "";
      let line2 = "";
      for (const w of words) {
        if (!line1 || (line1.length + w.length + 1 <= Math.ceil(text.length * 0.58) && !line2)) {
          line1 = line1 ? `${line1} ${w}` : w;
        } else {
          line2 = line2 ? `${line2} ${w}` : w;
        }
      }
      if (line1 && line2) lines = [line1, line2];
    }

    const tc = this.textCanvas;
    const tctx = this.textCtx;
    const fontSize = 68;
    const padX = 24;
    const padY = 20;
    const lineHeight = Math.round(fontSize * 1.15);

    tctx.font = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif`;
    const maxLineW = Math.max(...lines.map((ln) => tctx.measureText(ln).width), 40);

    tc.width = Math.ceil(maxLineW + padX * 2);
    tc.height = Math.ceil(lines.length * lineHeight + padY * 2);

    tctx.clearRect(0, 0, tc.width, tc.height);
    tctx.fillStyle = "#ffffff";
    tctx.textAlign = "center";
    tctx.textBaseline = "middle";
    tctx.font = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif`;

    lines.forEach((ln, idx) => {
      const ly = padY + lineHeight * (idx + 0.5);
      tctx.fillText(ln, tc.width * 0.5, ly);
    });

    const data = tctx.getImageData(0, 0, tc.width, tc.height).data;
    const rawPts = [];
    const step = 3;
    for (let y = 0; y < tc.height; y += step) {
      for (let x = 0; x < tc.width; x += step) {
        if (data[(y * tc.width + x) * 4 + 3] > 140) {
          rawPts.push({
            nx: (x - tc.width * 0.5) / Math.max(1, tc.width),
            ny: (y - tc.height * 0.5) / Math.max(1, tc.height),
            u: x / Math.max(1, tc.width),
          });
        }
      }
    }

    // Cap particle density smoothly for 60fps mobile phones while preserving crisp letter outlines
    const maxPts = 360;
    let pts = rawPts;
    if (rawPts.length > maxPts) {
      const stride = rawPts.length / maxPts;
      pts = [];
      for (let i = 0; i < maxPts; i++) {
        pts.push(rawPts[Math.floor(i * stride)]);
      }
    }

    return {
      points: pts,
      aspect: tc.width / Math.max(1, tc.height),
    };
  }

  _explodeText(rocket) {
    const { x, y, scale, customMeta } = rocket;
    const text = customMeta?.text || "SKY";
    const themeDef = TEXT_THEMES[customMeta?.theme] || TEXT_THEMES.gold;

    this.flashes.push(new SkyFlash(x, y, themeDef.flashHue, 175 * scale));

    const pan = (x / Math.max(1, this.width)) * 2 - 1;
    this.audio?.playExplosion(1.12, pan, true);

    const { points, aspect } = this._sampleTextPoints(text);

    // Fit nicely inside 78% of viewport width and 34% of viewport height
    const maxW = this.width * 0.78;
    const maxH = this.height * 0.3;
    let renderW = Math.min(maxW, (130 + text.length * 36) * scale);
    let renderH = renderW / Math.max(0.4, aspect);
    if (renderH > maxH) {
      renderH = maxH;
      renderW = renderH * aspect;
    }

    // Keep within horizontal screen padding
    const halfW = renderW * 0.5;
    const centerX = Math.max(halfW + 18 * scale, Math.min(this.width - halfW - 18 * scale, x));

    for (const pt of points) {
      const tx = centerX + pt.nx * renderW + rand(-1.2, 1.2);
      const ty = y + pt.ny * renderH + rand(-1.2, 1.2);
      const hue =
        themeDef.mode === "rainbow"
          ? (pt.u * 300 + 15) % 360
          : themeDef.hue + rand(-10, 10);

      this.textParticles.push(
        new TextSparkParticle({
          originX: centerX,
          originY: y,
          targetX: tx,
          targetY: ty,
          hue,
          sat: themeDef.sat,
          light: themeDef.light,
          size: rand(1.9, 2.8) * scale,
          expandDur: rand(0.32, 0.44),
          holdDur: rand(1.75, 2.15),
          life: rand(3.0, 3.6),
          gravity: 48 * scale,
        })
      );
    }

    // Add a subtle pyrotechnic halo ring of outer sparks so the burst feels truly organic
    const haloCount = 36;
    for (let i = 0; i < haloCount; i++) {
      const dir = this._randomSphereDir();
      const spd = rand(140, 230) * scale;
      this.particles.push(
        new Particle({
          x: centerX,
          y,
          vx: dir.x * spd,
          vy: dir.y * spd,
          drag: 0.945,
          gravity: 85 * scale,
          hue: themeDef.flashHue + rand(-14, 14),
          sat: 92,
          light: 74,
          size: rand(1.4, 2.1) * scale,
          life: rand(0.8, 1.35),
          trailLen: 5,
          twinkle: true,
        })
      );
    }
  }

  _explode(rocket) {
    if (rocket.type === "text") {
      this._explodeText(rocket);
      return;
    }

    const { x, y, type, scale } = rocket;
    const palette = pick(PALETTES[type] || PALETTES.peony);
    const mainHue = palette[0];
    const accentHue = palette[1];
    const coreHue = palette[2];

    this.flashes.push(new SkyFlash(x, y, mainHue, 145 * scale));

    const pan = (x / Math.max(1, this.width)) * 2 - 1;
    this.audio?.playExplosion(
      type === "willow" ? 1.15 : 0.95,
      pan,
      type === "crackle" || type === "willow"
    );

    const budgetFactor = this.particles.length > 900 ? 0.65 : 1.0;

    if (type === "peony") {
      const count = Math.round(92 * budgetFactor);
      const baseSpeed = rand(185, 235) * scale;
      for (let i = 0; i < count; i++) {
        const dir = this._randomSphereDir();
        const speed =
          baseSpeed * rand(0.78, 1.06) * (0.45 + 0.55 * Math.sqrt(1 - dir.z * dir.z * 0.45));
        this.particles.push(
          new Particle({
            x,
            y,
            vx: dir.x * speed,
            vy: dir.y * speed,
            drag: 0.955,
            gravity: 78 * scale,
            hue: Math.random() < 0.72 ? mainHue + rand(-10, 10) : accentHue + rand(-8, 8),
            sat: 96,
            light: 64,
            size: rand(2.1, 3.2) * scale,
            life: rand(1.15, 1.75),
            trailLen: 5,
            twinkle: true,
          })
        );
      }
      this._spawnCore(x, y, coreHue, 24 * budgetFactor, 75 * scale, scale);
    } else if (type === "willow") {
      const count = Math.round(105 * budgetFactor);
      const baseSpeed = rand(165, 215) * scale;
      for (let i = 0; i < count; i++) {
        const dir = this._randomSphereDir();
        const speed = baseSpeed * rand(0.65, 1.05);
        this.particles.push(
          new Particle({
            x,
            y,
            vx: dir.x * speed,
            vy: dir.y * speed - 18 * scale,
            drag: 0.946,
            gravity: 118 * scale,
            hue: mainHue + rand(-6, 8),
            sat: 92,
            light: 68,
            size: rand(1.8, 2.6) * scale,
            life: rand(2.05, 2.95),
            trailLen: 12,
            twinkle: true,
          })
        );
      }
    } else if (type === "chrysanthemum") {
      const count = Math.round(115 * budgetFactor);
      const baseSpeed = rand(215, 265) * scale;
      for (let i = 0; i < count; i++) {
        const dir = this._randomSphereDir();
        const speed = baseSpeed * rand(0.84, 1.04);
        this.particles.push(
          new Particle({
            x,
            y,
            vx: dir.x * speed,
            vy: dir.y * speed,
            drag: 0.958,
            gravity: 88 * scale,
            hue: Math.random() < 0.8 ? mainHue + rand(-12, 12) : accentHue,
            sat: 98,
            light: 66,
            size: rand(2.0, 3.0) * scale,
            life: rand(1.45, 2.1),
            trailLen: 10,
            twinkle: false,
          })
        );
      }
      this._spawnCore(x, y, coreHue, 34 * budgetFactor, 110 * scale, scale);
    } else if (type === "saturn") {
      const ringCount = Math.round(74 * budgetFactor);
      const tiltX = rand(0.45, 1.05);
      const tiltZ = rand(-0.55, 0.55);
      const ringSpeed = rand(205, 245) * scale;

      for (let i = 0; i < ringCount; i++) {
        const theta = (i / ringCount) * Math.PI * 2 + rand(-0.02, 0.02);
        const rx = Math.cos(theta);
        const ry = Math.sin(theta) * Math.cos(tiltX);
        const px = rx * Math.cos(tiltZ) - ry * Math.sin(tiltZ);
        const py = rx * Math.sin(tiltZ) + ry * Math.cos(tiltZ);

        this.particles.push(
          new Particle({
            x,
            y,
            vx: px * ringSpeed,
            vy: py * ringSpeed,
            drag: 0.96,
            gravity: 68 * scale,
            hue: mainHue + rand(-6, 6),
            sat: 98,
            light: 68,
            size: rand(2.2, 3.1) * scale,
            life: rand(1.35, 1.85),
            trailLen: 7,
            twinkle: true,
          })
        );
      }
      this._spawnCore(x, y, accentHue, 42 * budgetFactor, 118 * scale, scale);
    } else if (type === "crackle") {
      const count = Math.round(72 * budgetFactor);
      const baseSpeed = rand(185, 235) * scale;
      for (let i = 0; i < count; i++) {
        const dir = this._randomSphereDir();
        const speed = baseSpeed * rand(0.65, 1.08);
        const life = rand(0.95, 1.45);
        this.particles.push(
          new Particle({
            x,
            y,
            vx: dir.x * speed,
            vy: dir.y * speed,
            drag: 0.952,
            gravity: 92 * scale,
            hue: mainHue + rand(-10, 10),
            sat: 90,
            light: 72,
            size: rand(2.1, 2.9) * scale,
            life,
            trailLen: 8,
            twinkle: true,
            crackleAt: Math.random() < 0.45 ? life * rand(0.55, 0.8) : 0,
          })
        );
      }
    }
  }

  _spawnCore(x, y, hue, count, maxSpeed, scale) {
    for (let i = 0; i < count; i++) {
      const dir = this._randomSphereDir();
      const speed = maxSpeed * rand(0.45, 1.0);
      this.particles.push(
        new Particle({
          x,
          y,
          vx: dir.x * speed,
          vy: dir.y * speed,
          drag: 0.945,
          gravity: 75 * scale,
          hue: hue + rand(-8, 8),
          sat: 96,
          light: 75,
          size: rand(1.8, 2.7) * scale,
          life: rand(0.85, 1.35),
          trailLen: 5,
          twinkle: true,
        })
      );
    }
  }

  _spawnCrackleMini(x, y, hue) {
    if (this.particles.length > 1300) return;
    const scale = Math.max(0.75, Math.min(1.4, Math.min(this.width, this.height) / 560));
    for (let i = 0; i < 5; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(38, 92) * scale;
      this.particles.push(
        new Particle({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          drag: 0.92,
          gravity: 110 * scale,
          hue: Math.random() < 0.5 ? 48 : hue,
          sat: 75,
          light: 90,
          size: rand(1.3, 2.1) * scale,
          life: rand(0.22, 0.45),
          trailLen: 3,
          twinkle: true,
        })
      );
    }
  }

  _randomSphereDir() {
    const u = Math.random();
    const v = Math.random();
    const theta = u * 2.0 * Math.PI;
    const phi = Math.acos(2.0 * v - 1.0);
    return {
      x: Math.sin(phi) * Math.cos(theta),
      y: Math.sin(phi) * Math.sin(theta),
      z: Math.cos(phi),
    };
  }

  update(dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.windX = Math.sin(performance.now() * 0.00035) * 9;

    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.update(safeDt, (sx, sy, vx, vy) => {
        if (this.particles.length < 1300) {
          this.particles.push(
            new Particle({
              x: sx,
              y: sy,
              vx,
              vy,
              drag: 0.93,
              gravity: 65,
              hue: 40 + rand(-6, 8),
              sat: 95,
              light: 76,
              size: 1.5,
              life: rand(0.2, 0.36),
              trailLen: 2,
              isEmber: true,
            })
          );
        }
      });

      if (r.dead) {
        this._explode(r);
        this.rockets.splice(i, 1);
      }
    }

    const spawnCrackle = (cx, cy, hue) => this._spawnCrackleMini(cx, cy, hue);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      if (!this.particles[i].update(safeDt, this.windX, spawnCrackle)) {
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.textParticles.length - 1; i >= 0; i--) {
      if (!this.textParticles[i].update(safeDt, this.windX)) {
        this.textParticles.splice(i, 1);
      }
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      if (!this.flashes[i].update(safeDt)) {
        this.flashes.splice(i, 1);
      }
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    if (
      this.rockets.length === 0 &&
      this.particles.length === 0 &&
      this.textParticles.length === 0 &&
      this.flashes.length === 0
    ) {
      return this.canvas;
    }

    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    for (let i = 0; i < this.flashes.length; i++) {
      this.flashes[i].draw(ctx);
    }

    for (let i = 0; i < this.rockets.length; i++) {
      this.rockets[i].draw(ctx);
    }

    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].draw(ctx);
    }

    for (let i = 0; i < this.textParticles.length; i++) {
      this.textParticles[i].draw(ctx);
    }

    ctx.restore();
    return this.canvas;
  }
}
