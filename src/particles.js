// Pure WebGPU-native particle spawner (160,000-particle GPU compute ring buffer!)
// All physics (integration, curl swirl, damping, Z-gravity, arena ricochets) run in WGSL on the GPU.

export const MAX_PARTICLES = 160000;

// Particle kinds
export const PK_SPARK = 0; // Crisp velocity-stretched glowing neon dash/needle
export const PK_EMBER = 1; // Glowing pinpoint spark orb
export const PK_SHARD = 2; // Rotating glowing hollow diamond shard
export const PK_FLARE = 3; // Tight star glint
export const PK_STICK = 5; // Tumbling broken vector line-stick (exact GW2 Blue Diamond shatter!)

// Authentic GW2 Pacifism gate explosion palettes
export const BLAST_PALETTES = [
  {
    name: 'magenta',
    gridRGB: [255, 52, 175],
    ringRGB: '255, 115, 35',
    core: [1.9, 0.45, 1.35],
    mid: [1.85, 0.16, 1.05],
    outer: [1.95, 0.62, 0.18],
  },
  {
    name: 'yellow',
    gridRGB: [245, 255, 65],
    ringRGB: '255, 225, 55',
    core: [1.85, 1.95, 0.6],
    mid: [1.65, 1.9, 0.22],
    outer: [1.95, 1.05, 0.18],
  },
  {
    name: 'orange',
    gridRGB: [255, 130, 35],
    ringRGB: '255, 145, 30',
    core: [2.0, 1.35, 0.36],
    mid: [1.9, 0.62, 0.12],
    outer: [1.85, 0.24, 0.2],
  },
  {
    name: 'cyan_magenta',
    gridRGB: [80, 210, 255],
    ringRGB: '255, 130, 35',
    core: [0.55, 1.8, 2.05],
    mid: [0.28, 1.35, 2.05],
    outer: [1.8, 0.36, 1.45],
  },
];

export class ParticleSystem {
  constructor() {
    this.maxPending = 32768;
    this.pendingData = new Float32Array(this.maxPending * 16);
    this.pendingCount = 0;
    this.needsGpuReset = false;

    // Approximate active count for HUD readout & adaptive load scaling
    this.gpuApproxAlive = 0;
    this.count = 0;
  }

  clear() {
    this.pendingCount = 0;
    this.gpuApproxAlive = 0;
    this.count = 0;
    this.needsGpuReset = true;
  }

  spawn(
    x, y, z,
    vx, vy, vz,
    maxLife,
    r, g, b,
    size = 2.0,
    streak = 0.045,
    drag = 1.8,
    swirl = 0,
    kind = PK_SPARK
  ) {
    if (this.pendingCount >= this.maxPending) return;
    const o = this.pendingCount * 16;
    const d = this.pendingData;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = 0;             // posAge
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = maxLife; // velLife
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = drag;    // color.a = drag
    d[o + 12] = size; d[o + 13] = streak; d[o + 14] = kind; d[o + 15] = swirl;
    this.pendingCount++;
    this.gpuApproxAlive = Math.min(MAX_PARTICLES, this.gpuApproxAlive + 1);
    this.count = this.gpuApproxAlive | 0;
  }

