// Pure WebGPU-native 3D spring-mass deformable grid controller.
// All lattice vertices, springs, wave propagation, and color bleed execute in WGSL on the GPU.

export class NeonGrid {
  constructor(width, height, spacing = 38) {
    this.width = width;
    this.height = height;
    this.spacing = spacing;

    this.cols = Math.round(width / spacing) + 1;
    this.rows = Math.round(height / spacing) + 1;
    this.cellW = width / (this.cols - 1);
    this.cellH = height / (this.rows - 1);
    this.count = this.cols * this.rows;

    // Border wall flash pulses & screen-wide blast wall tint
    this.wallPulses = [];
    this.wallTintR = 1.0;
    this.wallTintG = 1.0;
    this.wallTintB = 1.0;
    this.wallTintAmt = 0;

    // Compact GPU compute force command queue (uploaded once/frame)
    this.needsGpuReset = true;
    this.maxForceQueue = 64;
    this.forceQueue = new Float32Array(this.maxForceQueue * 12);
    this.forceQueueCount = 0;
  }

  reset() {
    this.wallPulses.length = 0;
    this.wallTintAmt = 0;
    this.forceQueueCount = 0;
    this.needsGpuReset = true;
  }

  _queueForce(cx, cy, radius, force, r, g, b, kind, param1 = 0, param2 = 0, dt = 0) {
    if (this.forceQueueCount >= this.maxForceQueue) return;
    const o = this.forceQueueCount * 12;
    const q = this.forceQueue;
    q[o] = cx; q[o + 1] = cy; q[o + 2] = radius; q[o + 3] = force;
    q[o + 4] = r; q[o + 5] = g; q[o + 6] = b; q[o + 7] = kind;
    q[o + 8] = param1; q[o + 9] = param2; q[o + 10] = dt; q[o + 11] = 0;
    this.forceQueueCount++;
  }

  triggerWallTint(rgb, amount = 1.0) {
    this.wallTintR = rgb[0] / 255;
    this.wallTintG = rgb[1] / 255;
    this.wallTintB = rgb[2] / 255;
    this.wallTintAmt = Math.min(1.0, Math.max(this.wallTintAmt, amount));
  }

  addWallPulse(x, y, rgb = [0.3, 0.85, 1.0], intensity = 1.0) {
    if (this.wallPulses.length > 24) this.wallPulses.shift();
    this.wallPulses.push({ x, y, r: rgb[0], g: rgb[1], b: rgb[2], life: 0.32, maxLife: 0.32, intensity });
  }

  applyRingWaveForce(cx, cy, ringRadius, bandWidth, force, rgb = [255, 80, 190]) {
    this._queueForce(cx, cy, ringRadius, force, rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, 2, bandWidth, 0, 0);
  }

  applyExplosiveForce(cx, cy, force, radius, rgb = [255, 165, 50], zPunch = 1.0) {
    this._queueForce(cx, cy, radius, force, rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, 0, 0, zPunch, 0);
  }

  applyImplosiveForce(cx, cy, force, radius, rgb = [45, 210, 255]) {
    this._queueForce(cx, cy, radius, force, rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, 1, 0, 0, 0);
  }

  applyWake(cx, cy, vx, vy, radius = 105) {
    if (vx * vx + vy * vy < 400) return;
    this._queueForce(cx, cy, radius, 0, 0.25, 0.88, 1.0, 3, vx, vy, 0);
  }

  applyGateAura(cx, cy, radius = 110, dt = 0.016) {
    this._queueForce(cx, cy, radius, 0, 1.0, 0.55, 0.14, 4, 0, 0, dt);
  }

  update(dt) {
    if (this.wallTintAmt > 0) {
      this.wallTintAmt *= Math.exp(-2.2 * dt);
      if (this.wallTintAmt < 0.01) this.wallTintAmt = 0;
    }
    for (let i = this.wallPulses.length - 1; i >= 0; i--) {
      this.wallPulses[i].life -= dt;
      if (this.wallPulses[i].life <= 0) {
        this.wallPulses.splice(i, 1);
      }
    }
  }
}
