/**
 * Realistic 3D-projected physics firework engine.
 * Renders onto a transparent offscreen canvas so the AR compositor can
 * strictly mask it to the sky and place people in front of it.
 */

const PALETTES = {
  peony: [
    [348, 22, 48],     // crimson-rose + gold core
    [198, 222, 48],    // electric sapphire + cyan
    [292, 330, 50],    // magenta + violet
    [142, 168, 52],    // emerald + warm white
  ],
  willow: [
    [40, 34, 46],      // classic weeping gold
    [36, 28, 44],      // amber brocade
  ],
  chrysanthemum: [
    [200, 345, 46],    // cyan / ruby / gold
    [45, 18, 210],     // sunlit gold + blue tips
    [325, 275, 48],    // neon orchid + white gold
    [155, 195, 44],    // aquamarine + champagne
  ],
  saturn: [
    [275, 46, 320],    // violet ring + gold core
    [195, 38, 160],    // sky blue ring + amber core
    [345, 48, 200],    // crimson ring + silver core
  ],
  crackle: [
    [44, 30, 55],      // crackling champagne gold
    [210, 46, 340],    // crackling diamond + cobalt
  ],
};

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

class Rocket {
  constructor(startX, startY, targetX, targetY, type, scale) {
    this.x = startX;
    this.y = startY;
    this.targetX = targetX;
    this.targetY = targetY;
    this.type = type;
    this.scale = scale;

    const flightTime = rand(0.62, 0.92);
    const gravity = 280 * scale;
    this.gravity = gravity;
    this.vx = (targetX - startX) / flightTime;
    this.vy = (targetY - startY - 0.5 * gravity * flightTime * flightTime) / flightTime;
    this.flightTime = flightTime;
    this.elapsed = 0;

    this.hue = pick(PALETTES[type] || PALETTES.peony)[0];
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

    // Emit subtle rising tail embers
    if (Math.random() < 0.85) {
      emitSpark(this.x + rand(-1.5, 1.5), this.y + rand(-1.5, 1.5), this.vx * 0.08 + rand(-18, 18), this.vy * 0.1 + rand(10, 45));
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

    // Glowing shell head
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
    this.prevX = opts.x;
    this.prevY = opts.y;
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
    this.prevX = this.x;
    this.prevY = this.y;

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

    // Hot white-core -> saturated color cooling curve
    const light = t < 0.16 ? Math.min(98, this.light + (1 - t / 0.16) * 34) : Math.max(42, this.light - t * 14);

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

    // Glowing head dot for real star brightness
    if (!this.isEmber && alpha > 0.12) {
      const r = this.size * (1.25 - t * 0.5);
      ctx.fillStyle = `hsla(${this.hue}, ${Math.min(100, this.sat)}%, ${Math.min(98, light + 18)}%, ${alpha})`;
      ctx.beginPath();
      ctx.arc(this.x, this.y, Math.max(0.8, r), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

class SkyFlash {
  constructor(x, y, hue, radius) {
    this.x = x;
    this.y = y;
    this.hue = hue;
    this.radius = radius;
    this.age = 0;
    this.life = 0.34;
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
    this.flashes = [];
    this.width = 1280;
    this.height = 720;
    this.windX = 6;

    // Dedicated offscreen canvas for crisp additive fireworks + motion persistence
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d", { alpha: true });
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
    this.flashes.length = 0;
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  getActiveCount() {
    return this.rockets.length + this.particles.length;
  }

  launch(targetX, targetY, type = "chrysanthemum") {
    const scale = Math.min(this.width, this.height) / 560;
    const clampedScale = Math.max(0.75, Math.min(1.55, scale));

    // Launch from slightly below the target near bottom of viewport with natural spread
    const startX = targetX + rand(-this.width * 0.12, this.width * 0.12);
    const startY = this.height * rand(0.92, 1.03);

    this.rockets.push(new Rocket(startX, startY, targetX, targetY, type, clampedScale));

    const pan = (targetX / Math.max(1, this.width)) * 2 - 1;
    this.audio?.playLaunch(pan);
  }

  _explode(rocket) {
    const { x, y, type, scale } = rocket;
    const palette = pick(PALETTES[type] || PALETTES.peony);
    const mainHue = palette[0];
    const accentHue = palette[1];
    const coreHue = palette[2];

    // Sky glow flash
    this.flashes.push(new SkyFlash(x, y, mainHue, 145 * scale));

    const pan = (x / Math.max(1, this.width)) * 2 - 1;
    this.audio?.playExplosion(
      type === "willow" ? 1.15 : 0.95,
      pan,
      type === "crackle" || type === "willow"
    );

    // Keep particle count smooth on mobile phones
    const budgetFactor = this.particles.length > 900 ? 0.65 : 1.0;

    if (type === "peony") {
      const count = Math.round(92 * budgetFactor);
      const baseSpeed = rand(185, 235) * scale;
      for (let i = 0; i < count; i++) {
        const dir = this._randomSphereDir();
        const speed = baseSpeed * rand(0.78, 1.06) * (0.45 + 0.55 * Math.sqrt(1 - dir.z * dir.z * 0.45));
        this.particles.push(new Particle({
          x, y,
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
        }));
      }
      this._spawnCore(x, y, coreHue, 24 * budgetFactor, 75 * scale, scale);
    } else if (type === "willow") {
      const count = Math.round(105 * budgetFactor);
      const baseSpeed = rand(165, 215) * scale;
      for (let i = 0; i < count; i++) {
        const dir = this._randomSphereDir();
        const speed = baseSpeed * rand(0.65, 1.05);
        this.particles.push(new Particle({
          x, y,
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
        }));
      }
    } else if (type === "chrysanthemum") {
      const count = Math.round(115 * budgetFactor);
      const baseSpeed = rand(215, 265) * scale;
      for (let i = 0; i < count; i++) {
        const dir = this._randomSphereDir();
        const speed = baseSpeed * rand(0.84, 1.04);
        this.particles.push(new Particle({
          x, y,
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
        }));
      }
      this._spawnCore(x, y, coreHue, 34 * budgetFactor, 110 * scale, scale);
    } else if (type === "saturn") {
      // Tilted 3D glowing ring + bright spherical core
      const ringCount = Math.round(74 * budgetFactor);
      const tiltX = rand(0.45, 1.05);
      const tiltZ = rand(-0.55, 0.55);
      const ringSpeed = rand(205, 245) * scale;

      for (let i = 0; i < ringCount; i++) {
        const theta = (i / ringCount) * Math.PI * 2 + rand(-0.02, 0.02);
        const rx = Math.cos(theta);
        const ry = Math.sin(theta) * Math.cos(tiltX);
        // Rotate in 2D plane by tiltZ
        const px = rx * Math.cos(tiltZ) - ry * Math.sin(tiltZ);
        const py = rx * Math.sin(tiltZ) + ry * Math.cos(tiltZ);

        this.particles.push(new Particle({
          x, y,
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
        }));
      }
      this._spawnCore(x, y, accentHue, 42 * budgetFactor, 118 * scale, scale);
    } else if (type === "crackle") {
      const count = Math.round(72 * budgetFactor);
      const baseSpeed = rand(185, 235) * scale;
      for (let i = 0; i < count; i++) {
        const dir = this._randomSphereDir();
        const speed = baseSpeed * rand(0.65, 1.08);
        const life = rand(0.95, 1.45);
        this.particles.push(new Particle({
          x, y,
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
        }));
      }
    }
  }

  _spawnCore(x, y, hue, count, maxSpeed, scale) {
    for (let i = 0; i < count; i++) {
      const dir = this._randomSphereDir();
      const speed = maxSpeed * rand(0.45, 1.0);
      this.particles.push(new Particle({
        x, y,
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
      }));
    }
  }

  _spawnCrackleMini(x, y, hue) {
    if (this.particles.length > 1300) return;
    const scale = Math.max(0.75, Math.min(1.4, Math.min(this.width, this.height) / 560));
    const count = 5;
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const spd = rand(38, 92) * scale;
      this.particles.push(new Particle({
        x, y,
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
      }));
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
    // Gentle atmospheric breeze drift
    this.windX = Math.sin(performance.now() * 0.00035) * 9;

    // Update rising rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.update(safeDt, (sx, sy, vx, vy) => {
        if (this.particles.length < 1300) {
          this.particles.push(new Particle({
            x: sx, y: sy,
            vx, vy,
            drag: 0.93,
            gravity: 65,
            hue: 40 + rand(-6, 8),
            sat: 95,
            light: 76,
            size: 1.5,
            life: rand(0.2, 0.36),
            trailLen: 2,
            isEmber: true,
          }));
        }
      });

      if (r.dead) {
        this._explode(r);
        this.rockets.splice(i, 1);
      }
    }

    // Update burst particles
    const spawnCrackle = (cx, cy, hue) => this._spawnCrackleMini(cx, cy, hue);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      if (!this.particles[i].update(safeDt, this.windX, spawnCrackle)) {
        this.particles.splice(i, 1);
      }
    }

    // Update sky flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      if (!this.flashes[i].update(safeDt)) {
        this.flashes.splice(i, 1);
      }
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    if (this.rockets.length === 0 && this.particles.length === 0 && this.flashes.length === 0) {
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

    ctx.restore();
    return this.canvas;
  }
}