  emitThruster(player, dt, time = 0) {
    const speed = Math.hypot(player.vx, player.vy);
    if (speed < 30) return;

    // Ultra-lush feathery exhaust stream (3x richer than WebGL2 version!)
    const rate = 380 + speed * 0.9;
    player.thrusterAccum += dt * rate;
    const backX = player.x - Math.cos(player.angle) * 11;
    const backY = player.y - Math.sin(player.angle) * 11;
    const sideX = -Math.sin(player.angle);
    const sideY = Math.cos(player.angle);

    const hueShift = 0.5 + 0.5 * Math.sin(time * 0.7);
    let budget = 42;
    while (player.thrusterAccum >= 1 && budget-- > 0) {
      player.thrusterAccum -= 1;
      const spread = (Math.random() - 0.5) * 0.56;
      const ang = player.angle + Math.PI + spread;
      const spd = 130 + Math.random() * 250;
      const sideOff = (Math.random() - 0.5) * 7.2;
      const t = Math.random();

      let r, g, b;
      if (t > 0.68) {
        r = 1.0 + hueShift * 0.9;
        g = 1.85 - hueShift * 0.65;
        b = 1.0 + hueShift * 0.8;
      } else if (t > 0.25) {
        r = 0.4 + hueShift * 1.45;
        g = 1.7 - hueShift * 1.25;
        b = 0.55 + hueShift * 0.95;
      } else {
        r = 0.55 + (1 - hueShift) * 0.7;
        g = 1.45;
        b = 1.65 - hueShift * 0.35;
      }

      this.spawn(
        backX + sideX * sideOff,
        backY + sideY * sideOff,
        (Math.random() - 0.5) * 6,
        Math.cos(ang) * spd + player.vx * 0.22,
        Math.sin(ang) * spd + player.vy * 0.22,
        (Math.random() - 0.5) * 24,
        0.38 + Math.random() * 0.36,
        r, g, b,
        1.45 + Math.random() * 0.75,
        0.042,
        2.3,
        (Math.random() - 0.5) * 1.1,
        t < 0.14 ? PK_EMBER : PK_SPARK
      );
    }
  }

  emitGateCrackle(gate, dt) {
    if (!gate.active) return;
    const rate = 55;
    let count = Math.floor(dt * rate + Math.random());
    if (count <= 0) return;
    if (count > 5) count = 5;

    const { ax, ay, bx, by } = gate.getEndpoints();
    for (let i = 0; i < count; i++) {
      const isPost = Math.random() < 0.62;
      const f = isPost ? (Math.random() < 0.5 ? 0.02 : 0.98) : Math.random();
      const px = ax + (bx - ax) * f;
      const py = ay + (by - ay) * f;
      const ang = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 145;

      if (isPost) {
        this.spawn(
          px, py, (Math.random() - 0.5) * 8,
          Math.cos(ang) * spd, Math.sin(ang) * spd, (Math.random() - 0.5) * 35,
          0.26 + Math.random() * 0.26,
          2.0, 1.05, 0.14,
          1.45 + Math.random() * 0.6, 0.036, 3.0, (Math.random() - 0.5) * 1.6, PK_SPARK
        );
      } else {
        this.spawn(
          px, py, (Math.random() - 0.5) * 8,
          Math.cos(ang) * spd, Math.sin(ang) * spd, (Math.random() - 0.5) * 30,
          0.22 + Math.random() * 0.22,
          0.85, 1.5, 2.0,
          1.35 + Math.random() * 0.5, 0.034, 3.2, 0, PK_SPARK
        );
      }
    }
  }

