// Core simulation loop, Pacifism wave director, next-gen 3D VFX orchestration & state machine

import {
  ARENA_W,
  ARENA_H,
  Player,
  Gate,
  BlueDiamond,
  Geom,
  Shockwave,
  pointToSegmentDistSq,
  segmentsIntersect,
  getMedalForScore,
} from './entities.js?v=24';
import { NeonGrid } from './grid.js?v=20';
import { ParticleSystem } from './particles.js?v=20';

const STORAGE_KEY = 'gw2_pacifism_scores_v1';

export class PacifismGame {
  constructor(renderer, audio, input, callbacks = {}) {
    this.renderer = renderer;
    this.audio = audio;
    this.input = input;
    this.callbacks = callbacks;

    // High-density GPU elastic lattice (spacing 38 -> 47 x 28 = 1,316 vertices simulated in WGSL!)
    this.grid = new NeonGrid(ARENA_W, ARENA_H, 38);
    this.particleSystem = new ParticleSystem();
    this.player = new Player();

    this.gates = [];
    this.enemies = [];
    this.geoms = [];
    this.shockwaves = [];
    this.popups = [];

    // Spatial hash for fast O(N) Blue Diamond separation
    this.cellSize = 44;
    this.hashCols = Math.ceil(ARENA_W / this.cellSize) + 1;
    this.hashRows = Math.ceil(ARENA_H / this.cellSize) + 1;
    this.spatialCells = new Array(this.hashCols * this.hashRows);
    for (let i = 0; i < this.spatialCells.length; i++) {
      this.spatialCells[i] = [];
    }

    this.mode = 'title'; // 'title' | 'playing' | 'paused' | 'dying' | 'gameover'
    this.globalTime = 0;
    this.runTime = 0;
    this.difficultyOffset = 0; // 0 = Standard (0:00), 120 = Start at 2:00 Difficulty
    this.dyingTimer = 0;

    // Score & run telemetry
    this.score = 0;
    this.displayScore = 0;
    this.multiplier = 1;
    this.peakMultiplier = 1;
    this.kills = 0;
    this.gatesTriggered = 0;
    this.biggestBlast = 0;
    this.causeOfDeath = '';
    this.currentMedalId = null;
    this.beatRecordThisRun = false;

    // Wave & gate timers
    this.waveTimer = 0;
    this.gateSpawnTimer = 0;
    this.attractDemoTimer = 0.6;

    // Leaderboard persistence
    this.leaderboard = this.loadLeaderboard();
    this.highScore = this.leaderboard.length > 0 ? this.leaderboard[0].score : 0;

    // Reusable render state container (zero per-frame wrapper object allocation)
    this._renderState = {
      time: 0,
      paused: false,
      particleDtScale: 1.0,
      grid: this.grid,
      player: this.player,
      gates: this.gates,
      enemies: this.enemies,
      geoms: this.geoms,
      shockwaves: this.shockwaves,
      particleSystem: this.particleSystem,
      popups: this.popups,
      mouseTarget: null,
    };

    this.initAttractScene();
  }

