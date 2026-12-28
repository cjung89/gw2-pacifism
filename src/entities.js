// Core entities and geometry helpers for Geometry Wars 2: Pacifism

export const ARENA_W = 1760;
export const ARENA_H = 1040;

export const MEDALS = [
  { id: 'bronze', name: 'BRONZE', score: 250_000, color: '#cd7f32', className: 'medal-bronze' },
  { id: 'silver', name: 'SILVER', score: 1_500_000, color: '#cbd9ec', className: 'medal-silver' },
  { id: 'gold', name: 'GOLD', score: 5_000_000, color: '#ffd84d', className: 'medal-gold' },
  { id: 'platinum', name: 'PLATINUM', score: 20_000_000, color: '#58f0ff', className: 'medal-platinum' },
];

export function getMedalForScore(score) {
  let earned = null;
  for (let i = 0; i < MEDALS.length; i++) {
    if (score >= MEDALS[i].score) earned = MEDALS[i];
  }
  return earned;
}

export function getNextMedal(score) {
  for (let i = 0; i < MEDALS.length; i++) {
    if (score < MEDALS[i].score) return MEDALS[i];
  }
  return null;
}

// Distance squared from point (px, py) to segment (ax, ay)-(bx, by)
export function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = wx * vx + wy * vy;
  if (c1 <= 0) return wx * wx + wy * wy;
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) {
    const dx = px - bx;
    const dy = py - by;
    return dx * dx + dy * dy;
  }
  const t = c1 / c2;
  const projX = ax + t * vx;
  const projY = ay + t * vy;
  const dx = px - projX;
  const dy = py - projY;
  return dx * dx + dy * dy;
}

// Segment-segment intersection test (handles fast movement across gate beams)
export function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

export class Player {
  constructor() {
    this.reset();
  }

  reset() {
    this.x = ARENA_W * 0.5;
    this.y = ARENA_H * 0.5;
    this.prevX = this.x;
    this.prevY = this.y;
    this.vx = 0;
    this.vy = 0;
    this.angle = -Math.PI * 0.5;
    this.maxSpeed = 405;
    this.hitRadius = 8.4;
    this.alive = true;
    this.invulnTimer = 1.1; // Short spawn grace at start of run
    this.thrusterAccum = 0;
  }

  update(dt, moveX, moveY) {
    this.prevX = this.x;
    this.prevY = this.y;

    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }

    const mag = Math.hypot(moveX, moveY);
    const clampedMag = Math.min(1, mag);
    const targetVx = mag > 0.001 ? (moveX / mag) * this.maxSpeed * clampedMag : 0;
    const targetVy = mag > 0.001 ? (moveY / mag) * this.maxSpeed * clampedMag : 0;

    // Slightly calmer at small deflections for weaving, still crisp (full 16.5 at full stick).
    const response = mag > 0.05 ? 12.5 + 4.0 * clampedMag : 13.0;
    const lerp = 1 - Math.exp(-response * dt);
    this.vx += (targetVx - this.vx) * lerp;
    this.vy += (targetVy - this.vy) * lerp;

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // Clamp cleanly inside glowing arena walls
    const pad = 16;
    if (this.x < pad) {
      this.x = pad;
      if (this.vx < 0) this.vx = 0;
    } else if (this.x > ARENA_W - pad) {
      this.x = ARENA_W - pad;
      if (this.vx > 0) this.vx = 0;
    }
    if (this.y < pad) {
      this.y = pad;
      if (this.vy < 0) this.vy = 0;
    } else if (this.y > ARENA_H - pad) {
      this.y = ARENA_H - pad;
      if (this.vy > 0) this.vy = 0;
    }

    // Rotate smoothly toward heading
    const speed = Math.hypot(this.vx, this.vy);
    if (speed > 20) {
      const targetAngle = Math.atan2(this.vy, this.vx);
      let diff = targetAngle - this.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.angle += diff * (1 - Math.exp(-20 * dt));
    }
  }
}

export class Gate {
  constructor(x, y, angle, difficultyScale = 1.0) {
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.halfLength = 68;
    this.postRadius = 11.0;
    this.postHitRadius = 7.4;

    // Gates drift & rotate progressively faster as the run intensifies (1x -> 2.1x)
    const driftSpeed = (12 + Math.random() * 14) * difficultyScale;
    const driftDir = Math.random() * Math.PI * 2;
    this.vx = Math.cos(driftDir) * driftSpeed;
    this.vy = Math.sin(driftDir) * driftSpeed;
    this.angVel = (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.22) * difficultyScale;

    this.spawnTimer = 0;
    this.spawnDuration = 0.85;
    this.active = false;
    this.phase = Math.random() * Math.PI * 2;
  }

  getEndpoints() {
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);
    return {
      ax: this.x - cos * this.halfLength,
      ay: this.y - sin * this.halfLength,
      bx: this.x + cos * this.halfLength,
      by: this.y + sin * this.halfLength,
      cos,
      sin,
    };
  }

  update(dt) {
    if (!this.active) {
      this.spawnTimer += dt;
      if (this.spawnTimer >= this.spawnDuration) {
        this.active = true;
      }
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.angle += this.angVel * dt;

    // Bounce cleanly off safe arena margins so posts never clip outside walls
    const margin = this.halfLength + 24;
    if (this.x < margin) {
      this.x = margin;
      this.vx = Math.abs(this.vx);
    } else if (this.x > ARENA_W - margin) {
      this.x = ARENA_W - margin;
      this.vx = -Math.abs(this.vx);
    }
    if (this.y < margin) {
      this.y = margin;
      this.vy = Math.abs(this.vy);
    } else if (this.y > ARENA_H - margin) {
      this.y = ARENA_H - margin;
      this.vy = -Math.abs(this.vy);
    }
  }
}

export class BlueDiamond {
  constructor(x, y, maxSpeed, spawnDuration = 0.9) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.radius = 15.2;
    this.hitRadius = 10.2;
    this.maxSpeed = maxSpeed;
    this.spawnTimer = 0;
    this.spawnDuration = spawnDuration;
    this.active = false;
    this.phase = Math.random() * Math.PI * 2;
    this.dead = false;
  }
}

export class Geom {
  constructor(x, y, vx, vy) {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.angle = Math.random() * Math.PI * 2;
    this.angVel = (Math.random() < 0.5 ? -1 : 1) * (4.2 + Math.random() * 3.4);
    this.phase = Math.random() * Math.PI * 2;
    this.size = 5.8;
    this.age = 0;
    this.maxLife = 7.6;
    this.magnetized = false;
    this.magnetTime = 0;
  }
}

export class Shockwave {
  constructor(x, y, maxRadius = 258, duration = 0.25, rgb = '255, 165, 55') {
    this.x = x;
    this.y = y;
    this.radius = 18;
    this.maxRadius = maxRadius;
    this.age = 0;
    this.duration = duration;
    this.rgb = rgb;
    const parts = rgb.split(',');
    this.r = (parseFloat(parts[0]) || 255) / 255;
    this.g = (parseFloat(parts[1]) || 165) / 255;
    this.b = (parseFloat(parts[2]) || 55) / 255;
    this.kills = 0;
    this.points = 0;
    this.reported = false;
  }
}