  // COLOSSAL WebGPU Gate Supernova: ~10,000+ GPU sparks + coil blasts + swirling ember cloud!
  emitGateExplosion(x, y, ax, ay, bx, by, paletteIndex = 0) {
    const pal = BLAST_PALETTES[paletteIndex % BLAST_PALETTES.length];
    const totalSparks = 9200;

    for (let i = 0; i < totalSparks; i++) {
      const ang = (i / totalSparks) * Math.PI * 2 + (Math.random() - 0.5) * 0.075;
      const u = Math.random();
      const spd = 160 + Math.pow(u, 0.58) * 1650;
      const vz = (Math.random() - 0.42) * 220;

      const ringR = 12 + u * 64;
      const sx = x + Math.cos(ang) * ringR;
      const sy = y + Math.sin(ang) * ringR;

      let r, g, b;
      if (u > 0.72) {
        r = pal.outer[0]; g = pal.outer[1]; b = pal.outer[2];
      } else if (u > 0.26) {
        r = pal.mid[0]; g = pal.mid[1]; b = pal.mid[2];
      } else {
        r = pal.core[0]; g = pal.core[1]; b = pal.core[2];
      }
      const jitter = 0.68 + Math.random() * 0.42;

      // Mix crisp needle dashes with fine high-density micro-sparks
      const isMicro = (i & 3) === 0;
      this.spawn(
        sx, sy, (Math.random() - 0.5) * 22,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        vz,
        (isMicro ? 0.95 : 0.72) + Math.random() * 1.35,
        r * jitter, g * jitter, b * jitter,
        isMicro ? 0.95 + Math.random() * 0.65 : 1.35 + Math.random() * 1.0,
        isMicro ? 0.022 : 0.036 + u * 0.02,
        1.25 + Math.random() * 1.15,
        (Math.random() - 0.5) * 1.15,
        PK_SPARK
      );
    }

    // 750 swirling luminous plasma micro-embers forming an atmospheric nebula galaxy
    for (let i = 0; i < 750; i++) {
      const ang = Math.random() * Math.PI * 2;
      const u = Math.random();
      const spd = 110 + Math.pow(u, 0.7) * 760;
      const swirl = (Math.random() < 0.5 ? -1 : 1) * (1.1 + Math.random() * 2.8);
      const col = u > 0.5 ? pal.outer : pal.core;
      this.spawn(
        x + Math.cos(ang) * (18 + u * 50),
        y + Math.sin(ang) * (18 + u * 50),
        (Math.random() - 0.4) * 30,
        Math.cos(ang) * spd, Math.sin(ang) * spd, (Math.random() - 0.35) * 190,
        1.05 + Math.random() * 1.35,
        col[0] * 0.9, col[1] * 0.9, col[2] * 0.9,
        1.4 + Math.random() * 1.8,
        0, 1.35 + Math.random() * 0.6, swirl, PK_EMBER
      );
    }

    // Twin fiery golden-orange bursts at each conical Tesla coil end-post
    const posts = [[ax, ay], [bx, by]];
    for (let p = 0; p < 2; p++) {
      const px = posts[p][0];
      const py = posts[p][1];
      for (let i = 0; i < 360; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 170 + Math.random() * 820;
        this.spawn(
          px + Math.cos(ang) * 10, py + Math.sin(ang) * 10, (Math.random() - 0.5) * 14,
          Math.cos(ang) * spd, Math.sin(ang) * spd, (Math.random() - 0.4) * 170,
          0.6 + Math.random() * 0.9,
          2.05, 0.95 + Math.random() * 0.65, 0.14,
          1.45 + Math.random() * 1.0,
          0.04, 1.7 + Math.random() * 0.6, (Math.random() - 0.5) * 1.3, PK_SPARK
        );
      }
    }

    return pal;
  }

  // Exact GW2 Blue Diamond Shatter: breaks into its exact 8 live wireframe line segments
  // (4 outer sky-blue edges + 4 inner ice-cyan edges) flying apart and tumbling from their exact pose!
  emitEnemyShatter(enemy, blastX, blastY, time = 0) {
    const x = enemy.x;
    const y = enemy.y;
    const bdx = x - blastX;
    const bdy = y - blastY;
    const bDist = Math.hypot(bdx, bdy) || 1;
    const dirX = bdx / bDist;
    const dirY = bdy / bDist;

    // Reproduce exact on-screen morph & tilt pose so segments detach seamlessly with zero pop
    const phase = enemy.phase || 0;
    const morph = Math.sin(time * 7.5 + phase);
    const rx = enemy.radius * (1.0 + 0.14 * morph);
    const ry = enemy.radius * (1.0 - 0.14 * morph);
    const tilt = 0.52 + 0.18 * Math.sin(time * 2.2 + phase);
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);