  loadLeaderboard() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
    } catch {
      return [];
    }
  }

  saveRunToLeaderboard(entry) {
    const list = [...this.leaderboard, entry]
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
    this.leaderboard = list;
    this.highScore = list[0]?.score || this.highScore;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota errors
    }
  }

  initAttractScene() {
    this.grid.reset();
    this.particleSystem.clear();
    this.gates = [];
    this.enemies = [];
    this.geoms = [];
    this.shockwaves = [];
    this.popups = [];
    this.player.alive = false;

    for (let i = 0; i < 6; i++) {
      const g = new Gate(
        180 + Math.random() * (ARENA_W - 360),
        140 + Math.random() * (ARENA_H - 280),
        Math.random() * Math.PI
      );
      g.active = true;
      g.spawnTimer = g.spawnDuration;
      this.gates.push(g);
    }

    for (let i = 0; i < 48; i++) {
      const e = new BlueDiamond(
        100 + Math.random() * (ARENA_W - 200),
        100 + Math.random() * (ARENA_H - 200),
        175
      );
      e.active = true;
      e.spawnTimer = e.spawnDuration;
      this.enemies.push(e);
    }

    // Immediate opening showcase ripple on title load
    const pal = this.particleSystem.emitAttractBurst(ARENA_W * 0.5, ARENA_H * 0.5, 0);
    this.grid.applyExplosiveForce(ARENA_W * 0.5, ARENA_H * 0.5, 9200, 760, pal.gridRGB, 1.45);
    this.grid.triggerWallTint(pal.gridRGB, 0.75);
    this.attractDemoTimer = 2.0;
    this.attractBlastCount = 1;
  }

  setDifficultyOffset(seconds) {
    this.difficultyOffset = Math.max(0, Number(seconds) || 0);
  }

  getDifficultyTime() {
    return this.runTime + this.difficultyOffset;
  }

  startRun() {
    this.audio.unlock();
    this.audio.startMusic();

    this.grid.reset();
    this.particleSystem.clear();
    this.player.reset();
    this.gates = [];
    this.enemies = [];
    this.geoms = [];
    this.shockwaves = [];
    this.popups = [];

    this.mode = 'playing';
    this.runTime = 0;
    this.dyingTimer = 0;

    this.score = 0;
    this.displayScore = 0;
    this.multiplier = 1;
    this.peakMultiplier = 1;
    this.kills = 0;
    this.gatesTriggered = 0;
    this.biggestBlast = 0;
    this.causeOfDeath = '';
    this.currentMedalId = null;
    this.beatRecordThisRun = false;

    // Seed initial arena gates (more & brisker when starting at 2:00 difficulty!)
    const dt0 = this.getDifficultyTime();
    const initialGates = dt0 >= 120 ? 12 : 8;
    const gateScale = Math.min(2.1, 1.0 + dt0 / 165);
    for (let i = 0; i < initialGates; i++) {
      const angle = (i / initialGates) * Math.PI * 2 + Math.random() * 0.35;
      const dist = 240 + Math.random() * 340;
      const gx = Math.max(130, Math.min(ARENA_W - 130, this.player.x + Math.cos(angle) * dist));
      const gy = Math.max(130, Math.min(ARENA_H - 130, this.player.y + Math.sin(angle) * dist));
      const gate = new Gate(gx, gy, Math.random() * Math.PI, gateScale);
      gate.spawnTimer = 0.35;
      this.gates.push(gate);
    }

    this.waveTimer = dt0 >= 120 ? 0.45 : 0.55;
    this.gateSpawnTimer = dt0 >= 120 ? 1.0 : 2.6;

    // Dramatic 3D entry shockwave around ship
    this.grid.applyExplosiveForce(this.player.x, this.player.y, 2600, 320, [85, 225, 255], 1.3);
    this.shockwaves.push(new Shockwave(this.player.x, this.player.y, 220, 0.34, '95, 230, 255'));
    if (dt0 >= 120) {
      this.addPopup(ARENA_W * 0.5, 110, '2:00 INTENSITY START!', '255, 95, 195', 22, true);
    }
    this.audio.playStart();

    if (this.callbacks.onStateChange) {
      this.callbacks.onStateChange('playing');
    }
  }

  pause() {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.displayScore = this.score;
    this.audio.setPaused(true);
    if (this.callbacks.onStateChange) this.callbacks.onStateChange('paused');
  }

  resume() {
    if (this.mode !== 'paused') return;
    this.mode = 'playing';
    this.audio.setPaused(false);
    if (this.callbacks.onStateChange) this.callbacks.onStateChange('playing');
  }

  returnToTitle() {
    this.mode = 'title';
    this.audio.setPaused(false);
    this.audio.stopMusic();
    // Reusable render state container (zero per-frame wrapper object allocation)
    this._renderState = {
      time: 0,
      grid: this.grid,
      player: this.player,
      gates: this.gates,
      enemies: this.enemies,
      geoms: this.geoms,
      shockwaves: this.shockwaves,
      particleSystem: this.particleSystem,
      popups: this.popups,
      mouseTarget: null,
    };

    this.initAttractScene();
    if (this.callbacks.onStateChange) this.callbacks.onStateChange('title');
  }

  update(dt) {
    this.globalTime += dt;

    if (this.mode === 'paused') {
      return;
    }

    if (this.mode === 'title') {
      this.updateAttract(dt);
      this.grid.update(dt);
      this.renderer.updateCamera(dt, null, 2.0);
      return;
    }

    if (this.mode === 'dying') {
      this.dyingTimer -= dt;
      const slowDt = dt * 0.42;
      this.particleSystem.update(slowDt);
      this.updateShockwaves(slowDt, true);
      this.updatePopups(dt);
      this.grid.update(dt);
      // Stay framed on the death explosion instead of snapping away to center
      this.renderer.updateCamera(dt, this.player, 2.5);
      if (this.dyingTimer <= 0) {
        this.finishGameOver();
      }
      return;
    }

    if (this.mode === 'gameover') {
      this.particleSystem.update(dt * 0.55, this.grid);
      this.updatePopups(dt);
      this.grid.update(dt);
      // Gentle, slow drift back toward center behind the Game Over overlay
      this.renderer.updateCamera(dt, null, 0.75);
      return;
    }

    // --- ACTIVE GAMEPLAY ('playing') ---
    this.runTime += dt;

    // 1. Read player input & update ship
    const move = this.input.getMoveVector(this.player, this.renderer);
    this.player.update(dt, move.x, move.y);

    // Thruster wake & GW2 feathery dash sparks
    const speed = Math.hypot(this.player.vx, this.player.vy);
    if (speed > 30) {
      this.grid.applyWake(this.player.x, this.player.y, this.player.vx, this.player.vy, 130);
      this.particleSystem.emitThruster(this.player, dt, this.globalTime);
    }

    // 2. Pacifism Wave Director & Gate Spawner
    this.updateWaveDirector(dt);
    this.updateGateSpawner(dt);

    // 3. Update Gates & check Swept Collisions (Posts vs. Energy Beam)
    this.updateGates(dt);
    if (!this.player.alive) return;

    // 4. Update Expanding Shockwaves (vaporizing caught Blue Diamonds)
    this.updateShockwaves(dt);

    // 5. Update Blue Diamond Enemies (herding + separation + player collision)
    this.updateEnemies(dt);
    if (!this.player.alive) return;

    // 6. Update Geoms (magnetic pickup & multiplier climbs)
    this.updateGeoms(dt);

    // 7. Update 18,000-Capacity Particles, Popups, 3D Grid, Camera
    this.particleSystem.update(dt, this.grid);
    this.updatePopups(dt);
    this.grid.update(dt);
    this.renderer.updateCamera(dt, this.player);

    // Smoothly animate displayed score
    if (this.displayScore < this.score) {
      const diff = this.score - this.displayScore;
      this.displayScore += Math.max(1, Math.ceil(diff * Math.min(1, dt * 16)));
      if (this.displayScore > this.score) this.displayScore = this.score;
    }

    // Check Medal Milestones & New High Score
    this.checkMilestones();

    // Scale soundtrack filter energy with enemy swarm density
    this.audio.setIntensity(Math.min(1, this.enemies.length / 180));
  }

  updateAttract(dt) {
    const cx = ARENA_W * 0.5 + Math.cos(this.globalTime * 0.58) * 350;
    const cy = ARENA_H * 0.5 + Math.sin(this.globalTime * 0.82) * 190;

    for (let i = 0; i < this.gates.length; i++) {
      const gate = this.gates[i];
      gate.update(dt);
      this.particleSystem.emitGateCrackle(gate, dt);
      this.grid.applyGateAura(gate.x, gate.y, 110, dt);
    }

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const dx = cx - e.x;
      const dy = cy - e.y;
      const d = Math.hypot(dx, dy) || 1;
      e.vx += ((dx / d) * 200 - e.vx) * (1 - Math.exp(-2.8 * dt));
      e.vy += ((dy / d) * 200 - e.vy) * (1 - Math.exp(-2.8 * dt));
      e.x += e.vx * dt;
      e.y += e.vy * dt;
    }

    this.attractDemoTimer -= dt;
    if (this.attractDemoTimer <= 0) {
      this.attractDemoTimer = 2.25;
      const rx = 240 + Math.random() * (ARENA_W - 480);
      const ry = 180 + Math.random() * (ARENA_H - 360);
      const pal = this.particleSystem.emitAttractBurst(rx, ry, this.attractBlastCount++);
      this.grid.applyExplosiveForce(rx, ry, 9800, 820, pal.gridRGB, 1.55);
      this.grid.triggerWallTint(pal.gridRGB, 0.85);
      this.shockwaves.push(new Shockwave(rx, ry, 280, 0.38, pal.ringRGB));
      this.renderer.addShake(11);
    }

    this.updateShockwaves(dt, true);
    this.particleSystem.update(dt, this.grid);
  }

  updateWaveDirector(dt) {
    this.waveTimer -= dt;
    if (this.waveTimer > 0) return;

    const t = this.getDifficultyTime();
    const maxEnemies = 750;
    if (this.enemies.length >= maxEnemies) {
      this.waveTimer = 0.45;
      return;
    }

    // Relentless GW2 Pacifism marathon curve (continues scaling hard past 4-5+ minutes!)
    // Speed: 172 u/s -> ~232 @ 1m -> ~281 @ 2m -> ~314 @ 3m -> asymptotically approaches 340 u/s (~84% ship speed)
    const baseSpeed = 172 + 168 * (1 - Math.exp(-t / 135));
    // Wave size: 10 @ 0:00 -> ~34 @ 1m -> ~58 @ 2m -> 88 @ 3:15+
    const waveSize = Math.min(88, Math.floor(10 + t * 0.4));
    // Spawn cadence: 2.35s @ 0:00 -> 1.45s @ 1m -> 0.92s @ 2m -> 0.60s @ 3:30+
    const cadence = Math.max(0.60, 2.35 * Math.exp(-t / 145) + 0.25);
    const spawnDur = Math.max(0.62, 0.90 - t * 0.0014);
    this.waveTimer = cadence * (0.85 + Math.random() * 0.3);

    const roll = Math.random();
    if (t < 12) {
      // Brief opening warmup squad
      this.spawnCornerSwarm(waveSize, baseSpeed, spawnDur);
    } else if (t < 75) {
      // Escalation phase (0:12 - 1:15)
      if (roll < 0.30) {
        this.spawnCornerSwarm(waveSize, baseSpeed, spawnDur);
      } else if (roll < 0.65) {
        const half = Math.ceil(waveSize * 0.56);
        this.spawnCornerSwarm(half, baseSpeed, spawnDur);
        this.spawnCornerSwarm(half, baseSpeed, spawnDur);
      } else if (roll < 0.86) {
        this.spawnPerimeterWave(Math.min(26, Math.max(12, Math.floor(waveSize * 0.65))), baseSpeed, spawnDur);
      } else {
        this.spawnRingFormation(Math.min(28, Math.floor(waveSize * 0.85)), baseSpeed, spawnDur);
      }
    } else {
      // Full GW2 Mayhem phase (1:15+): unlocks 4-corner ambushes & opposing dual-wall sweeps!
      if (roll < 0.24) {
        this.spawnFourCornerAmbush(Math.ceil(waveSize * 0.32), baseSpeed, spawnDur);
      } else if (roll < 0.48) {
        // Dual-flank heavy pincer
        const half = Math.ceil(waveSize * 0.6);
        this.spawnCornerSwarm(half, baseSpeed, spawnDur);
        this.spawnCornerSwarm(half, baseSpeed, spawnDur);
      } else if (roll < 0.72) {
        // Opposing dual-wall sweep (top+bottom or left+right)
        const side = Math.random() < 0.5 ? 0 : 2;
        const perWall = Math.min(22, Math.max(12, Math.ceil(waveSize * 0.36)));
        this.spawnPerimeterWave(perWall, baseSpeed, spawnDur, side);
        this.spawnPerimeterWave(perWall, baseSpeed, spawnDur, side + 1);
      } else if (roll < 0.88) {
        this.spawnRingFormation(Math.min(34, Math.floor(waveSize * 0.72)), baseSpeed, spawnDur);
      } else {
        this.spawnCornerSwarm(waveSize, baseSpeed, spawnDur);
      }
    }

    this.audio.playWaveSpawn();
  }

  spawnFourCornerAmbush(perCorner, speed, spawnDur = 0.8) {
    const corners = [
      { x: 115, y: 115 },
      { x: ARENA_W - 115, y: 115 },
      { x: 115, y: ARENA_H - 115 },
      { x: ARENA_W - 115, y: ARENA_H - 115 },
    ];
    for (let k = 0; k < corners.length; k++) {
      const origin = corners[k];
      if (Math.hypot(origin.x - this.player.x, origin.y - this.player.y) < 230) continue;
      this.spawnSquadAt(origin.x, origin.y, perCorner, speed, spawnDur);
    }
  }

  spawnCornerSwarm(count, speed, spawnDur = 0.9) {
    const corners = [
      { x: 115, y: 115 },
      { x: ARENA_W - 115, y: 115 },
      { x: 115, y: ARENA_H - 115 },
      { x: ARENA_W - 115, y: ARENA_H - 115 },
      { x: ARENA_W * 0.5, y: 95 },
      { x: ARENA_W * 0.5, y: ARENA_H - 95 },
    ];

    const valid = corners.filter(
      (c) => Math.hypot(c.x - this.player.x, c.y - this.player.y) > 280
    );
    const origin = valid[Math.floor(Math.random() * valid.length)] || corners[0];
    this.spawnSquadAt(origin.x, origin.y, count, speed, spawnDur);
  }

  spawnSquadAt(oxCenter, oyCenter, count, speed, spawnDur) {
    this.grid.applyImplosiveForce(oxCenter, oyCenter, 1350, 220, [35, 195, 255]);

    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const step = 28;
    let spawned = 0;
    for (let r = 0; r < rows && spawned < count; r++) {
      for (let c = 0; c < cols && spawned < count; c++) {
        const ox = (c - (cols - 1) * 0.5) * step + (Math.random() - 0.5) * 4;
        const oy = (r - (rows - 1) * 0.5) * step + (Math.random() - 0.5) * 4;
        const x = Math.max(36, Math.min(ARENA_W - 36, oxCenter + ox));
        const y = Math.max(36, Math.min(ARENA_H - 36, oyCenter + oy));
        if (Math.hypot(x - this.player.x, y - this.player.y) < 165) continue;
        this.enemies.push(new BlueDiamond(x, y, speed * (0.95 + Math.random() * 0.1), spawnDur));
        spawned++;
      }
    }
  }

  spawnPerimeterWave(count, speed, spawnDur = 0.9, forcedSide = -1) {
    const side = forcedSide >= 0 ? forcedSide : Math.floor(Math.random() * 4);
    const isHorizontal = side === 0 || side === 1;
    const wallLen = isHorizontal ? ARENA_W - 110 : ARENA_H - 110;
    const wallSpawnDur = Math.max(spawnDur + 0.3, 1.1);
    const effectiveCount = isHorizontal ? count : Math.min(count, 20);

    // Guarantee wide escape gaps (~220u each): two lanes on wide top/bottom walls, one on left/right walls.
    const gapHalfF = 110 / wallLen;
    const gaps = isHorizontal
      ? [0.3 + (Math.random() - 0.5) * 0.08, 0.7 + (Math.random() - 0.5) * 0.08]
      : [0.5 + (Math.random() - 0.5) * 0.24];

    for (let i = 0; i < effectiveCount; i++) {
      const f = (i + 0.5) / effectiveCount;
      if (gaps.some((g) => Math.abs(f - g) < gapHalfF)) continue;

      let x, y;
      if (side === 0) {
        x = 55 + f * wallLen;
        y = 52 + (Math.random() - 0.5) * 24;
      } else if (side === 1) {
        x = 55 + f * wallLen;
        y = ARENA_H - 52 + (Math.random() - 0.5) * 24;
      } else if (side === 2) {
        x = 52 + (Math.random() - 0.5) * 24;
        y = 55 + f * wallLen;
      } else {
        x = ARENA_W - 52 + (Math.random() - 0.5) * 24;
        y = 55 + f * wallLen;
      }
      if (Math.hypot(x - this.player.x, y - this.player.y) < 220) continue;
      this.enemies.push(
        new BlueDiamond(x, y, speed * (0.90 + Math.random() * 0.08), wallSpawnDur)
      );
    }
  }

  spawnRingFormation(count, speed, spawnDur = 0.9) {
    const ringR = 360;
    const cx = Math.max(ringR + 40, Math.min(ARENA_W - ringR - 40, this.player.x));
    const cy = Math.max(ringR + 40, Math.min(ARENA_H - ringR - 40, this.player.y));
    const offset = Math.random() * Math.PI * 2;
    const ringSpawnDur = Math.max(spawnDur + 0.35, 1.15);
    // Leave two wide opposite escape gaps (~37° each, ~226u wide) so the ring is always fair to break out of.
    const gapHalfAngle = 0.32;
    for (let i = 0; i < count; i++) {
      const rel = (i / count) * Math.PI * 2;
      const distGap1 = Math.min(rel, Math.PI * 2 - rel);
      const distGap2 = Math.abs(rel - Math.PI);
      if (distGap1 < gapHalfAngle || distGap2 < gapHalfAngle) continue;

      const a = offset + rel;
      const x = cx + Math.cos(a) * ringR;
      const y = cy + Math.sin(a) * ringR;
      if (Math.hypot(x - this.player.x, y - this.player.y) < 220) continue;
      this.enemies.push(
        new BlueDiamond(x, y, speed * (0.88 + Math.random() * 0.08), ringSpawnDur)
      );
    }
  }

  updateGateSpawner(dt) {
    // Gate count ramps from 9 -> 18, turning late-game arena into a high-risk coil minefield!
    const t = this.getDifficultyTime();
    const targetGates = Math.min(18, 9 + Math.floor(t / 20));
    const urgentFloor = Math.min(9, 6 + Math.floor(t / 60));
    this.gateSpawnTimer -= dt;

    const needsUrgentGate = this.gates.length < urgentFloor;
    if (this.gates.length < targetGates && (this.gateSpawnTimer <= 0 || needsUrgentGate)) {
      this.spawnSafeGate();
      this.gateSpawnTimer = needsUrgentGate ? 0.45 : Math.max(0.65, 1.85 - t * 0.0075);
    }
  }

  spawnSafeGate() {
    const margin = 120;
    let bestX = ARENA_W * 0.5;
    let bestY = ARENA_H * 0.5;
    let found = false;

    for (let attempt = 0; attempt < 24; attempt++) {
      const gx = margin + Math.random() * (ARENA_W - margin * 2);
      const gy = margin + Math.random() * (ARENA_H - margin * 2);

      if (Math.hypot(gx - this.player.x, gy - this.player.y) < 190) continue;

      let overlapsGate = false;
      for (let i = 0; i < this.gates.length; i++) {
        if (Math.hypot(gx - this.gates[i].x, gy - this.gates[i].y) < 175) {
          overlapsGate = true;
          break;
        }
      }
      if (!overlapsGate) {
        bestX = gx;
        bestY = gy;
        found = true;
        break;
      }
    }

    if (!found) {
      bestX = this.player.x < ARENA_W * 0.5 ? ARENA_W - 220 : 220;
      bestY = this.player.y < ARENA_H * 0.5 ? ARENA_H - 200 : 200;
    }

    const gateScale = Math.min(2.1, 1.0 + this.getDifficultyTime() / 165);
    const gate = new Gate(bestX, bestY, Math.random() * Math.PI, gateScale);
    this.gates.push(gate);
    this.grid.applyImplosiveForce(bestX, bestY, 850, 150, [255, 165, 65]);
    this.audio.playGateSpawn();
  }

  updateGates(dt) {
    const p = this.player;
    for (let i = this.gates.length - 1; i >= 0; i--) {
      const gate = this.gates[i];
      gate.update(dt);

      if (!gate.active) continue;

      // Subtle living electric aura & sparks shedding off active gates
      this.particleSystem.emitGateCrackle(gate, dt);
      this.grid.applyGateAura(gate.x, gate.y, 112, dt);

      const { ax, ay, bx, by, cos, sin } = gate.getEndpoints();

      // 1. Check LETHAL crimson-orange end-posts FIRST (swept check)
      if (p.invulnTimer <= 0) {
        const lethalR = p.hitRadius + gate.postHitRadius;
        const lethalR2 = lethalR * lethalR;
        const distA2 = pointToSegmentDistSq(ax, ay, p.prevX, p.prevY, p.x, p.y);
        const distB2 = pointToSegmentDistSq(bx, by, p.prevX, p.prevY, p.x, p.y);
        if (distA2 < lethalR2 || distB2 < lethalR2) {
          this.killPlayer('GATE ANCHOR POST');
          return;
        }
      }

      // 2. Check INNER ENERGY BEAM crossing / contact -> DETONATE GATE!
      const inset = gate.postRadius * 0.7;
      const iax = ax + cos * inset;
      const iay = ay + sin * inset;
      const ibx = bx - cos * inset;
      const iby = by - sin * inset;

      const beamHitR = p.hitRadius + 6.5;
      const crossed =
        segmentsIntersect(p.prevX, p.prevY, p.x, p.y, iax, iay, ibx, iby) ||
        pointToSegmentDistSq(p.x, p.y, iax, iay, ibx, iby) < beamHitR * beamHitR;

      if (crossed) {
        this.detonateGate(i, gate);
      }
    }
  }

  detonateGate(index, gate) {
    this.gates.splice(index, 1);
    const blastIdx = this.gatesTriggered;
    this.gatesTriggered += 1;

    const gateBonus = 50 * this.multiplier;
    this.score += gateBonus;

    // MASSIVE 2,700-spark GW2 gate supernova cycling Hot Pink/Magenta -> Blazing Yellow-Gold -> Orange -> Cyan!
    const { ax, ay, bx, by } = gate.getEndpoints();
    const pal = this.particleSystem.emitGateExplosion(gate.x, gate.y, ax, ay, bx, by, blastIdx);

    // Expanding invisible kill-wave + COLOSSAL reverberating elastic grid warp (no big circle sprite!)
    const sw = new Shockwave(gate.x, gate.y, 305, 0.30, pal.ringRGB);
    sw.points = gateBonus;
    sw.paletteIndex = blastIdx;
    sw.gridRGB = pal.gridRGB;
    this.shockwaves.push(sw);

    this.grid.applyExplosiveForce(gate.x, gate.y, 17500, 980, pal.gridRGB, 1.9);
    this.grid.triggerWallTint(pal.gridRGB, 0.95);
    this.renderer.addShake(14);
    this.renderer.addFlash(0.12, `${pal.gridRGB[0]}, ${pal.gridRGB[1]}, ${pal.gridRGB[2]}`);

    this.audio.playGateBlast();
  }

  updateShockwaves(dt, isVisualOnly = false) {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      const t = Math.min(1, sw.age / sw.duration);
      const ease = 1 - Math.pow(1 - t, 2.35);
      sw.radius = 18 + (sw.maxRadius - 18) * ease;

      // Drive a live traveling elastic wave crest across the neon grid as the blast sweeps outward!
      const waveFade = 1 - t;
      if (waveFade > 0.08) {
        const waveRGB = sw.gridRGB || [255, 80, 185];
        this.grid.applyRingWaveForce(
          sw.x,
          sw.y,
          sw.radius * 1.45,
          125,
          26000 * waveFade * dt,
          waveRGB
        );
      }

      if (!isVisualOnly) {
        let frameKills = 0;
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (!e.active && e.spawnTimer < e.spawnDuration * 0.55) continue;

          const dx = e.x - sw.x;
          const dy = e.y - sw.y;
          const hitR = sw.radius + e.radius * 0.7;
          if (dx * dx + dy * dy <= hitR * hitR) {
            this.vaporizeEnemy(j, e, sw);
            frameKills++;
          }
        }
        if (frameKills > 0) {
          this.audio.playEnemyCascade(frameKills, sw.kills);
        }
      }

      if (sw.age >= sw.duration) {
        if (!isVisualOnly && sw.kills > 0) {
          if (sw.kills > this.biggestBlast) {
            this.biggestBlast = sw.kills;
          }
          if (sw.kills >= 12) {
            this.addPopup(
              sw.x,
              sw.y - 16,
              `${sw.kills}× BLAST!`,
              '255, 226, 115',
              sw.kills >= 30 ? 24 : 18,
              true
            );
            this.addPopup(
              sw.x,
              sw.y + 12,
              `+${sw.points.toLocaleString()}`,
              '130, 245, 255',
              13,
              false
            );
            this.renderer.addShake(Math.min(26, 12 + sw.kills * 0.34));
            if (sw.kills >= 16) {
              this.particleSystem.emitMegaBlastFireworks(sw.x, sw.y, sw.kills, sw.paletteIndex || 0);
              this.grid.applyExplosiveForce(sw.x, sw.y, 7500, 920, [255, 65, 185], 1.6);
            }
            if (sw.kills >= 25) {
              this.renderer.addFlash(0.28, '255, 215, 130');
              this.audio.playMegaBlastChord(sw.kills);
            }
          } else {
            this.addPopup(
              sw.x,
              sw.y,
              `+${sw.points.toLocaleString()}`,
              '180, 248, 255',
              13,
              false
            );
          }
        }
        this.shockwaves.splice(i, 1);
      }
    }
  }

  vaporizeEnemy(index, enemy, shockwave) {
    this.enemies.splice(index, 1);
    this.kills += 1;
    shockwave.kills += 1;

    const pts = 50 * this.multiplier;
    this.score += pts;
    shockwave.points += pts;

    // Drop glowing emerald Geom kicked outward from blast center
    const dx = enemy.x - shockwave.x;
    const dy = enemy.y - shockwave.y;
    const dist = Math.hypot(dx, dy) || 1;
    const kick = 100 + Math.random() * 125;
    const spread = (Math.random() - 0.5) * 0.72;
    const ang = Math.atan2(dy / dist, dx / dist) + spread;
    this.geoms.push(new Geom(enemy.x, enemy.y, Math.cos(ang) * kick, Math.sin(ang) * kick));

    // Shatter enemy into its exact 8 spinning wireframe line segments!
    this.particleSystem.emitEnemyShatter(enemy, shockwave.x, shockwave.y, this.globalTime);

    // Secondary 3D grid ripple for shimmering chain-reaction turbulence
    if (shockwave.kills % 2 === 1) {
      this.grid.applyExplosiveForce(enemy.x, enemy.y, 820, 125, [55, 228, 255], 0.85);
    }
  }

  updateEnemies(dt) {
    const p = this.player;
    const count = this.enemies.length;
    if (count === 0) return;

    const cells = this.spatialCells;
    for (let i = 0; i < cells.length; i++) {
      cells[i].length = 0;
    }

    const invCell = 1 / this.cellSize;
    for (let i = 0; i < count; i++) {
      const e = this.enemies[i];
      if (!e.active) {
        e.spawnTimer += dt;
        if (e.spawnTimer >= e.spawnDuration) {
          e.active = true;
          this.grid.applyExplosiveForce(e.x, e.y, 440, 82, [45, 205, 255], 0.65);
        }
        continue;
      }
      const cx = Math.max(0, Math.min(this.hashCols - 1, (e.x * invCell) | 0));
      const cy = Math.max(0, Math.min(this.hashRows - 1, (e.y * invCell) | 0));
      cells[cy * this.hashCols + cx].push(e);
    }

    // Tighter separation lets massive Blue Diamond herds pack into glowing cyan-white GW2 rivers!
    const sepRadius = 22;
    const sepRadiusSq = sepRadius * sepRadius;
    const hitCheckDist = p.hitRadius + 10.0;
    const hitCheckDistSq = hitCheckDist * hitCheckDist;

    for (let i = 0; i < count; i++) {
      const e = this.enemies[i];
      if (!e.active) continue;

      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const d2 = dx * dx + dy * dy;
      const dist = Math.sqrt(d2) || 1;

      const dirX = dx / dist;
      const dirY = dy / dist;

      const cx = Math.max(0, Math.min(this.hashCols - 1, (e.x * invCell) | 0));
      const cy = Math.max(0, Math.min(this.hashRows - 1, (e.y * invCell) | 0));
      let sepX = 0;
      let sepY = 0;

      for (let oy = -1; oy <= 1; oy++) {
        const ny = cy + oy;
        if (ny < 0 || ny >= this.hashRows) continue;
        const rowOff = ny * this.hashCols;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = cx + ox;
          if (nx < 0 || nx >= this.hashCols) continue;
          const bucket = cells[rowOff + nx];
          for (let b = 0; b < bucket.length; b++) {
            const other = bucket[b];
            if (other === e) continue;
            const sdx = e.x - other.x;
            const sdy = e.y - other.y;
            const sd2 = sdx * sdx + sdy * sdy;
            if (sd2 > 0.01 && sd2 < sepRadiusSq) {
              const sd = Math.sqrt(sd2);
              const push = (1 - sd / sepRadius) * 1.45;
              sepX += (sdx / sd) * push;
              sepY += (sdy / sd) * push;
            }
          }
        }
      }

      const desiredVx = (dirX + sepX * 0.72) * e.maxSpeed;
      const desiredVy = (dirY + sepY * 0.72) * e.maxSpeed;

      // Turn agility ramps gently so late-game hordes carve tighter corners
      const turnRate = 4.6 + Math.min(2.6, this.getDifficultyTime() * 0.012);
      const turnLerp = 1 - Math.exp(-turnRate * dt);
      e.vx += (desiredVx - e.vx) * turnLerp;
      e.vy += (desiredVy - e.vy) * turnLerp;

      const spd = Math.hypot(e.vx, e.vy);
      if (spd > e.maxSpeed * 1.12) {
        const s = (e.maxSpeed * 1.12) / spd;
        e.vx *= s;
        e.vy *= s;
      }

      e.x += e.vx * dt;
      e.y += e.vy * dt;

      const pad = 16;
      if (e.x < pad) { e.x = pad; e.vx = Math.abs(e.vx) * 0.5; }
      else if (e.x > ARENA_W - pad) { e.x = ARENA_W - pad; e.vx = -Math.abs(e.vx) * 0.5; }
      if (e.y < pad) { e.y = pad; e.vy = Math.abs(e.vy) * 0.5; }
      else if (e.y > ARENA_H - pad) { e.y = ARENA_H - pad; e.vy = -Math.abs(e.vy) * 0.5; }

      if (p.invulnTimer <= 0) {
        const cdx = p.x - e.x;
        const cdy = p.y - e.y;
        if (cdx * cdx + cdy * cdy < hitCheckDistSq) {
          this.killPlayer('BLUE DIAMOND');
          return;
        }
      }
    }
  }

  updateGeoms(dt) {
    const p = this.player;
    const playerSpeed = Math.hypot(p.vx, p.vy);
    const magnetRadius = 115 + Math.min(35, playerSpeed * 0.08);
    const magnetRadiusSq = magnetRadius * magnetRadius;
    const pickupRadiusSq = 26 * 26;
    const drag = Math.exp(-3.4 * dt);
    this.geomGridPulseCooldown = Math.max(0, (this.geomGridPulseCooldown || 0) - dt);

    let collectedCount = 0;

    const collectGeom = (index) => {
      this.geoms.splice(index, 1);
      this.multiplier += 1;
      if (this.multiplier > this.peakMultiplier) {
        this.peakMultiplier = this.multiplier;
      }
      this.score += 10 * this.multiplier;
      this.particleSystem.emitGeomPickup(p.x, p.y);
      // Subtle, rate-limited emerald ripple so vacuuming swarms stays readable.
      if (collectedCount === 0 && this.geomGridPulseCooldown <= 0) {
        this.grid.applyExplosiveForce(p.x, p.y, 220, 85, [45, 165, 65], 0.18);
        this.geomGridPulseCooldown = 0.14;
      }
      collectedCount++;
    };

    for (let i = this.geoms.length - 1; i >= 0; i--) {
      const g = this.geoms[i];
      g.age += dt;
      if (!g.magnetized && g.age >= g.maxLife) {
        this.geoms.splice(i, 1);
        continue;
      }

      g.angle += g.angVel * dt;

      const dx = p.x - g.x;
      const dy = p.y - g.y;
      const d2 = dx * dx + dy * dy;

      if (d2 < pickupRadiusSq) {
        collectGeom(i);
        continue;
      }

      if (!g.magnetized && d2 < magnetRadiusSq) {
        g.magnetized = true;
      }

      if (g.magnetized) {
        g.magnetTime += dt;
        const dist = Math.sqrt(d2) || 1;
        const nx = dx / dist;
        const ny = dy / dist;
        // Always outpace the ship so latched geoms never fall behind or orbit.
        const targetSpeed = Math.min(
          1100,
          Math.max(playerSpeed + 220, 440 + g.magnetTime * 1650)
        );
        const homingBlend = 1 - Math.exp(-(10 + g.magnetTime * 28) * dt);
        g.vx += (nx * targetSpeed - g.vx) * homingBlend;
        g.vy += (ny * targetSpeed - g.vy) * homingBlend;
      } else {
        g.vx *= drag;
        g.vy *= drag;
      }

      const prevX = g.x;
      const prevY = g.y;
      g.x += g.vx * dt;
      g.y += g.vy * dt;

      if (g.magnetized && pointToSegmentDistSq(p.x, p.y, prevX, prevY, g.x, g.y) < pickupRadiusSq) {
        collectGeom(i);
        continue;
      }

      if (!g.magnetized) {
        const pad = 12;
        if (g.x < pad) { g.x = pad; g.vx = Math.abs(g.vx) * 0.6; }
        else if (g.x > ARENA_W - pad) { g.x = ARENA_W - pad; g.vx = -Math.abs(g.vx) * 0.6; }
        if (g.y < pad) { g.y = pad; g.vy = Math.abs(g.vy) * 0.6; }
        else if (g.y > ARENA_H - pad) { g.y = ARENA_H - pad; g.vy = -Math.abs(g.vy) * 0.6; }
      }
    }

    if (collectedCount > 0) {
      this.audio.playGeomPickup(collectedCount);
      if (this.callbacks.onMultiplierPop) {
        this.callbacks.onMultiplierPop();
      }
    }
  }

  killPlayer(cause) {
    this.player.alive = false;
    this.causeOfDeath = cause;
    this.mode = 'dying';
    this.dyingTimer = 1.3;

    // Massive supernova shatter & colossal 3D grid crater (visual-only shockwave!)
    this.grid.applyExplosiveForce(this.player.x, this.player.y, 6800, 520, [255, 75, 125], 2.0);
    this.shockwaves.push(new Shockwave(this.player.x, this.player.y, 420, 0.62, '255, 85, 130'));
    this.particleSystem.emitPlayerDeath(this.player.x, this.player.y);

    this.renderer.addShake(28);
    this.renderer.addFlash(0.45, '255, 115, 145');
    this.audio.playPlayerDeath();
    this.audio.stopMusic();
  }

  finishGameOver() {
    this.mode = 'gameover';
    this.displayScore = this.score;

    const prevBest = this.highScore;
    const isNewBest = this.score > prevBest && this.score > 0;

    const runSummary = {
      id: Date.now(),
      score: this.score,
      time: this.runTime,
      kills: this.kills,
      gates: this.gatesTriggered,
      peakMult: this.peakMultiplier,
      biggestBlast: this.biggestBlast,
      cause: this.causeOfDeath,
      medal: getMedalForScore(this.score),
      isNewBest,
    };

    if (this.score > 0) {
      this.saveRunToLeaderboard({
        id: runSummary.id,
        score: this.score,
        time: this.runTime,
        peakMult: this.peakMultiplier,
      });
    }

    if (this.callbacks.onGameOver) {
      this.callbacks.onGameOver(runSummary, this.leaderboard);
    }
  }

  checkMilestones() {
    const medal = getMedalForScore(this.score);
    if (medal && medal.id !== this.currentMedalId) {
      this.currentMedalId = medal.id;
      this.addPopup(
        ARENA_W * 0.5,
        125,
        `${medal.name} MEDAL UNLOCKED!`,
        '255, 228, 110',
        22,
        true
      );
      this.audio.playMilestone();
    }

    if (!this.beatRecordThisRun && this.highScore > 0 && this.score > this.highScore) {
      this.beatRecordThisRun = true;
      this.addPopup(ARENA_W * 0.5, 90, 'NEW HIGH SCORE!', '90, 255, 165', 20, true);
      this.audio.playMilestone();
    }
  }

  addPopup(x, y, text, rgb, fontSize = 15, big = false) {
    this.popups.push({
      x: Math.max(90, Math.min(ARENA_W - 90, x)),
      y: Math.max(40, Math.min(ARENA_H - 40, y)),
      text,
      rgb,
      fontSize,
      big,
      age: 0,
      duration: big ? 1.35 : 0.95,
    });
  }

  updatePopups(dt) {
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += dt;
      pop.y -= 28 * dt;
      if (pop.age >= pop.duration) {
        this.popups.splice(i, 1);
      }
    }
  }

  getRenderState() {
    const s = this._renderState;
    s.time = this.globalTime;
    s.paused = this.mode === 'paused';
    s.particleDtScale = this.mode === 'dying' ? 0.42 : this.mode === 'gameover' ? 0.55 : 1.0;
    s.gates = this.gates;
    s.enemies = this.enemies;
    s.geoms = this.geoms;
    s.shockwaves = this.shockwaves;
    s.popups = this.popups;
    s.mouseTarget = this.mode === 'playing' ? this.input.getMouseTarget(this.renderer) : null;
    return s;
  }
}