    const spawnRingEdges = (erx, ery, z, r, g, b, lifeMin, lifeSpan, drag, spinMin, spinSpan) => {
      const cx0 = x + st * ery, cy0 = y - ct * ery;
      const cx1 = x + ct * erx, cy1 = y + st * erx;
      const cx2 = x - st * ery, cy2 = y + ct * ery;
      const cx3 = x - ct * erx, cy3 = y - st * erx;
      const ptsX = [cx0, cx1, cx2, cx3];
      const ptsY = [cy0, cy1, cy2, cy3];

      for (let k = 0; k < 4; k++) {
        const nk = (k + 1) & 3;
        const ax = ptsX[k], ay = ptsY[k];
        const bx = ptsX[nk], by = ptsY[nk];
        const mx = (ax + bx) * 0.5;
        const my = (ay + by) * 0.5;
        const edx = bx - ax;
        const edy = by - ay;
        const edgeLen = Math.hypot(edx, edy);
        const edgeAng = Math.atan2(edy, edx);

        // Outward normal velocity from diamond center + directional impulse from gate blast
        const odx = mx - x;
        const ody = my - y;
        const oDist = Math.hypot(odx, ody) || 1;
        const scatterSpd = 85 + Math.random() * 145;
        const blastSpd = 120 + Math.random() * 195;

        this.spawn(
          mx, my, z,
          (odx / oDist) * scatterSpd + dirX * blastSpd + enemy.vx * 0.25,
          (ody / oDist) * scatterSpd + dirY * blastSpd + enemy.vy * 0.25,
          (Math.random() - 0.35) * 90,
          lifeMin + Math.random() * lifeSpan,
          r, g, b,
          edgeLen,                                            // Exact Euclidean edge length!
          edgeAng,                                            // Exact initial edge angle!
          drag,
          (Math.random() < 0.5 ? -1 : 1) * (spinMin + Math.random() * spinSpan),
          PK_STICK
        );
      }
    };

    // 4 outer sky-blue square-diamond edges
    spawnRingEdges(rx, ry, 5, 0.20, 1.55, 2.45, 0.95, 0.55, 1.25, 3.2, 6.2);
    // 4 inner nested ice-white-cyan edges
    spawnRingEdges(rx * 0.56, ry * 0.56, 6, 0.78, 1.98, 2.55, 0.75, 0.5, 1.45, 4.8, 7.8);

    // Subtle puff of fine cyan micro-sparks so the 8 broken wireframe edges stay unmistakably readable
    for (let i = 0; i < 24; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 110 + Math.random() * 440;
      const vx = Math.cos(ang) * spd + dirX * (120 + Math.random() * 190);
      const vy = Math.sin(ang) * spd + dirY * (120 + Math.random() * 190);
      const c = Math.random();
      this.spawn(
        x, y, (Math.random() - 0.5) * 10,
        vx, vy, (Math.random() - 0.4) * 140,
        0.45 + Math.random() * 0.65,
        c > 0.75 ? 1.35 : 0.16,
        c > 0.75 ? 1.95 : 1.45,
        2.3,
        1.0 + Math.random() * 0.7,
        0.028,
        1.75 + Math.random() * 0.9,
        (Math.random() - 0.5) * 1.4,
        PK_SPARK
      );
    }
  }

  emitMegaBlastFireworks(x, y, kills, paletteIndex = 0) {
    const pal = BLAST_PALETTES[paletteIndex % BLAST_PALETTES.length];
    const count = Math.min(4200, 1400 + kills * 55);
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.08;
      const spd = 340 + Math.pow(Math.random(), 0.65) * 1280;
      const u = Math.random();
      const col = u > 0.5 ? pal.core : pal.outer;
      this.spawn(
        x + Math.cos(ang) * (24 + u * 40),
        y + Math.sin(ang) * (24 + u * 40),
        (Math.random() - 0.4) * 20,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        (Math.random() - 0.3) * 200,
        0.95 + Math.random() * 1.25,
        col[0], col[1], col[2],
        1.25 + Math.random() * 1.15,
        0.042,
        1.25 + Math.random() * 0.4,
        (i % 2 === 0 ? 1 : -1) * (0.9 + Math.random() * 1.2),
        (i % 7 === 0) ? PK_EMBER : PK_SPARK
      );
    }
  }

  emitGeomPickup(x, y) {
    for (let i = 0; i < 32; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 85 + Math.random() * 260;
      this.spawn(
        x, y, (Math.random() - 0.5) * 8,
        Math.cos(ang) * spd, Math.sin(ang) * spd, (Math.random() - 0.4) * 75,
        0.3 + Math.random() * 0.34,
        0.38, 2.05, 0.32,
        1.3 + Math.random() * 0.85,
        0.036, 2.7, (Math.random() - 0.5) * 2.1,
        i % 4 === 0 ? PK_EMBER : PK_SPARK
      );
    }
  }

  emitPlayerDeath(x, y) {
    // 12,000-spark player death supernova!
    for (let i = 0; i < 12000; i++) {
      const ang = (i / 12000) * Math.PI * 2 + (Math.random() - 0.5) * 0.08;
      const u = Math.random();
      const spd = 140 + Math.pow(u, 0.58) * 1650;
      const vz = (Math.random() - 0.35) * 280;
      const ringR = 10 + u * 48;
      const tier = Math.random();
      let r, g, b, kind;
      if (tier > 0.68) {
        r = 1.95; g = 1.95; b = 2.05; kind = PK_SPARK;
      } else if (tier > 0.36) {
        r = 0.24; g = 1.65; b = 2.15; kind = PK_SPARK;
      } else if (tier > 0.10) {
        r = 2.0; g = 0.28; b = 1.25; kind = (i % 5 === 0) ? PK_EMBER : PK_SPARK;
      } else {
        r = 2.0; g = 1.25; b = 0.22; kind = PK_STICK;
      }

      this.spawn(
        x + Math.cos(ang) * ringR,
        y + Math.sin(ang) * ringR,
        (Math.random() - 0.5) * 18,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        vz,
        0.95 + Math.random() * 1.55,
        r, g, b,
        kind === PK_STICK ? 12 + Math.random() * 6 : (kind === PK_EMBER ? 1.8 + Math.random() * 1.4 : 1.35 + Math.random() * 1.15),
        kind === PK_STICK ? Math.random() * Math.PI * 2 : 0.042,
        1.2 + Math.random() * 0.9,
        kind === PK_STICK ? (Math.random() < 0.5 ? -1 : 1) * 7 : (Math.random() - 0.5) * 1.5,
        kind
      );
    }
  }

  emitAttractBurst(x, y, paletteIndex = 0) {
    const pal = BLAST_PALETTES[paletteIndex % BLAST_PALETTES.length];
    for (let i = 0; i < 4500; i++) {
      const ang = (i / 4500) * Math.PI * 2 + (Math.random() - 0.5) * 0.1;
      const u = Math.random();
      const spd = 160 + Math.pow(u, 0.6) * 1450;
      const col = u > 0.68 ? pal.outer : u > 0.25 ? pal.mid : pal.core;
      const isEmber = (i % 9 === 0);
      this.spawn(
        x + Math.cos(ang) * (16 + u * 44),
        y + Math.sin(ang) * (16 + u * 44),
        (Math.random() - 0.4) * 20,
        Math.cos(ang) * spd, Math.sin(ang) * spd, (Math.random() - 0.4) * 160,
        0.85 + Math.random() * 1.2,
        col[0], col[1], col[2],
        isEmber ? 1.5 + Math.random() * 1.4 : 1.25 + Math.random() * 0.95,
        isEmber ? 0 : 0.038,
        1.35 + Math.random() * 0.6,
        (Math.random() - 0.5) * 1.3,
        isEmber ? PK_EMBER : PK_SPARK
      );
    }
    return pal;
  }

  update(dt) {
    // All particle physics execute inside the WGSL compute shader on the GPU
    this.gpuApproxAlive = Math.max(0, this.gpuApproxAlive * Math.exp(-0.92 * dt) - 1);
    this.count = Math.min(MAX_PARTICLES, Math.round(this.gpuApproxAlive));
  }
}
