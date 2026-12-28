// Next-Gen Pure WebGPU (WGSL) HDR + Compute Shader Renderer for Geometry Wars 2: Pacifism
// Features:
//  - GPU Compute Shader Particle Simulation (160,000 particles integrated, swirled & bounced on GPU)
//  - GPU Compute Shader 3D Spring-Mass Deformable Grid (force injection, wave coupling & glow bleed on GPU)
//  - GPU 48-Light Dynamic Grid Light-Field (swarms, geoms, gates, ship & blasts illuminate the lattice)
//  - 6-Level Velvety Mip-Chain Bloom + ACES Tone Mapping (zero temporal ghosting)
//  - Shockwave Gravitational Lensing, Chromatic Aberration & Hardware GPU Timestamp Queries

import { PK_SPARK, PK_EMBER, PK_SHARD, PK_FLARE, PK_STICK, MAX_PARTICLES } from './particles.js?v=20';

// ---------------- Zero-Allocation Matrix Math (WebGPU Z in [0, 1]) ----------------

function mat4PerspectiveWGPU(out, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY * 0.5);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = -f; // Flip Y so arena Y=0 is at top while +X stays right
  out[10] = far * nf;
  out[11] = -1;
  out[14] = far * near * nf;
  return out;
}

function mat4LookAtOut(out, eyeX, eyeY, eyeZ, centerX, centerY, centerZ, upX, upY, upZ) {
  let zx = eyeX - centerX;
  let zy = eyeY - centerY;
  let zz = eyeZ - centerZ;
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = upY * zz - upZ * zy;
  let xy = upZ * zx - upX * zz;
  let xz = upX * zy - upY * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eyeX + xy * eyeY + xz * eyeZ);
  out[13] = -(yx * eyeX + yy * eyeY + yz * eyeZ);
  out[14] = -(zx * eyeX + zy * eyeY + zz * eyeZ);
  out[15] = 1;
  return out;
}

function mat4MultiplyOut(out, a, b) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4];
    const b1 = b[c * 4 + 1];
    const b2 = b[c * 4 + 2];
    const b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function mat4InvertOut(out, m) {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return out;
  det = 1 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

// Static player claw vertices (exact GW2 open hexagonal white C-claw silhouette)
const SHIP_S = 16.0;
const SHIP_LOCAL_X = new Float32Array([
  SHIP_S * 0.95, SHIP_S * 0.18, -SHIP_S * 0.88, -SHIP_S * 0.88,
  SHIP_S * 0.18, SHIP_S * 0.95,  SHIP_S * 0.42, -SHIP_S * 0.38, -SHIP_S * 0.38, SHIP_S * 0.42,
]);
const SHIP_LOCAL_Y = new Float32Array([
  -SHIP_S * 0.36, -SHIP_S * 0.86, -SHIP_S * 0.56,  SHIP_S * 0.56,
   SHIP_S * 0.86,  SHIP_S * 0.36,  SHIP_S * 0.46,  SHIP_S * 0.28, -SHIP_S * 0.28, -SHIP_S * 0.46,
]);

// GPU Buffer Limits & Struct Sizes (16-byte aligned for WGSL)
const MAX_SEGMENTS = 14000;     // Entity lines (grid rendered zero-copy from gridBuf!)
const SEG_FLOATS = 16;          // posA(4) + posB(4) + colA(4) + colB(4) where posA.w = width, posB.w = sharp

const MAX_STATIC_SPRITES = 6144; // Non-physics sprites (stars, diamond cores, coil glows, glints, geom pips)
const SPRITE_FLOATS = 16;        // pos(3)+age(1), vel(3)+maxLife(1), col(4), params(4)
                                 // params = (size, streak, kind, swirl)

const MAX_GRID_FORCES = 64;
const FORCE_FLOATS = 12;         // p0(cx,cy,radius,force), p1(r,g,b,kind), p2(param1,param2,dt,0)
                                 // kind: 0=explosive, 1=implosive, 2=ringWave, 3=wake, 4=gateAura

const MAX_GRID_LIGHTS = 48;
const GRID_LIGHT_FLOATS = 8;     // posRad(x, y, invRadSq, 0), colorInt(r, g, b, intensity)
const BLOOM_LEVELS = 6;

// ---------------- WGSL SHADERS ----------------

const PARTICLE_COMPUTE_WGSL = /* wgsl */ `
struct Particle {
  posAge: vec4f,      // xyz = pos, w = age
  velLife: vec4f,     // xyz = vel, w = maxLife (<=0 means dead)
  color: vec4f,       // rgb = HDR color, a = unused
  params: vec4f,      // x = size, y = streak, z = kind, w = swirl
}

struct SimParams {
  dt: f32,
  arenaW: f32,
  arenaH: f32,
  count: u32,
}

@group(0) @binding(0) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(1) var<uniform> sim: SimParams;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= sim.count) { return; }

  var p = particles[i];
  let maxLife = p.velLife.w;
  if (maxLife <= 0.0) { return; }

  let newAge = p.posAge.w + sim.dt;
  if (newAge >= maxLife) {
    p.velLife.w = 0.0;
    p.posAge.w = maxLife;
    particles[i] = p;
    return;
  }

  let kind = p.params.z;
  var vx = p.velLife.x;
  var vy = p.velLife.y;
  var vz = p.velLife.z;
  var px = p.posAge.x;
  var py = p.posAge.y;
  var pz = p.posAge.z;

  // Curl swirl (for non-shard/non-stick sparks)
  let sw = p.params.w;
  if (sw != 0.0 && kind < 1.5) {
    let a = sw * sim.dt;
    let ca = 1.0 - 0.5 * a * a;
    let nvx = vx * ca - vy * a;
    let nvy = vx * a + vy * ca;
    vx = nvx;
    vy = nvy;
  }

  // Match drag characteristics per kind
  var drag = 1.65;
  if (kind < 0.5) { drag = 1.6; }
  else if (kind < 1.5) { drag = 1.75; }
  else if (kind > 4.5) { drag = 1.55; }
  // Store per-particle drag encoded in color.a when > 0
  if (p.color.a > 0.05) {
    drag = p.color.a;
  }

  let d = drag * sim.dt;
  let damp = 1.0 / (1.0 + d + 0.5 * d * d);
  vx *= damp;
  vy *= damp;
  vz = (vz - pz * 3.8 * sim.dt) * damp;

  px += vx * sim.dt;
  py += vy * sim.dt;
  pz += vz * sim.dt;

  // Elastic arena wall ricochet
  let pad = 4.0;
  if (px < pad) {
    px = pad;
    vx = abs(vx) * 0.85;
  } else if (px > sim.arenaW - pad) {
    px = sim.arenaW - pad;
    vx = -abs(vx) * 0.85;
  }
  if (py < pad) {
    py = pad;
    vy = abs(vy) * 0.85;
  } else if (py > sim.arenaH - pad) {
    py = sim.arenaH - pad;
    vy = -abs(vy) * 0.85;
  }

  p.posAge = vec4f(px, py, pz, newAge);
  p.velLife = vec4f(vx, vy, vz, maxLife);
  particles[i] = p;
}
`;

const GRID_COMPUTE_WGSL = /* wgsl */ `
struct GridNode {
  restPos: vec4f,   // xy = ox, oy, z = pinned (0/1), w = unused
  pos: vec4f,       // xyz = x, y, z, w = unused
  vel: vec4f,       // xyz = vx, vy, vz, w = unused
  glowCol: vec4f,   // rgb = gr, gg, gb, w = glow
}

struct GridForce {
  p0: vec4f,  // xy = cx, cy, z = radius, w = force
  p1: vec4f,  // rgb = color, w = kind (0=expl, 1=impl, 2=ring, 3=wake, 4=gateAura)
  p2: vec4f,  // x = bandWidth/vx, y = zPunch/vy, z = dt, w = unused
}

struct GridParams {
  cols: u32,
  rows: u32,
  forceCount: u32,
  spacing: f32,
  dt: f32,
  anchorK: f32,
  neighborK: f32,
  zAnchorK: f32,
  zNeighborK: f32,
  damping: f32,
  zDamping: f32,
  glowDecay: f32,
}

@group(0) @binding(0) var<storage, read> src: array<GridNode>;
@group(0) @binding(1) var<storage, read_write> dst: array<GridNode>;
@group(0) @binding(2) var<storage, read> forces: array<GridForce>;
@group(0) @binding(3) var<uniform> gp: GridParams;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let c = gid.x;
  let r = gid.y;
  if (c >= gp.cols || r >= gp.rows) { return; }

  let idx = r * gp.cols + c;
  var node = src[idx];

  // Keep pinned perimeter vertices fixed
  if (c == 0u || c == gp.cols - 1u || r == 0u || r == gp.rows - 1u || node.restPos.z > 0.5) {
    dst[idx] = node;
    return;
  }

  let left = src[idx - 1u];
  let right = src[idx + 1u];
  let up = src[idx - gp.cols];
  let down = src[idx + gp.cols];

  let px = node.pos.x;
  let py = node.pos.y;
  let pz = node.pos.z;

  var vx = node.vel.x;
  var vy = node.vel.y;
  var vz = node.vel.z;
  var g = node.glowCol.w;
  var cr = node.glowCol.x;
  var cg = node.glowCol.y;
  var cb = node.glowCol.z;

  // Apply queued force injectors for this frame
  for (var fi = 0u; fi < gp.forceCount; fi++) {
    let f = forces[fi];
    let kind = u32(f.p1.w + 0.5);
    let cx = f.p0.x;
    let cy = f.p0.y;
    let radius = f.p0.z;
    let strength = f.p0.w;
    let nr = f.p1.x;
    let ng = f.p1.y;
    let nb = f.p1.z;

    if (kind == 0u) {
      // Explosive blast
      let dx = px - cx;
      let dy = py - cy;
      let d2 = dx * dx + dy * dy;
      if (d2 < radius * radius) {
        let dist = sqrt(d2);
        let fall = 1.0 - dist / radius;
        let fall2 = fall * fall;
        if (dist > 0.001) {
          let s = (strength * fall2) / (dist + 22.0);
          vx += dx * s;
          vy += dy * s;
        }
        let rimWave = cos(fall * 3.14159265 * 1.45);
        vz += (-strength * 0.16 * fall2 + strength * 0.055 * rimWave * fall) * f.p2.y;
        let glowAdd = min(2.6, fall * 2.35);
        if (glowAdd > g * 0.25) {
          let blend = min(1.0, fall * 1.45);
          g = min(2.8, g + glowAdd * 0.95);
          cr += (nr - cr) * blend;
          cg += (ng - cg) * blend;
          cb += (nb - cb) * blend;
        }
      }
    } else if (kind == 1u) {
      // Implosive pinch
      let dx = cx - px;
      let dy = cy - py;
      let d2 = dx * dx + dy * dy;
      if (d2 < radius * radius && d2 > 0.001) {
        let dist = sqrt(d2);
        let fall = 1.0 - dist / radius;
        let s = (strength * fall) / (dist + 26.0);
        vx += dx * s;
        vy += dy * s;
        vz += strength * 0.08 * fall * fall;
        let ga = fall * 0.85;
        if (ga > g) {
          g = min(1.6, ga);
          cr = nr; cg = ng; cb = nb;
        }
      }
    } else if (kind == 2u) {
      // Traveling ring-wave crest
      let dx = px - cx;
      let dy = py - cy;
      let dist = sqrt(dx * dx + dy * dy);
      let bandW = f.p2.x;
      let outerR = radius + bandW;
      let innerR = max(0.0, radius - bandW);
      if (dist > innerR && dist < outerR && dist > 0.001) {
        let band = 1.0 - abs(dist - radius) / max(1.0, bandW);
        let b2 = band * band;
        let push = (strength * b2) / (dist + 35.0);
        vx += dx * push;
        vy += dy * push;
        vz += strength * 0.055 * b2;
        let glowAdd = b2 * 1.45;
        if (glowAdd > g * 0.25) {
          g = min(3.0, g + glowAdd * 0.8);
          let blend = min(1.0, b2 * 1.1);
          cr += (nr - cr) * blend;
          cg += (ng - cg) * blend;
          cb += (nb - cb) * blend;
        }
      }
    } else if (kind == 3u) {
      // Ship aerodynamic wake
      let dx = px - cx;
      let dy = py - cy;
      let d2 = dx * dx + dy * dy;
      if (d2 < radius * radius) {
        let fall = 1.0 - sqrt(d2) / radius;
        let f2 = fall * fall;
        vx += (dx * 0.16 - f.p2.x * 0.018) * f2;
        vy += (dy * 0.16 - f.p2.y * 0.018) * f2;
        vz -= 18.0 * f2;
        let ga = f2 * 0.65;
        if (ga > g) {
          g = ga;
          cr = 0.25; cg = 0.88; cb = 1.0;
        }
      }
    } else if (kind == 4u) {
      // Gate magnetic aura
      let dx = px - cx;
      let dy = py - cy;
      let d2 = dx * dx + dy * dy;
      if (d2 < radius * radius) {
        let fall = 1.0 - sqrt(d2) / radius;
        let f2 = fall * fall;
        vz += 110.0 * f2 * f.p2.z;
        let tg = f2 * 0.42;
        if (tg > g) {
          g += (tg - g) * min(1.0, f.p2.z * 8.0);
          cr += (1.0 - cr) * 0.25;
          cg += (0.55 - cg) * 0.25;
          cb += (0.14 - cb) * 0.25;
        }
      }
    }
  }

  // Coupled 3D spring accelerations
  let avgX = 0.25 * (left.pos.x + right.pos.x + up.pos.x + down.pos.x);
  let avgY = 0.25 * (left.pos.y + right.pos.y + up.pos.y + down.pos.y);
  let avgZ = 0.25 * (left.pos.z + right.pos.z + up.pos.z + down.pos.z);

  let ax = (node.restPos.x - px) * gp.anchorK + (avgX - px) * gp.neighborK;
  let ay = (node.restPos.y - py) * gp.anchorK + (avgY - py) * gp.neighborK;
  let az = -pz * gp.zAnchorK + (avgZ - pz) * gp.zNeighborK;

  vx = (vx + ax * gp.dt) * gp.damping;
  vy = (vy + ay * gp.dt) * gp.damping;
  vz = (vz + az * gp.dt) * gp.zDamping;

  // Color/glow wave propagation along 4 orthogonal neighbors
  var maxG = g;
  var bestR = cr;
  var bestG = cg;
  var bestB = cb;
  if (left.glowCol.w > maxG) { maxG = left.glowCol.w; bestR = left.glowCol.x; bestG = left.glowCol.y; bestB = left.glowCol.z; }
  if (right.glowCol.w > maxG) { maxG = right.glowCol.w; bestR = right.glowCol.x; bestG = right.glowCol.y; bestB = right.glowCol.z; }
  if (up.glowCol.w > maxG) { maxG = up.glowCol.w; bestR = up.glowCol.x; bestG = up.glowCol.y; bestB = up.glowCol.z; }
  if (down.glowCol.w > maxG) { maxG = down.glowCol.w; bestR = down.glowCol.x; bestG = down.glowCol.y; bestB = down.glowCol.z; }

  if (maxG > g + 0.08) {
    let rate = min(1.0, gp.dt * 8.5);
    g += (maxG * 0.94 - g) * rate;
    let cRate = rate * 0.85;
    cr += (bestR - cr) * cRate;
    cg += (bestG - cg) * cRate;
    cb += (bestB - cb) * cRate;
  }
  g *= gp.glowDecay;
  if (g < 0.004) { g = 0.0; }

  // Integrate & clamp safely
  var nx = px + vx * gp.dt;
  var ny = py + vy * gp.dt;
  var nz = pz + vz * gp.dt;

  let dxRest = nx - node.restPos.x;
  let dyRest = ny - node.restPos.y;
  let maxDisp = gp.spacing * 3.1;
  let d2Rest = dxRest * dxRest + dyRest * dyRest;
  if (d2Rest > maxDisp * maxDisp) {
    let s = maxDisp / sqrt(d2Rest);
    nx = node.restPos.x + dxRest * s;
    ny = node.restPos.y + dyRest * s;
    vx *= 0.55;
    vy *= 0.55;
  }
  let maxZ = 145.0;
  if (nz > maxZ) { nz = maxZ; vz *= 0.5; }
  else if (nz < -maxZ) { nz = -maxZ; vz *= 0.5; }

  node.pos = vec4f(nx, ny, nz, 0.0);
  node.vel = vec4f(vx, vy, vz, 0.0);
  node.glowCol = vec4f(cr, cg, cb, g);
  dst[idx] = node;
}
`;

// Fullscreen triangle VS (WebGPU UV: (0,0) top-left, (1,1) bottom-right)
const FULLSCREEN_VS_WGSL = /* wgsl */ `
struct FSOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}
@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> FSOut {
  let x = f32((vid << 1u) & 2u) * 2.0 - 1.0;
  let y = f32(vid & 2u) * 2.0 - 1.0;
  var out: FSOut;
  out.pos = vec4f(x, y, 0.0, 1.0);
  out.uv = vec2f(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}
`;

const BACKDROP_WGSL = FULLSCREEN_VS_WGSL + /* wgsl */ `
struct BackdropU {
  camOffset: vec2f,
  time: f32,
  intensity: f32,
}
@group(0) @binding(0) var<uniform> u: BackdropU;

@fragment
fn fsMain(in: FSOut) -> @location(0) vec4f {
  let p = (in.uv - vec2f(0.5)) * vec2f(1.75, 1.0) + u.camOffset * 0.12;
  let radial = exp(-dot(p, p) * 2.2);
  let voidCol = vec3f(0.0, 0.00025, 0.0011);
  let subtleCenter = vec3f(0.0006, 0.0016, 0.0058) * radial * (0.85 + u.intensity * 0.35);
  return vec4f(voidCol + subtleCenter, 1.0);
}
`;

// Zero-Copy Direct Grid Line Renderer with 48-Light Dynamic Grid Light-Field
const GRID_RENDER_WGSL = /* wgsl */ `
struct GridNode {
  restPos: vec4f,
  pos: vec4f,
  vel: vec4f,
  glowCol: vec4f,
}

struct GridLight {
  posRad: vec4f,    // xy = worldPos, z = invRadiusSq, w = unused
  colorInt: vec4f,  // rgb = HDR tint, w = intensity
}

struct SceneU {
  viewProj: mat4x4f,
  viewport: vec2f,
  dpr: f32,
  scalePx: f32,
  playerPos: vec2f,
  pad0: vec2f,
  cols: u32,
  rows: u32,
  horizCount: u32,
  lightCount: u32,
}

@group(0) @binding(0) var<uniform> su: SceneU;
@group(0) @binding(1) var<storage, read> nodes: array<GridNode>;
@group(0) @binding(2) var<storage, read> lights: array<GridLight>;

struct SegOut {
  @builtin(position) pos: vec4f,
  @location(0) local: vec2f,
  @location(1) color: vec4f,
  @location(2) sharp: f32,
}

fn nodeColor(n: GridNode) -> vec4f {
  let dx = abs(n.pos.x - n.restPos.x);
  let dy = abs(n.pos.y - n.restPos.y);
  let dz = abs(n.pos.z);
  let strain = min(2.8, (dx + dy + dz * 1.18) * 0.020);
  let energy = min(3.2, n.glowCol.w + strain * 0.76);

  // Accumulate tight, richly saturated dynamic colored light pools
  var dynLight = vec3f(0.0);
  var dynVis = 0.0;
  let lCount = min(su.lightCount, 48u);
  for (var li = 0u; li < lCount; li++) {
    let lt = lights[li];
    let ldx = n.pos.x - lt.posRad.x;
    let ldy = n.pos.y - lt.posRad.y;
    let d2 = ldx * ldx + ldy * ldy;
    let atten = exp(-d2 * lt.posRad.z);
    let contrib = atten * lt.colorInt.w;
    dynLight += lt.colorInt.rgb * contrib;
    dynVis += contrib;
  }

  // Luminance-preserving saturation compression keeps colored light pools vivid (never gray/white)
  let dynPeak = max(dynLight.r, max(dynLight.g, dynLight.b));
  let dynScale = select(0.0, (dynPeak / (1.0 + dynPeak * 0.55)) / dynPeak, dynPeak > 0.0001);
  let softDyn = dynLight * dynScale;

  // Deep royal cobalt resting grid that fades gracefully into pitch-black OLED space
  let baseVis = min(1.0, 0.06 + dynVis * 0.72);
  let whiteHot = select(0.0, min(1.45, (energy - 1.18) * 0.95), energy > 1.18);

  let rgb = vec3f(0.014, 0.11, 0.78) * baseVis
          + softDyn * 0.52
          + n.glowCol.rgb * (energy * 1.18)
          + vec3f(whiteHot);
  let alpha = min(0.98, 0.07 + baseVis * 0.52 + min(0.35, dynVis * 0.22) + energy * 0.45);
  return vec4f(rgb, alpha);
}

fn nodeEnergy(n: GridNode) -> f32 {
  let dx = abs(n.pos.x - n.restPos.x);
  let dy = abs(n.pos.y - n.restPos.y);
  let dz = abs(n.pos.z);
  return min(3.0, n.glowCol.w + min(2.6, (dx + dy + dz * 1.15) * 0.019) * 0.72);
}

@vertex
fn vsMain(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) iid: u32
) -> SegOut {
  var q: array<vec2f, 6> = array<vec2f, 6>(
    vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(-1.0, 1.0),
    vec2f( 1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0)
  );
  let aq = q[vid];

  var idxA: u32;
  var idxB: u32;
  if (iid < su.horizCount) {
    let segsPerRow = su.cols - 1u;
    let r = (iid / segsPerRow) + 1u;
    let c = iid % segsPerRow;
    idxA = r * su.cols + c;
    idxB = idxA + 1u;
  } else {
    let vi = iid - su.horizCount;
    let segsPerCol = su.rows - 1u;
    let c = (vi / segsPerCol) + 1u;
    let r = vi % segsPerCol;
    idxA = r * su.cols + c;
    idxB = idxA + su.cols;
  }

  let nA = nodes[idxA];
  let nB = nodes[idxB];
  let peakE = max(nodeEnergy(nA), nodeEnergy(nB));
  let widthPx = (1.25 + min(2.0, peakE * 0.90)) * su.dpr;
  let sharp = select(0.0, 0.95, peakE > 0.75);

  let clipA = su.viewProj * vec4f(nA.pos.xyz, 1.0);
  let clipB = su.viewProj * vec4f(nB.pos.xyz, 1.0);

  let scrA = (clipA.xy / clipA.w) * su.viewport * 0.5;
  let scrB = (clipB.xy / clipB.w) * su.viewport * 0.5;
  let diff = scrB - scrA;
  let segLen = length(diff);
  let dir = select(vec2f(1.0, 0.0), diff / segLen, segLen > 0.0001);
  let perp = vec2f(-dir.y, dir.x);

  let halfW = widthPx * 0.5 + 1.35;
  let along = aq.y;
  var baseClip = mix(clipA, clipB, along);
  let capExt = select(-1.0, 1.0, along > 0.5) * (halfW * 0.42);
  let offsetPx = perp * (aq.x * halfW) + dir * capExt;
  let ndcOff = (offsetPx / (su.viewport * 0.5)) * baseClip.w;
  baseClip.x += ndcOff.x;
  baseClip.y += ndcOff.y;

  var out: SegOut;
  out.pos = baseClip;
  out.local = vec2f(aq.x, along);
  out.color = mix(nodeColor(nA), nodeColor(nB), along);
  out.sharp = sharp;
  return out;
}

@fragment
fn fsMain(in: SegOut) -> @location(0) vec4f {
  let d = abs(in.local.x);
  let body = smoothstep(0.95, 0.18, d);
  let core = exp(-d * d * 28.0);
  let col = in.color.rgb * (body * 0.82) + vec3f(0.14) * core * min(in.color.rgb, vec3f(1.0)) * in.sharp;
  return vec4f(col * in.color.a, 1.0);
}
`;

// Instanced Anti-Aliased Neon Segment Shader (gates, coils, diamonds, geoms, ship, walls)
const SEGMENT_WGSL = /* wgsl */ `
struct SegInst {
  posA: vec4f,   // xyz = posA, w = widthPx
  posB: vec4f,   // xyz = posB, w = sharp
  colA: vec4f,
  colB: vec4f,
}

struct SceneU {
  viewProj: mat4x4f,
  viewport: vec2f,
  dpr: f32,
  scalePx: f32,
}

@group(0) @binding(0) var<uniform> su: SceneU;
@group(0) @binding(1) var<storage, read> segs: array<SegInst>;

struct SegOut {
  @builtin(position) pos: vec4f,
  @location(0) local: vec2f,
  @location(1) color: vec4f,
  @location(2) sharp: f32,
}

@vertex
fn vsMain(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) iid: u32
) -> SegOut {
  var q: array<vec2f, 6> = array<vec2f, 6>(
    vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(-1.0, 1.0),
    vec2f( 1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0)
  );
  let aq = q[vid];
  let s = segs[iid];

  let clipA = su.viewProj * vec4f(s.posA.xyz, 1.0);
  let clipB = su.viewProj * vec4f(s.posB.xyz, 1.0);
  let scrA = (clipA.xy / clipA.w) * su.viewport * 0.5;
  let scrB = (clipB.xy / clipB.w) * su.viewport * 0.5;
  let diff = scrB - scrA;
  let segLen = length(diff);
  let dir = select(vec2f(1.0, 0.0), diff / segLen, segLen > 0.0001);
  let perp = vec2f(-dir.y, dir.x);

  let halfW = s.posA.w * 0.5 + 1.35;
  let along = aq.y;
  var baseClip = mix(clipA, clipB, along);
  let capExt = select(-1.0, 1.0, along > 0.5) * (halfW * 0.42);
  let offsetPx = perp * (aq.x * halfW) + dir * capExt;
  let ndcOff = (offsetPx / (su.viewport * 0.5)) * baseClip.w;
  baseClip.x += ndcOff.x;
  baseClip.y += ndcOff.y;

  var out: SegOut;
  out.pos = baseClip;
  out.local = vec2f(aq.x, along);
  out.color = mix(s.colA, s.colB, along);
  out.sharp = s.posB.w;
  return out;
}

@fragment
fn fsMain(in: SegOut) -> @location(0) vec4f {
  let d = abs(in.local.x);
  let body = smoothstep(0.95, 0.18, d);
  let core = exp(-d * d * 28.0);
  let col = in.color.rgb * (body * 0.82) + vec3f(0.14) * core * min(in.color.rgb, vec3f(1.0)) * in.sharp;
  return vec4f(col * in.color.a, 1.0);
}
`;

// Unified Instanced 3D HDR Particle & Sprite Shader (used for BOTH GPU particles AND static sprites!)
const PARTICLE_RENDER_WGSL = /* wgsl */ `
struct Particle {
  posAge: vec4f,   // xyz = pos, w = age
  velLife: vec4f,  // xyz = vel, w = maxLife (<=0 means dead)
  color: vec4f,    // rgb = HDR color, a = drag (or 0 for static sprite)
  params: vec4f,   // x = size, y = streak, z = kind, w = swirl
}

struct SceneU {
  viewProj: mat4x4f,
  viewport: vec2f,
  dpr: f32,
  scalePx: f32,
}

@group(0) @binding(0) var<uniform> su: SceneU;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;

struct POut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
  @location(2) kind: f32,
}

@vertex
fn vsMain(
  @builtin(vertex_index) vid: u32,
  @builtin(instance_index) iid: u32
) -> POut {
  var q: array<vec2f, 6> = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f( 1.0, -1.0), vec2f(1.0,  1.0), vec2f(-1.0, 1.0)
  );
  let aq = q[vid];
  let p = particles[iid];

  var out: POut;
  let maxLife = p.velLife.w;
  if (maxLife <= 0.0 || p.posAge.w >= maxLife) {
    out.pos = vec4f(2.0, 2.0, 2.0, 1.0); // Cull dead particle cleanly
    out.uv = vec2f(0.0);
    out.color = vec4f(0.0);
    out.kind = 0.0;
    return out;
  }

  let life = clamp(1.0 - p.posAge.w / maxLife, 0.0, 1.0);
  let kind = p.params.z;
  let isStatic = p.color.a < 0.0;
  let alpha = select(life * life, -p.color.a, isStatic);

  var baseSize = p.params.x;
  if (!isStatic) {
    if (kind > 2.5 && kind < 3.5) {
      baseSize *= 0.45 + 0.95 * sin(life * 3.14159265);
    } else if (kind > 4.5) {
      // Rigid wireframe line segments retain full crisp length as they tumble & fade
      baseSize *= 1.0;
    } else {
      baseSize *= 0.45 + 0.55 * life;
    }
  }
  let sizePx = baseSize * su.scalePx;
  let pScale = select(select(0.72, 0.95, kind > 4.5), 0.35, kind > 2.5 && kind < 3.5);
  let colRGB = select(p.color.rgb * pScale, p.color.rgb, isStatic);

  let clipHead = su.viewProj * vec4f(p.posAge.xyz, 1.0);
  out.color = vec4f(colRGB, alpha);
  out.kind = kind;

  if (kind < 0.5) {
    // PK_SPARK (0): Crisp velocity-stretched neon needle dash
    let tailWorld = p.posAge.xyz - p.velLife.xyz * p.params.y;
    let clipTail = su.viewProj * vec4f(tailWorld, 1.0);

    let scrHead = (clipHead.xy / clipHead.w) * su.viewport * 0.5;
    let scrTail = (clipTail.xy / clipTail.w) * su.viewport * 0.5;
    let diff = scrHead - scrTail;
    let len = length(diff);
    let dir = select(vec2f(1.0, 0.0), diff / len, len > 0.01);
    let perp = vec2f(-dir.y, dir.x);

    let clampedLen = max(sizePx * 2.8, min(len * 1.1, sizePx * 10.0));
    let halfW = max(1.15, sizePx * 0.92);
    let t = aq.y * 0.5 + 0.5;

    let scrPos = scrHead - dir * ((1.0 - t) * clampedLen) + perp * (aq.x * halfW);
    var outClip = mix(clipTail, clipHead, t);
    let newXY = (scrPos / (su.viewport * 0.5)) * outClip.w;
    outClip.x = newXY.x;
    outClip.y = newXY.y;
    out.pos = outClip;
    out.uv = vec2f(aq.x, t);
  } else if (kind > 4.5) {
    // PK_STICK (5): Tumbling broken vector line-stick
    let ang = p.params.y + p.posAge.w * p.params.w;
    let dir = vec2f(cos(ang), sin(ang));
    let perp = vec2f(-dir.y, dir.x);
    let halfLen = max(3.5, sizePx * 0.52);
    let halfW = max(1.65, 1.75 * su.scalePx);
    let offsetPx = dir * (aq.y * halfLen) + perp * (aq.x * halfW);
    var outClip = clipHead;
    let ndcOff = (offsetPx / (su.viewport * 0.5)) * outClip.w;
    outClip.x += ndcOff.x;
    outClip.y += ndcOff.y;
    out.pos = outClip;
    out.uv = aq;
  } else {
    // Billboards: PK_EMBER (1), PK_SHARD (2), PK_FLARE (3)
    let mult = select(select(1.55, 1.8, kind > 1.5), 1.55, kind > 2.5);
    let radPx = max(2.8, sizePx * mult);
    var qa = aq;
    if (kind > 1.5 && kind < 2.5) {
      let ang = p.posAge.w * p.params.w;
      let ca = cos(ang);
      let sa = sin(ang);
      qa = vec2f(aq.x * ca - aq.y * sa, aq.x * sa + aq.y * ca);
    }
    var outClip = clipHead;
    let ndcOff = (qa * radPx / (su.viewport * 0.5)) * outClip.w;
    outClip.x += ndcOff.x;
    outClip.y += ndcOff.y;
    out.pos = outClip;
    out.uv = aq;
  }
  return out;
}

@fragment
fn fsMain(in: POut) -> @location(0) vec4f {
  var col = vec3f(0.0);
  if (in.kind < 0.5) {
    let x = abs(in.uv.x);
    let t = in.uv.y;
    let taper = mix(0.45, 1.0, smoothstep(0.0, 0.65, t));
    let tip = 1.0 - smoothstep(0.86, 1.0, t);
    let nx = x / max(0.2, taper);
    let body = smoothstep(0.95, 0.2, nx) * smoothstep(0.0, 0.2, t) * (0.5 + 0.5 * tip);
    let core = exp(-nx * nx * 16.0) * smoothstep(0.3, 0.92, t);
    col = in.color.rgb * (body * 0.95) + vec3f(0.28) * core * min(in.color.rgb, vec3f(1.2));
  } else if (in.kind < 1.5) {
    let r2 = dot(in.uv, in.uv);
    if (r2 > 1.0) { discard; }
    let dotCore = smoothstep(0.32, 0.04, r2);
    let halo = exp(-r2 * 9.0) * (1.0 - r2);
    col = in.color.rgb * (halo * 0.45 + dotCore * 0.85);
  } else if (in.kind < 2.5) {
    let md = abs(in.uv.x) + abs(in.uv.y);
    if (md > 1.0) { discard; }
    let rim = exp(-pow((md - 0.74) * 12.0, 2.0));
    col = in.color.rgb * (rim * 1.25);
  } else if (in.kind < 3.5) {
    let r = length(in.uv);
    if (r > 1.0) { discard; }
    let core = exp(-r * r * 42.0);
    let rays = exp(-abs(in.uv.x) * 32.0) * exp(-abs(in.uv.y) * 5.0) +
               exp(-abs(in.uv.y) * 32.0) * exp(-abs(in.uv.x) * 5.0);
    col = in.color.rgb * (rays * 0.55) + vec3f(0.45) * core;
  } else {
    let d = abs(in.uv.x);
    let endFade = 1.0 - smoothstep(0.88, 1.0, abs(in.uv.y));
    let body = smoothstep(0.95, 0.18, d) * endFade;
    let core = exp(-d * d * 24.0) * endFade;
    col = in.color.rgb * (body * 0.95) + vec3f(0.35) * core;
  }
  return vec4f(col * in.color.a, 1.0);
}
`;

// Bloom Prefilter (soft HDR shoulder preserves jewel saturation during mega-blasts)
const BLOOM_PREFILTER_WGSL = FULLSCREEN_VS_WGSL + /* wgsl */ `
struct PrefU { threshold: f32, knee: f32, p0: f32, p1: f32 }
@group(0) @binding(0) var uSampler: sampler;
@group(0) @binding(1) var uTex: texture_2d<f32>;
@group(0) @binding(2) var<uniform> u: PrefU;

@fragment
fn fsMain(in: FSOut) -> @location(0) vec4f {
  var c = textureSampleLevel(uTex, uSampler, in.uv, 0.0).rgb;
  let br = max(c.r, max(c.g, c.b));
  var rq = clamp(br - u.threshold + u.knee, 0.0, 2.0 * u.knee);
  rq = (rq * rq) / (4.0 * u.knee + 0.0001);
  let weight = max(rq, br - u.threshold) / max(br, 0.0001);
  var outCol = c * weight;
  // Soft highlight ceiling after thresholding: entities glow lushly, mega-blasts stay vividly colored
  let peak = max(outCol.r, max(outCol.g, outCol.b));
  let comp = peak / (1.0 + peak * 0.34);
  outCol *= select(0.0, comp / peak, peak > 0.0001);
  return vec4f(outCol, 1.0);
}
`;

// 13-Tap Downsample
const BLOOM_DOWN_WGSL = FULLSCREEN_VS_WGSL + /* wgsl */ `
struct BloomU { texel: vec2f, radius: f32, pad: f32 }
@group(0) @binding(0) var uSampler: sampler;
@group(0) @binding(1) var uTex: texture_2d<f32>;
@group(0) @binding(2) var<uniform> u: BloomU;

@fragment
fn fsMain(in: FSOut) -> @location(0) vec4f {
  let t = u.texel;
  let uv = in.uv;
  let a = textureSampleLevel(uTex, uSampler, uv + vec2f(-2.0,  2.0) * t, 0.0).rgb;
  let b = textureSampleLevel(uTex, uSampler, uv + vec2f( 0.0,  2.0) * t, 0.0).rgb;
  let c = textureSampleLevel(uTex, uSampler, uv + vec2f( 2.0,  2.0) * t, 0.0).rgb;
  let d = textureSampleLevel(uTex, uSampler, uv + vec2f(-2.0,  0.0) * t, 0.0).rgb;
  let e = textureSampleLevel(uTex, uSampler, uv, 0.0).rgb;
  let f = textureSampleLevel(uTex, uSampler, uv + vec2f( 2.0,  0.0) * t, 0.0).rgb;
  let g = textureSampleLevel(uTex, uSampler, uv + vec2f(-2.0, -2.0) * t, 0.0).rgb;
  let h = textureSampleLevel(uTex, uSampler, uv + vec2f( 0.0, -2.0) * t, 0.0).rgb;
  let i = textureSampleLevel(uTex, uSampler, uv + vec2f( 2.0, -2.0) * t, 0.0).rgb;
  let j = textureSampleLevel(uTex, uSampler, uv + vec2f(-1.0,  1.0) * t, 0.0).rgb;
  let k = textureSampleLevel(uTex, uSampler, uv + vec2f( 1.0,  1.0) * t, 0.0).rgb;
  let l = textureSampleLevel(uTex, uSampler, uv + vec2f(-1.0, -1.0) * t, 0.0).rgb;
  let m = textureSampleLevel(uTex, uSampler, uv + vec2f( 1.0, -1.0) * t, 0.0).rgb;

  var col = e * 0.125;
  col += (a + c + g + i) * 0.03125;
  col += (b + d + f + h) * 0.0625;
  col += (j + k + l + m) * 0.125;
  return vec4f(col, 1.0);
}
`;

// 9-Tap Additive Tent Upsample
const BLOOM_UP_WGSL = FULLSCREEN_VS_WGSL + /* wgsl */ `
struct BloomU { texel: vec2f, radius: f32, pad: f32 }
@group(0) @binding(0) var uSampler: sampler;
@group(0) @binding(1) var uTex: texture_2d<f32>;
@group(0) @binding(2) var<uniform> u: BloomU;

@fragment
fn fsMain(in: FSOut) -> @location(0) vec4f {
  let t = u.texel * u.radius;
  let uv = in.uv;
  var col = textureSampleLevel(uTex, uSampler, uv + vec2f(-t.x,  t.y), 0.0).rgb * 1.0;
  col += textureSampleLevel(uTex, uSampler, uv + vec2f( 0.0,  t.y), 0.0).rgb * 2.0;
  col += textureSampleLevel(uTex, uSampler, uv + vec2f( t.x,  t.y), 0.0).rgb * 1.0;
  col += textureSampleLevel(uTex, uSampler, uv + vec2f(-t.x,  0.0), 0.0).rgb * 2.0;
  col += textureSampleLevel(uTex, uSampler, uv, 0.0).rgb * 4.0;
  col += textureSampleLevel(uTex, uSampler, uv + vec2f( t.x,  0.0), 0.0).rgb * 2.0;
  col += textureSampleLevel(uTex, uSampler, uv + vec2f(-t.x, -t.y), 0.0).rgb * 1.0;
  col += textureSampleLevel(uTex, uSampler, uv + vec2f( 0.0, -t.y), 0.0).rgb * 2.0;
  col += textureSampleLevel(uTex, uSampler, uv + vec2f( t.x, -t.y), 0.0).rgb * 1.0;
  return vec4f(col * (0.72 / 16.0), 1.0);
}
`;

// Final Composite: Lensing + Chromatic Aberration + 6-Level Bloom + Anamorphic Glint + ACES
const COMPOSITE_WGSL = FULLSCREEN_VS_WGSL + /* wgsl */ `
struct CompU {
  aspect: f32,
  time: f32,
  bloomStrength: f32,
  chromaStrength: f32,
  flash: vec4f,
  shockCount: u32,
  pad0: u32,
  pad1: u32,
  pad2: u32,
  shocks: array<vec4f, 8>,
}
@group(0) @binding(0) var uSampler: sampler;
@group(0) @binding(1) var uScene: texture_2d<f32>;
@group(0) @binding(2) var uBloom: texture_2d<f32>;
@group(0) @binding(3) var<uniform> u: CompU;

fn acesToneMap(x: vec3f) -> vec3f {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}

@fragment
fn fsMain(in: FSOut) -> @location(0) vec4f {
  let uv = in.uv;
  var disp = vec2f(0.0);
  var shockChroma = 0.0;

  for (var i = 0u; i < 8u; i++) {
    if (i >= u.shockCount) { break; }
    let sh = u.shocks[i];
    let diff = uv - sh.xy;
    let diffAspect = vec2f(diff.x * u.aspect, diff.y);
    let dist = length(diffAspect);
    let delta = dist - sh.z;
    let band = exp(-(delta * delta) / 0.0016);
    if (dist > 0.0005 && band > 0.001) {
      let dir = diffAspect / dist;
      let push = -delta * band * sh.w * 0.34;
      disp += vec2f(dir.x / u.aspect, dir.y) * push;
      shockChroma += band * sh.w;
    }
  }

  let warpedUv = clamp(uv + disp, vec2f(0.001), vec2f(0.999));
  let fromCenter = warpedUv - vec2f(0.5);
  let chroma = u.chromaStrength * 0.0036 + shockChroma * 0.0072;
  let cOff = fromCenter * chroma + disp * 0.42;

  let sceneCol = vec3f(
    textureSampleLevel(uScene, uSampler, clamp(warpedUv + cOff, vec2f(0.001), vec2f(0.999)), 0.0).r,
    textureSampleLevel(uScene, uSampler, warpedUv, 0.0).g,
    textureSampleLevel(uScene, uSampler, clamp(warpedUv - cOff, vec2f(0.001), vec2f(0.999)), 0.0).b
  );

  let bloomCol = vec3f(
    textureSampleLevel(uBloom, uSampler, clamp(warpedUv + cOff * 0.65, vec2f(0.001), vec2f(0.999)), 0.0).r,
    textureSampleLevel(uBloom, uSampler, warpedUv, 0.0).g,
    textureSampleLevel(uBloom, uSampler, clamp(warpedUv - cOff * 0.65, vec2f(0.001), vec2f(0.999)), 0.0).b
  );

  var hdr = sceneCol + bloomCol * u.bloomStrength;
  hdr += u.flash.rgb * u.flash.a * 0.80;

  let vig = 1.0 - dot(fromCenter, fromCenter) * 0.36;
  hdr *= clamp(vig, 0.58, 1.0);

  var mapped = acesToneMap(hdr * 0.98);
  let luma = dot(mapped, vec3f(0.2126, 0.7152, 0.0722));
  mapped = mix(vec3f(luma), mapped, 1.22);
  mapped = pow(max(mapped, vec3f(0.0)), vec3f(1.0 / 2.2));

  let dither = (fract(sin(dot(in.pos.xy + fract(u.time) * 37.0, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  return vec4f(clamp(mapped + dither, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;

// ---------------- WEBGPU RENDERER CLASS ----------------

export class WebGPUHDRRenderer {
  static async create(canvas, overlayCanvas, arenaW, arenaH) {
    if (!navigator.gpu) {
      throw new Error('WebGPU API not available in this browser');
    }
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      throw new Error('No WebGPU adapter found');
    }
    const hasTimestamps = adapter.features.has('timestamp-query');
    const device = await adapter.requestDevice({
      requiredFeatures: hasTimestamps ? ['timestamp-query'] : [],
    });

    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('WebGPU canvas context unavailable');

    const renderer = new WebGPUHDRRenderer(canvas, overlayCanvas, arenaW, arenaH, adapter, device, ctx, hasTimestamps);
    renderer.initPipelines();
    renderer.initBuffers();
    renderer.resize();
    return renderer;
  }

  constructor(canvas, overlayCanvas, arenaW, arenaH, adapter, device, context, hasTimestamps) {
    this.isWebGPU = true;
    this.handlesParticles = true;
    this.handlesGrid = true;
    this.useHDR = true;
    this.hasTimestamps = hasTimestamps;

    this.canvas = canvas;
    this.overlayCanvas = overlayCanvas;
    this.octx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    this.arenaW = arenaW;
    this.arenaH = arenaH;

    this.adapter = adapter;
    this.device = device;
    this.context = context;
    this.canvasFormat = navigator.gpu.getPreferredCanvasFormat();
    this.hdrFormat = 'rgba16float';

    this.dpr = 1;
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.pixelW = 1;
    this.pixelH = 1;
    this.scalePx = 1;

    // Camera dynamics
    this.camX = 0;
    this.camY = 0;
    this.camZoomImpulse = 0;
    this.shakeMag = 0;
    this.chromaImpulse = 0;
    this.flashAlpha = 0;
    this.flashRGB = [1.0, 0.78, 0.35];

    this.matProj = new Float32Array(16);
    this.matView = new Float32Array(16);
    this.viewProj = new Float32Array(16);
    this.invViewProj = new Float32Array(16);

    // Pre-allocated staging arrays
    this._projOut = { u: 0, v: 0, sx: 0, sy: 0 };
    this._shipWorldX = new Float32Array(10);
    this._shipWorldY = new Float32Array(10);
    this.overlayHasContent = false;

    // 48-light GPU grid light-field + zero-GC 6x4 spatial cluster buckets
    this.gridLightData = new Float32Array(MAX_GRID_LIGHTS * GRID_LIGHT_FLOATS);
    this._bSumX = new Float32Array(24);
    this._bSumY = new Float32Array(24);
    this._bCount = new Uint16Array(24);

    this.segData = new Float32Array(MAX_SEGMENTS * SEG_FLOATS);
    this.segCount = 0;
    this.lastSegCount = 0;

    this.staticSpriteData = new Float32Array(MAX_STATIC_SPRITES * SPRITE_FLOATS);
    this.staticSpriteCount = 0;
    this.lastSpriteCount = 0;

    this.gpuParticleCount = MAX_PARTICLES;
    this.particleCursor = 0;
    this.spawnChunkData = new Float32Array(8192 * SPRITE_FLOATS);
    this.lastGpuFrameMs = 0;
    this._tsPending = false;
    this.lastError = '';
    this.errorCount = 0;

    device.addEventListener('uncapturederror', (ev) => {
      const msg = ev?.error?.message || String(ev?.error || ev);
      this.errorCount++;
      if (!this.lastError) this.lastError = msg;
      // If timestamp-query causes a validation error on this driver, disable it automatically
      if (/timestamp/i.test(msg)) {
        this.hasTimestamps = false;
        this._tsPending = false;
      }
      console.error('[WebGPU uncapturederror]', msg);
    });

    // 3-Layer Jewel-Toned 3D Starfield (380 crisp cosmic micro-stars)
    const starPalettes = [
      [0.42, 0.82, 1.25], // Ice cyan
      [0.32, 0.52, 1.32], // Deep sapphire
      [0.98, 0.96, 1.08], // Pure diamond white
      [1.18, 0.88, 0.48], // Pale champagne gold
      [1.08, 0.42, 1.12], // Nebula orchid-magenta
    ];
    this.stars = [];
    for (let i = 0; i < 380; i++) {
      const layer = i % 3; // 0 = near, 1 = mid, 2 = deep
      const pal = starPalettes[(i * 7 + (Math.random() * 5 | 0)) % starPalettes.length];
      const depthZ = layer === 0 ? (-70 - Math.random() * 140)
                   : layer === 1 ? (-210 - Math.random() * 180)
                   : (-390 - Math.random() * 200);
      const sz = layer === 0 ? (1.2 + Math.random() * 1.45)
               : layer === 1 ? (0.95 + Math.random() * 1.15)
               : (0.75 + Math.random() * 0.85);
      this.stars.push({
        x: (Math.random() - 0.5) * arenaW * 2.25 + arenaW * 0.5,
        y: (Math.random() - 0.5) * arenaH * 2.25 + arenaH * 0.5,
        z: depthZ,
        size: sz,
        r: pal[0],
        g: pal[1],
        b: pal[2],
        alpha: layer === 0 ? 0.56 : layer === 1 ? 0.42 : 0.30,
        phase: Math.random() * Math.PI * 2,
        speed: 1.4 + Math.random() * 2.4,
      });
    }

    // Grid GPU state
    this.gridCols = 0;
    this.gridRows = 0;
    this.gridHorizCount = 0;
    this.gridVertCount = 0;
    this.gridParity = 0;
    this.gridBufs = null;
    this.gridComputeBGs = null;
    this.gridRenderBGs = null;
    this.gridForceStaging = new Float32Array(MAX_GRID_FORCES * FORCE_FLOATS);

    // Uniform staging arrays
    this.backdropUData = new Float32Array(4);
    this.sceneUData = new Float32Array(28); // mat4(16) + viewport(2)+dpr+scale(2) + player(2)+pad(2) + cols+rows+horiz+pad(4)
    this.sceneUInt = new Uint32Array(this.sceneUData.buffer);
    this.entityUData = new Float32Array(20);
    this.compUData = new Float32Array(4 + 4 + 4 + 8 * 4); // 44 floats
    this.compUInt = new Uint32Array(this.compUData.buffer);
    this.particleSimUData = new Float32Array(4);
    this.particleSimUInt = new Uint32Array(this.particleSimUData.buffer);
    this.gridParamsData = new Float32Array(12);
    this.gridParamsInt = new Uint32Array(this.gridParamsData.buffer);

    this.sceneTex = null;
    this.sceneView = null;
    this.bloomMips = [];
    this.bloomDownBGs = [];
    this.bloomUpBGs = [];
    this.compBG = null;
  }

  initPipelines() {
    const dev = this.device;

    this.linearSampler = dev.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    // Compute pipelines
    this.partComputePipeline = dev.createComputePipeline({
      layout: 'auto',
      compute: {
        module: dev.createShaderModule({ code: PARTICLE_COMPUTE_WGSL }),
        entryPoint: 'main',
      },
    });

    this.gridComputePipeline = dev.createComputePipeline({
      layout: 'auto',
      compute: {
        module: dev.createShaderModule({ code: GRID_COMPUTE_WGSL }),
        entryPoint: 'main',
      },
    });

    const addBlend = {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    };

    // Backdrop
    this.backdropPipeline = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: BACKDROP_WGSL }), entryPoint: 'vsMain' },
      fragment: {
        module: dev.createShaderModule({ code: BACKDROP_WGSL }),
        entryPoint: 'fsMain',
        targets: [{ format: this.hdrFormat }],
      },
      primitive: { topology: 'triangle-list' },
    });

    // Zero-copy GPU grid segments
    this.gridRenderPipeline = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: GRID_RENDER_WGSL }), entryPoint: 'vsMain' },
      fragment: {
        module: dev.createShaderModule({ code: GRID_RENDER_WGSL }),
        entryPoint: 'fsMain',
        targets: [{ format: this.hdrFormat, blend: addBlend }],
      },
      primitive: { topology: 'triangle-list' },
    });

    // Entity segments
    this.segPipeline = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: SEGMENT_WGSL }), entryPoint: 'vsMain' },
      fragment: {
        module: dev.createShaderModule({ code: SEGMENT_WGSL }),
        entryPoint: 'fsMain',
        targets: [{ format: this.hdrFormat, blend: addBlend }],
      },
      primitive: { topology: 'triangle-list' },
    });

    // Unified particles & sprites
    this.partRenderPipeline = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: PARTICLE_RENDER_WGSL }), entryPoint: 'vsMain' },
      fragment: {
        module: dev.createShaderModule({ code: PARTICLE_RENDER_WGSL }),
        entryPoint: 'fsMain',
        targets: [{ format: this.hdrFormat, blend: addBlend }],
      },
      primitive: { topology: 'triangle-list' },
    });

    // Bloom prefilter / down / up
    this.prefilterPipeline = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: BLOOM_PREFILTER_WGSL }), entryPoint: 'vsMain' },
      fragment: {
        module: dev.createShaderModule({ code: BLOOM_PREFILTER_WGSL }),
        entryPoint: 'fsMain',
        targets: [{ format: this.hdrFormat }],
      },
      primitive: { topology: 'triangle-list' },
    });

    this.bloomDownPipeline = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: BLOOM_DOWN_WGSL }), entryPoint: 'vsMain' },
      fragment: {
        module: dev.createShaderModule({ code: BLOOM_DOWN_WGSL }),
        entryPoint: 'fsMain',
        targets: [{ format: this.hdrFormat }],
      },
      primitive: { topology: 'triangle-list' },
    });

    this.bloomUpPipeline = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: BLOOM_UP_WGSL }), entryPoint: 'vsMain' },
      fragment: {
        module: dev.createShaderModule({ code: BLOOM_UP_WGSL }),
        entryPoint: 'fsMain',
        targets: [{ format: this.hdrFormat, blend: addBlend }],
      },
      primitive: { topology: 'triangle-list' },
    });

    // Final composite
    this.compPipeline = dev.createRenderPipeline({
      layout: 'auto',
      vertex: { module: dev.createShaderModule({ code: COMPOSITE_WGSL }), entryPoint: 'vsMain' },
      fragment: {
        module: dev.createShaderModule({ code: COMPOSITE_WGSL }),
        entryPoint: 'fsMain',
        targets: [{ format: this.canvasFormat }],
      },
      primitive: { topology: 'triangle-list' },
    });
  }

  initBuffers() {
    const dev = this.device;

    // Uniform buffers
    this.backdropUBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sceneUBuf = dev.createBuffer({ size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.entityUBuf = dev.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.partSimUBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.gridParamsUBuf = dev.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.prefilterUBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(this.prefilterUBuf, 0, new Float32Array([0.26, 0.32, 0, 0]));
    this.compUBuf = dev.createBuffer({ size: 44 * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

    // 48-light GPU dynamic grid light-field buffer
    this.gridLightBuf = dev.createBuffer({
      size: MAX_GRID_LIGHTS * GRID_LIGHT_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    // GPU Particle storage buffer (28,000 * 64 bytes = 1.79 MB)
    this.gpuParticleBuf = dev.createBuffer({
      size: MAX_PARTICLES * SPRITE_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    // Static/non-physics sprite buffer
    this.staticSpriteBuf = dev.createBuffer({
      size: MAX_STATIC_SPRITES * SPRITE_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    // Dynamic entity segments buffer
    this.segBuf = dev.createBuffer({
      size: MAX_SEGMENTS * SEG_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    // Grid force queue buffer
    this.gridForceBuf = dev.createBuffer({
      size: MAX_GRID_FORCES * FORCE_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    // Bind groups that don't depend on resize/grid size
    this.backdropBG = dev.createBindGroup({
      layout: this.backdropPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.backdropUBuf } }],
    });

    this.partComputeBG = dev.createBindGroup({
      layout: this.partComputePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.gpuParticleBuf } },
        { binding: 1, resource: { buffer: this.partSimUBuf } },
      ],
    });

    this.gpuPartRenderBG = dev.createBindGroup({
      layout: this.partRenderPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.entityUBuf } },
        { binding: 1, resource: { buffer: this.gpuParticleBuf } },
      ],
    });

    this.staticSpriteRenderBG = dev.createBindGroup({
      layout: this.partRenderPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.entityUBuf } },
        { binding: 1, resource: { buffer: this.staticSpriteBuf } },
      ],
    });

    this.segBG = dev.createBindGroup({
      layout: this.segPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.entityUBuf } },
        { binding: 1, resource: { buffer: this.segBuf } },
      ],
    });

    // Optional GPU Timestamp Query pool (measures exact hardware GPU frame time!)
    if (this.hasTimestamps) {
      // Only check timestamp feature cleanly; write begin/end on computePass vs composite or guard safely
      this.tsQuerySet = dev.createQuerySet({ type: 'timestamp', count: 2 });
      this.tsResolveBuf = dev.createBuffer({
        size: 16,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      });
      this.tsReadBuf = dev.createBuffer({
        size: 16,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
    }
  }

  ensureGridBuffers(grid) {
    if (this.gridBufs && this.gridCols === grid.cols && this.gridRows === grid.rows) {
      return;
    }
    if (this.gridBufs) {
      this.gridBufs[0].destroy();
      this.gridBufs[1].destroy();
    }
    this.gridCols = grid.cols;
    this.gridRows = grid.rows;
    this.gridHorizCount = (grid.rows - 2) * (grid.cols - 1);
    this.gridVertCount = (grid.cols - 2) * (grid.rows - 1);
    this.gridParity = 0;

    const dev = this.device;
    const byteSize = grid.count * 16 * 4; // 4 x vec4f = 64 bytes/node
    this.gridBufs = [
      dev.createBuffer({ size: byteSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
      dev.createBuffer({ size: byteSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
    ];

    this.gridComputeBGs = [
      dev.createBindGroup({
        layout: this.gridComputePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.gridBufs[0] } },
          { binding: 1, resource: { buffer: this.gridBufs[1] } },
          { binding: 2, resource: { buffer: this.gridForceBuf } },
          { binding: 3, resource: { buffer: this.gridParamsUBuf } },
        ],
      }),
      dev.createBindGroup({
        layout: this.gridComputePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.gridBufs[1] } },
          { binding: 1, resource: { buffer: this.gridBufs[0] } },
          { binding: 2, resource: { buffer: this.gridForceBuf } },
          { binding: 3, resource: { buffer: this.gridParamsUBuf } },
        ],
      }),
    ];

    this.gridRenderBGs = [
      dev.createBindGroup({
        layout: this.gridRenderPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.sceneUBuf } },
          { binding: 1, resource: { buffer: this.gridBufs[0] } },
          { binding: 2, resource: { buffer: this.gridLightBuf } },
        ],
      }),
      dev.createBindGroup({
        layout: this.gridRenderPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.sceneUBuf } },
          { binding: 1, resource: { buffer: this.gridBufs[1] } },
          { binding: 2, resource: { buffer: this.gridLightBuf } },
        ],
      }),
    ];

    this.uploadGridSnapshot(grid);
  }

  uploadGridSnapshot(grid) {
    if (!this.gridBufs) return;
    const cols = grid.cols;
    const rows = grid.rows;
    const init = new Float32Array(grid.count * 16);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const o = i * 16;
        const px = c * grid.cellW;
        const py = r * grid.cellH;
        const pinned = (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) ? 1 : 0;
        init[o] = px;
        init[o + 1] = py;
        init[o + 2] = pinned;
        init[o + 4] = px;
        init[o + 5] = py;
        init[o + 12] = 0.25;
        init[o + 13] = 0.65;
        init[o + 14] = 1.0;
      }
    }
    this.device.queue.writeBuffer(this.gridBufs[0], 0, init);
    this.device.queue.writeBuffer(this.gridBufs[1], 0, init);
  }

  resetParticles() {
    if (!this.gpuParticleBuf) return;
    // Zero 10.24 MB directly on the GPU command stream (instant, zero JS heap allocation!)
    const enc = this.device.createCommandEncoder();
    enc.clearBuffer(this.gpuParticleBuf);
    this.device.queue.submit([enc.finish()]);
    this.particleCursor = 0;
  }

  destroyRenderTargets() {
    if (this.sceneTex) {
      this.sceneTex.destroy();
      this.sceneTex = null;
      this.sceneView = null;
    }
    for (let i = 0; i < this.bloomMips.length; i++) {
      this.bloomMips[i].tex.destroy();
      this.bloomMips[i].downUBuf?.destroy();
      this.bloomMips[i].upUBuf?.destroy();
    }
    this.bloomMips.length = 0;
    this.bloomDownBGs.length = 0;
    this.bloomUpBGs.length = 0;
    this.compBG = null;
  }

  resize() {
    const dev = this.device;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = Math.max(1, Math.round(this.canvas.clientWidth || window.innerWidth));
    this.viewH = Math.max(1, Math.round(this.canvas.clientHeight || window.innerHeight));

    this.pixelW = Math.max(1, Math.floor(this.viewW * this.dpr));
    this.pixelH = Math.max(1, Math.floor(this.viewH * this.dpr));

    this.canvas.width = this.pixelW;
    this.canvas.height = this.pixelH;
    if (this.overlayCanvas) {
      this.overlayCanvas.width = this.pixelW;
      this.overlayCanvas.height = this.pixelH;
    }

    this.scalePx = Math.min(this.pixelW / this.arenaW, this.pixelH / this.arenaH);

    this.context.configure({
      device: dev,
      format: this.canvasFormat,
      alphaMode: 'opaque',
    });

    this.destroyRenderTargets();

    this.sceneTex = dev.createTexture({
      size: [this.pixelW, this.pixelH],
      format: this.hdrFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.sceneView = this.sceneTex.createView();

    let mw = Math.max(2, this.pixelW >> 1);
    let mh = Math.max(2, this.pixelH >> 1);

    // 6-level velvety atmospheric bloom mip-chain (1/2 -> 1/64)
    for (let lvl = 0; lvl < BLOOM_LEVELS; lvl++) {
      const tex = dev.createTexture({
        size: [mw, mh],
        format: this.hdrFormat,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      const downUBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      const upUBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.bloomMips.push({ tex, view: tex.createView(), width: mw, height: mh, downUBuf, upUBuf });
      mw = Math.max(2, mw >> 1);
      mh = Math.max(2, mh >> 1);
    }

    // Prefilter reads sceneView -> bloomMips[0]
    this.prefilterBG = dev.createBindGroup({
      layout: this.prefilterPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.linearSampler },
        { binding: 1, resource: this.sceneView },
        { binding: 2, resource: { buffer: this.prefilterUBuf } },
      ],
    });

    // Downsample bind groups for mip 1..5: mip i reads mip i-1
    for (let i = 1; i < this.bloomMips.length; i++) {
      const src = this.bloomMips[i - 1];
      const dst = this.bloomMips[i];
      dev.queue.writeBuffer(dst.downUBuf, 0, new Float32Array([1 / src.width, 1 / src.height, 1.0, 0]));
      this.bloomDownBGs[i] = dev.createBindGroup({
        layout: this.bloomDownPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: this.linearSampler },
          { binding: 1, resource: src.view },
          { binding: 2, resource: { buffer: dst.downUBuf } },
        ],
      });
    }

    // Upsample bind groups: mip i-1 additively blends mip i with lush 1.25 tent filter radius
    for (let i = this.bloomMips.length - 1; i >= 1; i--) {
      const src = this.bloomMips[i];
      const dst = this.bloomMips[i - 1];
      dev.queue.writeBuffer(dst.upUBuf, 0, new Float32Array([1 / src.width, 1 / src.height, 1.25, 0]));
      this.bloomUpBGs[i] = dev.createBindGroup({
        layout: this.bloomUpPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: this.linearSampler },
          { binding: 1, resource: src.view },
          { binding: 2, resource: { buffer: dst.upUBuf } },
        ],
      });
    }

    this.compBG = dev.createBindGroup({
      layout: this.compPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.linearSampler },
        { binding: 1, resource: this.sceneView },
        { binding: 2, resource: this.bloomMips[0].view },
        { binding: 3, resource: { buffer: this.compUBuf } },
      ],
    });

    this.updateCameraMatrices(0, 0);
  }

  addShake(amount) {
    this.shakeMag = Math.min(34, Math.max(this.shakeMag, amount));
    this.chromaImpulse = Math.min(2.2, Math.max(this.chromaImpulse, amount * 0.065));
    this.camZoomImpulse = Math.min(48, Math.max(this.camZoomImpulse, amount * 1.45));
  }

  addFlash(alpha, rgbStr = '255, 195, 100') {
    this.flashAlpha = Math.min(0.65, Math.max(this.flashAlpha, alpha));
    const parts = rgbStr.split(',').map((n) => parseFloat(n.trim()) / 255);
    if (parts.length === 3) this.flashRGB = parts;
  }

  updateCamera(dt, player, followRate = 5.0) {
    const targetX = player ? (player.x - this.arenaW * 0.5) * 0.52 : 0;
    const targetY = player ? (player.y - this.arenaH * 0.5) * 0.52 : 0;
    const lerp = 1 - Math.exp(-followRate * dt);
    this.camX += (targetX - this.camX) * lerp;
    this.camY += (targetY - this.camY) * lerp;

    this.shakeMag *= Math.exp(-12.5 * dt);
    if (this.shakeMag < 0.12) this.shakeMag = 0;

    this.chromaImpulse *= Math.exp(-8.5 * dt);
    if (this.chromaImpulse < 0.01) this.chromaImpulse = 0;

    this.camZoomImpulse *= Math.exp(-9.5 * dt);
    if (this.camZoomImpulse < 0.1) this.camZoomImpulse = 0;

    this.flashAlpha *= Math.exp(-6.5 * dt);
    if (this.flashAlpha < 0.004) this.flashAlpha = 0;
  }

  updateCameraMatrices(shakeX, shakeY) {
    const aspect = this.pixelW / Math.max(1, this.pixelH);
    const fovY = (37 * Math.PI) / 180;
    const tanHalfFov = Math.tan(fovY * 0.5);

    const padH = this.arenaH * 0.80;
    const padW = this.arenaW * 0.78;
    const distForH = (padH * 0.5) / tanHalfFov;
    const distForW = (padW * 0.5) / (tanHalfFov * aspect);
    const baseDist = Math.max(distForH, distForW);

    const cx = this.arenaW * 0.5;
    const cy = this.arenaH * 0.5;

    const eyeX = cx + this.camX + shakeX;
    const eyeY = cy + this.camY + shakeY;
    const eyeZ = baseDist - this.camZoomImpulse;

    const lookX = cx + this.camX * 0.92 + shakeX * 0.5;
    const lookY = cy + this.camY * 0.92 + shakeY * 0.5;

    mat4PerspectiveWGPU(this.matProj, fovY, aspect, 50, 4500);
    mat4LookAtOut(this.matView, eyeX, eyeY, eyeZ, lookX, lookY, 0, 0, 1, 0);
    mat4MultiplyOut(this.viewProj, this.matProj, this.matView);
    mat4InvertOut(this.invViewProj, this.viewProj);
  }

  screenToArena(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / Math.max(1, rect.height)) * 2;

    const unproject = (ndcZ) => {
      const m = this.invViewProj;
      const x = m[0] * ndcX + m[4] * ndcY + m[8] * ndcZ + m[12];
      const y = m[1] * ndcX + m[5] * ndcY + m[9] * ndcZ + m[13];
      const z = m[2] * ndcX + m[6] * ndcY + m[10] * ndcZ + m[14];
      const w = m[3] * ndcX + m[7] * ndcY + m[11] * ndcZ + m[15];
      return { x: x / w, y: y / w, z: z / w };
    };

    const nearPt = unproject(0);
    const farPt = unproject(1);
    const dz = farPt.z - nearPt.z;
    const t = Math.abs(dz) > 1e-6 ? -nearPt.z / dz : 0;
    return {
      x: nearPt.x + (farPt.x - nearPt.x) * t,
      y: nearPt.y + (farPt.y - nearPt.y) * t,
    };
  }

  projectToUVWithMat(m, wx, wy, wz = 0, out = this._projOut) {
    const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
    const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
    const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
    if (cw <= 0.0001) {
      out.u = -10; out.v = -10; out.sx = -1000; out.sy = -1000;
      return out;
    }
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    // WebGPU texture UV: (0,0) top-left, (1,1) bottom-right
    const u = ndcX * 0.5 + 0.5;
    const v = 0.5 - ndcY * 0.5;
    out.u = u;
    out.v = v;
    out.sx = u * this.viewW;
    out.sy = v * this.viewH;
    return out;
  }

  projectToUV(wx, wy, wz = 0, out = this._projOut) {
    return this.projectToUVWithMat(this.viewProj, wx, wy, wz, out);
  }

  // ---------------- Pack Up To 48 Dynamic Colored Grid Lights (Zero-GC) ----------------

  packGridLights(state) {
    const d = this.gridLightData;
    let count = 0;

    const pushLight = (x, y, radius, r, g, b, intensity) => {
      if (count >= MAX_GRID_LIGHTS) return;
      const o = count * GRID_LIGHT_FLOATS;
      d[o] = x;
      d[o + 1] = y;
      d[o + 2] = 1.0 / (radius * radius);
      d[o + 3] = 0;
      d[o + 4] = r;
      d[o + 5] = g;
      d[o + 6] = b;
      d[o + 7] = intensity;
      count++;
    };

    const { player, shockwaves, gates, enemies, geoms } = state;

    // 1. Player spotlight (localized deep cobalt-cyan illumination around the ship)
    if (player && player.alive) {
      pushLight(player.x, player.y, 265, 0.05, 0.34, 1.38, 0.88);
    }

    // 2. Active blast shockwaves (dramatic saturated radial supernova pools that preserve dark far-corner contrast)
    const maxSw = Math.min(6, shockwaves.length);
    for (let i = 0; i < maxSw; i++) {
      const sw = shockwaves[i];
      const fade = Math.max(0, 1 - sw.age / sw.duration);
      const rad = Math.max(210, sw.radius * 1.08);
      pushLight(sw.x, sw.y, rad, sw.r * 1.38, sw.g * 1.38, sw.b * 1.38, fade * fade * 1.55);
    }

    // 3. Active gates (tight warm golden-orange pool right under each active gate)
    let gateLights = 0;
    for (let i = 0; i < gates.length && gateLights < 16; i++) {
      const gt = gates[i];
      if (!gt.active) continue;
      pushLight(gt.x, gt.y, 108, 1.65, 0.58, 0.05, 0.58);
      gateLights++;
    }

    // 4. Clustered Blue Diamond swarms (tight electric sapphire-blue pools that intensify with herd size)
    const bSumX = this._bSumX;
    const bSumY = this._bSumY;
    const bCnt = this._bCount;
    const invW = 6 / this.arenaW;
    const invH = 4 / this.arenaH;

    if (enemies.length > 0) {
      bSumX.fill(0); bSumY.fill(0); bCnt.fill(0);
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        const bx = Math.max(0, Math.min(5, (e.x * invW) | 0));
        const by = Math.max(0, Math.min(3, (e.y * invH) | 0));
        const b = by * 6 + bx;
        bSumX[b] += e.x;
        bSumY[b] += e.y;
        bCnt[b]++;
      }
      let swarmLights = 0;
      for (let b = 0; b < 24 && swarmLights < 15; b++) {
        const c = bCnt[b];
        if (c === 0) continue;
        const rad = 110 + Math.min(85, c * 3.0);
        const inten = 0.28 + Math.min(0.88, Math.sqrt(c) * 0.20);
        pushLight(bSumX[b] / c, bSumY[b] / c, rad, 0.02, 0.36, 1.68, inten);
        swarmLights++;
      }
    }

    // 5. Clustered Green Geoms (tight radioactive emerald kill-zone glow)
    if (geoms.length > 0 && count < MAX_GRID_LIGHTS) {
      bSumX.fill(0); bSumY.fill(0); bCnt.fill(0);
      for (let i = 0; i < geoms.length; i++) {
        const g = geoms[i];
        const bx = Math.max(0, Math.min(5, (g.x * invW) | 0));
        const by = Math.max(0, Math.min(3, (g.y * invH) | 0));
        const b = by * 6 + bx;
        bSumX[b] += g.x;
        bSumY[b] += g.y;
        bCnt[b]++;
      }
      let geomLights = 0;
      for (let b = 0; b < 24 && geomLights < 10 && count < MAX_GRID_LIGHTS; b++) {
        const c = bCnt[b];
        if (c === 0) continue;
        const rad = 95 + Math.min(75, c * 3.5);
        const inten = 0.32 + Math.min(0.95, Math.sqrt(c) * 0.22);
        pushLight(bSumX[b] / c, bSumY[b] / c, rad, 0.08, 1.62, 0.14, inten);
        geomLights++;
      }
    }

    return count;
  }

  // ---------------- Upload Only Newly Spawned Particles to GPU Ring Buffer ----------------

  uploadNewParticles(ps) {
    const pending = ps.pendingCount || 0;
    if (pending <= 0) return;

    const src = ps.pendingData;
    const buf = this.gpuParticleBuf;
    const dev = this.device;
    let remaining = pending;
    let srcOff = 0;

    while (remaining > 0) {
      const space = MAX_PARTICLES - this.particleCursor;
      const chunk = remaining < space ? remaining : space;
      const fStart = srcOff * SPRITE_FLOATS;
      const fLen = chunk * SPRITE_FLOATS;
      dev.queue.writeBuffer(
        buf,
        this.particleCursor * SPRITE_FLOATS * 4,
        src,
        fStart,
        fLen
      );
      this.particleCursor = (this.particleCursor + chunk) % MAX_PARTICLES;
      srcOff += chunk;
      remaining -= chunk;
    }

    ps.pendingCount = 0;
  }

  // ---------------- Entity Batching Helpers ----------------

  pushSeg(x1, y1, z1, x2, y2, z2, r1, g1, b1, a1, r2, g2, b2, a2, widthPx, sharp = 0.7) {
    if (this.segCount >= MAX_SEGMENTS) return;
    const o = this.segCount * SEG_FLOATS;
    const d = this.segData;
    d[o] = x1; d[o + 1] = y1; d[o + 2] = z1; d[o + 3] = widthPx * this.dpr;
    d[o + 4] = x2; d[o + 5] = y2; d[o + 6] = z2; d[o + 7] = sharp;
    d[o + 8] = r1; d[o + 9] = g1; d[o + 10] = b1; d[o + 11] = a1;
    d[o + 12] = r2; d[o + 13] = g2; d[o + 14] = b2; d[o + 15] = a2;
    this.segCount++;
  }

  pushSegUniform(x1, y1, z1, x2, y2, z2, r, g, b, a, widthPx, sharp = 0.7) {
    this.pushSeg(x1, y1, z1, x2, y2, z2, r, g, b, a, r, g, b, a, widthPx, sharp);
  }

  pushStaticSprite(x, y, z, r, g, b, alpha, size, kind = PK_EMBER) {
    if (this.staticSpriteCount >= MAX_STATIC_SPRITES) return;
    const o = this.staticSpriteCount * SPRITE_FLOATS;
    const d = this.staticSpriteData;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = 0; // age = 0
    d[o + 4] = 0; d[o + 5] = 0; d[o + 6] = 0; d[o + 7] = 1; // maxLife = 1
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = -Math.max(0.001, alpha); // negative alpha flags static
    d[o + 12] = size; d[o + 13] = 0; d[o + 14] = kind; d[o + 15] = 0;
    this.staticSpriteCount++;
  }

  buildEntityGeometry(state) {
    this.segCount = 0;
    this.staticSpriteCount = 0;

    const { time, grid, player, gates, enemies, geoms } = state;

    // 1. Jewel-Toned 3-Layer Cosmic Starfield
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      const tw = 0.52 + 0.48 * Math.sin(time * s.speed + s.phase);
      this.pushStaticSprite(s.x, s.y, s.z, s.r * 0.62 * tw, s.g * 0.62 * tw, s.b * 0.72 * tw, s.alpha, s.size, PK_EMBER);
    }

    // 2. Arena luminous double walls + soft volumetric edge sheen
    const w = this.arenaW;
    const h = this.arenaH;
    const pulse = 0.92 + 0.08 * Math.sin(time * 2.4);
    let prox = 0;
    if (player && player.alive) {
      const m = 95;
      prox = Math.max(0, 1 - player.x / m, 1 - (w - player.x) / m, 1 - player.y / m, 1 - (h - player.y) / m);
    }
    const wt = grid.wallTintAmt;
    const br = (1.28 * (1 - wt) + (grid.wallTintR * 2.25 + 0.55) * wt + prox * 0.48) * pulse;
    const bg = (1.24 * (1 - wt) + (grid.wallTintG * 2.25 + 0.55) * wt + prox * 0.48) * pulse;
    const bb = (1.82 * (1 - wt) + (grid.wallTintB * 2.25 + 0.55) * wt + prox * 0.48) * pulse;
    this.pushSegUniform(0, 0, 0, w, 0, 0, br, bg, bb, 0.98, 2.8, 1.0);
    this.pushSegUniform(w, 0, 0, w, h, 0, br, bg, bb, 0.98, 2.8, 1.0);
    this.pushSegUniform(w, h, 0, 0, h, 0, br, bg, bb, 0.98, 2.8, 1.0);
    this.pushSegUniform(0, h, 0, 0, 0, 0, br, bg, bb, 0.98, 2.8, 1.0);

    // Subtle luminous edge aura around the walls
    this.pushSegUniform(0, 0, -1, w, 0, -1, br * 0.65, bg * 0.65, bb * 0.75, 0.18, 7.2, 0.2);
    this.pushSegUniform(w, 0, -1, w, h, -1, br * 0.65, bg * 0.65, bb * 0.75, 0.18, 7.2, 0.2);
    this.pushSegUniform(w, h, -1, 0, h, -1, br * 0.65, bg * 0.65, bb * 0.75, 0.18, 7.2, 0.2);
    this.pushSegUniform(0, h, -1, 0, 0, -1, br * 0.65, bg * 0.65, bb * 0.75, 0.18, 7.2, 0.2);

    const pad = 8;
    const or = 0.55 * (1 - wt) + grid.wallTintR * 1.55 * wt;
    const og = 0.48 * (1 - wt) + grid.wallTintG * 1.55 * wt;
    const ob = 1.38 * (1 - wt) + grid.wallTintB * 1.55 * wt;
    this.pushSegUniform(-pad, -pad, 0, w + pad, -pad, 0, or, og, ob, 0.72, 1.7, 0.75);
    this.pushSegUniform(w + pad, -pad, 0, w + pad, h + pad, 0, or, og, ob, 0.72, 1.7, 0.75);
    this.pushSegUniform(w + pad, h + pad, 0, -pad, h + pad, 0, or, og, ob, 0.72, 1.7, 0.75);
    this.pushSegUniform(-pad, h + pad, 0, -pad, -pad, 0, or, og, ob, 0.72, 1.7, 0.75);

    for (let i = 0; i < grid.wallPulses.length; i++) {
      const wp = grid.wallPulses[i];
      const a = wp.life / wp.maxLife;
      this.pushStaticSprite(wp.x, wp.y, 4, wp.r * 2.2, wp.g * 2.2, wp.b * 2.2, a * wp.intensity * 0.82, 11 + (1 - a) * 15, PK_EMBER);
    }

    // 3. Geoms (shimmering radioactive jade-lime crystals)
    for (let i = 0; i < geoms.length; i++) {
      const g = geoms[i];
      const rem = g.maxLife - g.age;
      if (rem < 1.6 && Math.floor(rem * 16) % 2 === 0) continue;
      const alpha = rem < 0.4 ? rem / 0.4 : 1.0;
      const phase = g.phase || 0;
      const tumble = 0.55 + 0.45 * Math.abs(Math.cos(time * 5.2 + phase));
      const s = g.size * 1.22;
      const cos = Math.cos(g.angle);
      const sin = Math.sin(g.angle);
      const x1 = g.x + cos * s * 1.4, y1 = g.y + sin * s * 1.4;
      const x2 = g.x - sin * s * 0.72 * tumble, y2 = g.y + cos * s * 0.72 * tumble;
      const x3 = g.x - cos * s * 1.4, y3 = g.y - sin * s * 1.4;
      const x4 = g.x + sin * s * 0.72 * tumble, y4 = g.y - cos * s * 0.72 * tumble;
      const z = 4;
      this.pushSegUniform(x1, y1, z, x2, y2, z, 0.28, 2.35, 0.30, alpha, 2.0, 0.95);
      this.pushSegUniform(x2, y2, z, x3, y3, z, 0.28, 2.35, 0.30, alpha, 2.0, 0.95);
      this.pushSegUniform(x3, y3, z, x4, y4, z, 0.28, 2.35, 0.30, alpha, 2.0, 0.95);
      this.pushSegUniform(x4, y4, z, x1, y1, z, 0.28, 2.35, 0.30, alpha, 2.0, 0.95);
      this.pushSegUniform(x1, y1, z + 1, x3, y3, z + 1, 0.68, 2.45, 0.68, alpha * 0.68, 1.1, 0.9);
      this.pushStaticSprite(g.x, g.y, z + 2, 0.35, 2.15, 0.35, alpha * 0.68, 3.8, PK_EMBER);
      if (g.vx * g.vx + g.vy * g.vy > 26000) {
        this.pushSeg(g.x, g.y, z, g.x - g.vx * 0.048, g.y - g.vy * 0.048, z, 0.35, 2.2, 0.35, alpha * 0.75, 0.1, 1.0, 0.1, 0, 1.8, 0.65);
      }
    }

    // 4. Gates (ice-blue plasma laser + warm golden Tesla coil coronas + ionization glints)
    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i];
      const cos = Math.cos(gate.angle);
      const sin = Math.sin(gate.angle);
      const half = gate.halfLength;
      const ax = gate.x - cos * half, ay = gate.y - sin * half;
      const bx = gate.x + cos * half, by = gate.y + sin * half;

      if (!gate.active) {
        const t = Math.min(1, gate.spawnTimer / gate.spawnDuration);
        const expand = 0.35 + 0.65 * t;
        const tax = gate.x - cos * half * expand, tay = gate.y - sin * half * expand;
        const tbx = gate.x + cos * half * expand, tby = gate.y + sin * half * expand;
        const ringR = gate.postRadius + (1 - t) * 26;
        const alpha = 0.25 + 0.65 * t;
        this.pushSegUniform(tax, tay, 4, tbx, tby, 4, 1.9, 1.05, 0.2, alpha * 0.7, 1.6, 0.5);
        for (let k = 0; k < 10; k++) {
          const a0 = (k / 10) * Math.PI * 2;
          const a1 = ((k + 1) / 10) * Math.PI * 2;
          const c0 = Math.cos(a0) * ringR, s0 = Math.sin(a0) * ringR;
          const c1 = Math.cos(a1) * ringR, s1 = Math.sin(a1) * ringR;
          this.pushSegUniform(tax + c0, tay + s0, 4, tax + c1, tay + s1, 4, 2.1, 0.65, 0.15, alpha, 1.5, 0.6);
          this.pushSegUniform(tbx + c0, tby + s0, 4, tbx + c1, tby + s1, 4, 2.1, 0.65, 0.15, alpha, 1.5, 0.6);
        }
        continue;
      }

      const nx = -sin, ny = cos, z = 6, pr = gate.postRadius;
      const gPulse = 0.92 + 0.08 * Math.sin(time * 18 + gate.phase);
      this.pushSegUniform(ax, ay, z, bx, by, z, 1.52 * gPulse, 1.88 * gPulse, 2.42 * gPulse, 0.98, 2.8, 1.0);
      this.pushSegUniform(ax, ay, z + 1, bx, by, z + 1, 0.52, 1.18, 2.25, 0.68, 5.6, 0.38);

      const ringOffsets = [0.0, 5.2, 10.2];
      const ringRadii = [pr * 1.18, pr * 0.78, pr * 0.42];
      for (let p = 0; p < 2; p++) {
        const px = p === 0 ? ax : bx;
        const py = p === 0 ? ay : by;
        const outDir = p === 0 ? -1 : 1;
        // Core amber ember + wider soft warm corona + crisp ice-blue ionization star glint
        this.pushStaticSprite(px, py, z, 2.15, 1.08, 0.18, 0.82, pr * 0.82, PK_EMBER);
        this.pushStaticSprite(px, py, z - 1, 1.95, 0.85, 0.14, 0.28, pr * 1.65, PK_EMBER);
        this.pushStaticSprite(px, py, z + 3, 1.15 * gPulse, 1.75 * gPulse, 2.45 * gPulse, 0.72, 6.2, PK_FLARE);
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          const distAlong = ringOffsets[rIdx] * outDir;
          const rad = ringRadii[rIdx];
          const cx = px + cos * distAlong, cy = py + sin * distAlong;
          const cr = rIdx === 0 ? 2.25 : 2.35;
          const cg = rIdx === 0 ? 1.25 : 1.55;
          const cb = rIdx === 0 ? 0.16 : 0.28;
          for (let k = 0; k < 12; k++) {
            const a0 = (k / 12) * Math.PI * 2;
            const a1 = ((k + 1) / 12) * Math.PI * 2;
            this.pushSegUniform(
              cx + nx * Math.cos(a0) * rad + cos * Math.sin(a0) * rad * 0.34,
              cy + ny * Math.cos(a0) * rad + sin * Math.sin(a0) * rad * 0.34,
              z + 2,
              cx + nx * Math.cos(a1) * rad + cos * Math.sin(a1) * rad * 0.34,
              cy + ny * Math.cos(a1) * rad + sin * Math.sin(a1) * rad * 0.34,
              z + 2,
              cr, cg, cb, 0.96, 1.8, 0.95
            );
          }
        }
      }
    }

    // 5. Blue Diamond Enemies (razor-sharp double-nested squares + subtle sapphire crystalline core)
    const allowDiamondGlow = this.staticSpriteCount < MAX_STATIC_SPRITES - 900;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.active) {
        const t = Math.min(1, e.spawnTimer / e.spawnDuration);
        const s = e.radius * (3.2 - 2.2 * t);
        const alpha = 0.25 + 0.7 * t;
        const c = Math.cos(0.52), sn = Math.sin(0.52);
        const p0x = e.x + sn * s, p0y = e.y - c * s;
        const p1x = e.x + c * s, p1y = e.y + sn * s;
        const p2x = e.x - sn * s, p2y = e.y + c * s;
        const p3x = e.x - c * s, p3y = e.y - sn * s;
        this.pushSegUniform(p0x, p0y, 4, p1x, p1y, 4, 0.18, 1.4, 2.38, alpha, 1.9, 0.85);
        this.pushSegUniform(p1x, p1y, 4, p2x, p2y, 4, 0.18, 1.4, 2.38, alpha, 1.9, 0.85);
        this.pushSegUniform(p2x, p2y, 4, p3x, p3y, 4, 0.18, 1.4, 2.38, alpha, 1.9, 0.85);
        this.pushSegUniform(p3x, p3y, 4, p0x, p0y, 4, 0.18, 1.4, 2.38, alpha, 1.9, 0.85);

        const is = s * 0.56;
        const i0x = e.x + sn * is, i0y = e.y - c * is;
        const i1x = e.x + c * is, i1y = e.y + sn * is;
        const i2x = e.x - sn * is, i2y = e.y + c * is;
        const i3x = e.x - c * is, i3y = e.y - sn * is;
        this.pushSegUniform(i0x, i0y, 5, i1x, i1y, 5, 0.45, 1.65, 2.45, alpha * 0.82, 1.4, 0.85);
        this.pushSegUniform(i1x, i1y, 5, i2x, i2y, 5, 0.45, 1.65, 2.45, alpha * 0.82, 1.4, 0.85);
        this.pushSegUniform(i2x, i2y, 5, i3x, i3y, 5, 0.45, 1.65, 2.45, alpha * 0.82, 1.4, 0.85);
        this.pushSegUniform(i3x, i3y, 5, i0x, i0y, 5, 0.45, 1.65, 2.45, alpha * 0.82, 1.4, 0.85);
        continue;
      }

      const morph = Math.sin(time * 7.5 + e.phase);
      const rx = e.radius * (1.0 + 0.14 * morph);
      const ry = e.radius * (1.0 - 0.14 * morph);
      const tilt = 0.52 + 0.18 * Math.sin(time * 2.2 + e.phase);
      const ct = Math.cos(tilt), st = Math.sin(tilt), z = 5;

      const c0x = e.x + st * ry, c0y = e.y - ct * ry;
      const c1x = e.x + ct * rx, c1y = e.y + st * rx;
      const c2x = e.x - st * ry, c2y = e.y + ct * ry;
      const c3x = e.x - ct * rx, c3y = e.y - st * rx;
      this.pushSegUniform(c0x, c0y, z, c1x, c1y, z, 0.18, 1.42, 2.38, 0.96, 2.1, 0.95);
      this.pushSegUniform(c1x, c1y, z, c2x, c2y, z, 0.18, 1.42, 2.38, 0.96, 2.1, 0.95);
      this.pushSegUniform(c2x, c2y, z, c3x, c3y, z, 0.18, 1.42, 2.38, 0.96, 2.1, 0.95);
      this.pushSegUniform(c3x, c3y, z, c0x, c0y, z, 0.18, 1.42, 2.38, 0.96, 2.1, 0.95);

      const irx = rx * 0.56, iry = ry * 0.56;
      const i0x = e.x + st * iry, i0y = e.y - ct * iry;
      const i1x = e.x + ct * irx, i1y = e.y + st * irx;
      const i2x = e.x - st * iry, i2y = e.y + ct * iry;
      const i3x = e.x - ct * irx, i3y = e.y - st * irx;
      this.pushSegUniform(i0x, i0y, z + 1, i1x, i1y, z + 1, 0.58, 1.75, 2.48, 0.88, 1.4, 0.95);
      this.pushSegUniform(i1x, i1y, z + 1, i2x, i2y, z + 1, 0.58, 1.75, 2.48, 0.88, 1.4, 0.95);
      this.pushSegUniform(i2x, i2y, z + 1, i3x, i3y, z + 1, 0.58, 1.75, 2.48, 0.88, 1.4, 0.95);
      this.pushSegUniform(i3x, i3y, z + 1, i0x, i0y, z + 1, 0.58, 1.75, 2.48, 0.88, 1.4, 0.95);

      if (allowDiamondGlow) {
        this.pushStaticSprite(e.x, e.y, z - 1, 0.10, 0.72, 1.78, 0.24, e.radius * 0.62, PK_EMBER);
      }
    }

    // 6. Player Ship (pure crisp white open-hex claw + subtle inner core sheen)
    if (player && player.alive) {
      const x = player.x, y = player.y, z = 8;
      const cos = Math.cos(player.angle), sin = Math.sin(player.angle);
      const wx = this._shipWorldX, wy = this._shipWorldY;
      for (let i = 0; i < 10; i++) {
        wx[i] = x + SHIP_LOCAL_X[i] * cos - SHIP_LOCAL_Y[i] * sin;
        wy[i] = y + SHIP_LOCAL_X[i] * sin + SHIP_LOCAL_Y[i] * cos;
      }
      for (let i = 0; i < 10; i++) {
        const j = i === 9 ? 0 : i + 1;
        this.pushSegUniform(wx[i], wy[i], z, wx[j], wy[j], z, 2.15, 2.25, 2.35, 1.0, 2.35, 1.0);
      }
      this.pushStaticSprite(x, y, z - 1, 0.85, 1.55, 2.25, 0.34, 6.0, PK_EMBER);
      const speed = Math.hypot(player.vx, player.vy);
      if (speed > 40) {
        const thrust = Math.min(1, speed / 450);
        this.pushStaticSprite(x - cos * 10, y - sin * 10, z - 1, 2.1, 0.45, 1.45, 0.78 * thrust, 5.2 * (0.7 + 0.35 * thrust), PK_EMBER);
      }
      if (player.invulnTimer > 0) {
        const a = Math.min(1, player.invulnTimer);
        const r = 26 + Math.sin(time * 18) * 3;
        for (let k = 0; k < 20; k++) {
          const a0 = (k / 20) * Math.PI * 2;
          const a1 = ((k + 1) / 20) * Math.PI * 2;
          this.pushSegUniform(
            x + Math.cos(a0) * r, y + Math.sin(a0) * r, z,
            x + Math.cos(a1) * r, y + Math.sin(a1) * r, z,
            0.9, 2.8, 3.5, a * 0.75, 2.2, 0.8
          );
        }
      }
    }
  }

  // ---------------- Main Multi-Pass WebGPU Compute + HDR Render ----------------

  render(state, dt = 0.016) {
    const dev = this.device;
    const grid = state.grid;
    const ps = state.particleSystem;

    this.ensureGridBuffers(grid);

    // Handle explicit reset requests (e.g. startRun / returnToTitle)
    if (grid.needsGpuReset) {
      grid.needsGpuReset = false;
      this.uploadGridSnapshot(grid);
    }
    if (ps.needsGpuReset) {
      ps.needsGpuReset = false;
      this.resetParticles();
    }

    const shakeX = this.shakeMag > 0 ? (Math.random() * 2 - 1) * this.shakeMag : 0;
    const shakeY = this.shakeMag > 0 ? (Math.random() * 2 - 1) * this.shakeMag : 0;
    this.updateCameraMatrices(shakeX, shakeY);

    // 1. Upload only newly spawned particles (usually a few bytes!)
    this.uploadNewParticles(ps);

    // 2. Upload queued grid force events
    const forceCount = Math.min(MAX_GRID_FORCES, grid.forceQueueCount || 0);
    if (forceCount > 0) {
      dev.queue.writeBuffer(this.gridForceBuf, 0, grid.forceQueue, 0, forceCount * FORCE_FLOATS);
      grid.forceQueueCount = 0;
    }

    // 3. Build compact entity geometry (stars, walls, gates, diamonds, geoms, ship)
    this.buildEntityGeometry(state);
    this.lastSegCount = this.segCount + this.gridHorizCount + this.gridVertCount;
    this.lastSpriteCount = this.staticSpriteCount + ps.count;

    if (this.segCount > 0) {
      dev.queue.writeBuffer(this.segBuf, 0, this.segData, 0, this.segCount * SEG_FLOATS);
    }
    if (this.staticSpriteCount > 0) {
      dev.queue.writeBuffer(this.staticSpriteBuf, 0, this.staticSpriteData, 0, this.staticSpriteCount * SPRITE_FLOATS);
    }

    // 3b. Pack & upload up to 48 dynamic colored grid lights
    const lightCount = this.packGridLights(state);
    if (lightCount > 0) {
      dev.queue.writeBuffer(this.gridLightBuf, 0, this.gridLightData, 0, lightCount * GRID_LIGHT_FLOATS);
    }

    // 4. Write Uniforms
    const simDt = state.paused ? 0 : Math.min(0.05, Math.max(0.001, dt));
    this.backdropUData[0] = this.camX / this.arenaW;
    this.backdropUData[1] = this.camY / this.arenaH;
    this.backdropUData[2] = state.time;
    this.backdropUData[3] = Math.min(1, state.enemies.length / 160);
    dev.queue.writeBuffer(this.backdropUBuf, 0, this.backdropUData);

    const su = this.sceneUData;
    su.set(this.viewProj, 0);
    su[16] = this.pixelW;
    su[17] = this.pixelH;
    su[18] = this.dpr;
    su[19] = this.scalePx;
    su[20] = state.player && state.player.alive ? state.player.x : this.arenaW * 0.5;
    su[21] = state.player && state.player.alive ? state.player.y : this.arenaH * 0.5;
    this.sceneUInt[24] = this.gridCols;
    this.sceneUInt[25] = this.gridRows;
    this.sceneUInt[26] = this.gridHorizCount;
    this.sceneUInt[27] = lightCount;
    dev.queue.writeBuffer(this.sceneUBuf, 0, su);

    this.entityUData.set(this.viewProj, 0);
    this.entityUData[16] = this.pixelW;
    this.entityUData[17] = this.pixelH;
    this.entityUData[18] = this.dpr;
    this.entityUData[19] = this.scalePx;
    dev.queue.writeBuffer(this.entityUBuf, 0, this.entityUData);

    this.particleSimUData[0] = simDt * (state.particleDtScale || 1.0);
    this.particleSimUData[1] = this.arenaW;
    this.particleSimUData[2] = this.arenaH;
    this.particleSimUInt[3] = MAX_PARTICLES;
    dev.queue.writeBuffer(this.partSimUBuf, 0, this.particleSimUData);

    const gp = this.gridParamsData;
    this.gridParamsInt[0] = this.gridCols;
    this.gridParamsInt[1] = this.gridRows;
    this.gridParamsInt[2] = forceCount;
    gp[3] = grid.spacing;
    gp[4] = simDt;
    gp[5] = 24.0;
    gp[6] = 74.0;
    gp[7] = 22.0;
    gp[8] = 62.0;
    gp[9] = Math.exp(-2.65 * simDt);
    gp[10] = Math.exp(-2.7 * simDt);
    gp[11] = Math.exp(-1.25 * simDt);
    dev.queue.writeBuffer(this.gridParamsUBuf, 0, gp);

    // Composite uniforms
    const cu = this.compUData;
    const aspect = this.pixelW / Math.max(1, this.pixelH);
    cu[0] = aspect;
    cu[1] = state.time;
    cu[2] = 0.50; // lush 6-level velvety atmospheric bloom with zero trailing ghosting
    cu[3] = 0.20 + this.chromaImpulse;
    cu[4] = this.flashRGB[0];
    cu[5] = this.flashRGB[1];
    cu[6] = this.flashRGB[2];
    cu[7] = this.flashAlpha;
    const swCount = Math.min(8, state.shockwaves.length);
    this.compUInt[8] = swCount;
    this.compUInt[9] = 0;
    const pOut = this._projOut;
    for (let i = 0; i < swCount; i++) {
      const sw = state.shockwaves[i];
      this.projectToUV(sw.x, sw.y, 4, pOut);
      const u0 = pOut.u, v0 = pOut.v;
      this.projectToUV(sw.x + sw.radius, sw.y, 4, pOut);
      const radUV = Math.hypot((pOut.u - u0) * aspect, pOut.v - v0);
      const fade = Math.max(0, 1 - sw.age / sw.duration);
      const o = 12 + i * 4;
      cu[o] = u0;
      cu[o + 1] = v0;
      cu[o + 2] = radUV;
      cu[o + 3] = fade * fade * 0.65;
    }
    dev.queue.writeBuffer(this.compUBuf, 0, cu);

    // 5. Encode GPU Compute + Render Passes
    const encoder = dev.createCommandEncoder();
    const recordTs = this.hasTimestamps && !this._tsPending;

    // --- COMPUTE PASS: Update 28,000 Particles + 3D Spring-Mass Grid on GPU ---
    const cPass = encoder.beginComputePass();
    cPass.setPipeline(this.partComputePipeline);
    cPass.setBindGroup(0, this.partComputeBG);
    cPass.dispatchWorkgroups(Math.ceil(MAX_PARTICLES / 64));

    const srcGridIdx = this.gridParity;
    const dstGridIdx = srcGridIdx ^ 1;
    if (simDt > 0) {
      cPass.setPipeline(this.gridComputePipeline);
      cPass.setBindGroup(0, this.gridComputeBGs[srcGridIdx]);
      cPass.dispatchWorkgroups(Math.ceil(this.gridCols / 8), Math.ceil(this.gridRows / 8));
      this.gridParity = dstGridIdx;
    }
    cPass.end();

    const activeGridIdx = this.gridParity;

    // --- HDR SCENE RENDER PASS ---
    const sPass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.sceneView,
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
      }],
    });
    sPass.setPipeline(this.backdropPipeline);
    sPass.setBindGroup(0, this.backdropBG);
    sPass.draw(3);

    // Zero-copy GPU deformable grid lines
    sPass.setPipeline(this.gridRenderPipeline);
    sPass.setBindGroup(0, this.gridRenderBGs[activeGridIdx]);
    sPass.draw(6, this.gridHorizCount + this.gridVertCount);

    // Entity vector lines
    if (this.segCount > 0) {
      sPass.setPipeline(this.segPipeline);
      sPass.setBindGroup(0, this.segBG);
      sPass.draw(6, this.segCount);
    }

    // Static sprites (stars, coil glows, geom pips, wall pulses)
    if (this.staticSpriteCount > 0) {
      sPass.setPipeline(this.partRenderPipeline);
      sPass.setBindGroup(0, this.staticSpriteRenderBG);
      sPass.draw(6, this.staticSpriteCount);
    }

    // Zero-copy 28,000 GPU-simulated particles
    sPass.setPipeline(this.partRenderPipeline);
    sPass.setBindGroup(0, this.gpuPartRenderBG);
    sPass.draw(6, MAX_PARTICLES);
    sPass.end();

    // --- 6-LEVEL VELVETY BLOOM PASSES ---
    const pPass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.bloomMips[0].view,
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
      }],
    });
    pPass.setPipeline(this.prefilterPipeline);
    pPass.setBindGroup(0, this.prefilterBG);
    pPass.draw(3);
    pPass.end();

    for (let i = 1; i < this.bloomMips.length; i++) {
      const dPass = encoder.beginRenderPass({
        colorAttachments: [{
          view: this.bloomMips[i].view,
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
        }],
      });
      dPass.setPipeline(this.bloomDownPipeline);
      dPass.setBindGroup(0, this.bloomDownBGs[i]);
      dPass.draw(3);
      dPass.end();
    }

    for (let i = this.bloomMips.length - 1; i >= 1; i--) {
      const uPass = encoder.beginRenderPass({
        colorAttachments: [{
          view: this.bloomMips[i - 1].view,
          loadOp: 'load',
          storeOp: 'store',
        }],
      });
      uPass.setPipeline(this.bloomUpPipeline);
      uPass.setBindGroup(0, this.bloomUpBGs[i]);
      uPass.draw(3);
      uPass.end();
    }

    // --- FINAL COMPOSITE TO SWAPCHAIN ---
    const swapView = this.context.getCurrentTexture().createView();
    const cFinal = encoder.beginRenderPass({
      colorAttachments: [{
        view: swapView,
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: { r: 0, g: 0, b: 0, a: 1 },
      }],
      ...(recordTs ? { timestampWrites: { querySet: this.tsQuerySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } } : {}),
    });
    cFinal.setPipeline(this.compPipeline);
    cFinal.setBindGroup(0, this.compBG);
    cFinal.draw(3);
    cFinal.end();

    if (recordTs) {
      encoder.resolveQuerySet(this.tsQuerySet, 0, 2, this.tsResolveBuf, 0);
      encoder.copyBufferToBuffer(this.tsResolveBuf, 0, this.tsReadBuf, 0, 16);
      this._tsPending = true;
    }

    dev.queue.submit([encoder.finish()]);

    if (recordTs) {
      this.tsReadBuf.mapAsync(GPUMapMode.READ).then(() => {
        const arr = new BigUint64Array(this.tsReadBuf.getMappedRange());
        const ns = Number(arr[1] - arr[0]);
        if (ns > 0 && ns < 2e8) {
          this.lastGpuFrameMs = ns / 1e6;
        }
        this.tsReadBuf.unmap();
        this._tsPending = false;
      }).catch(() => {
        this._tsPending = false;
      });
    }

    this.render2DOverlay(state);
  }

  render2DOverlay(state) {
    if (!this.octx) return;
    const hasReticle = Boolean(state.mouseTarget && state.mouseTarget.active && state.player && state.player.alive);
    const popups = state.popups;
    const hasPopups = popups.length > 0;

    if (!hasReticle && !hasPopups) {
      if (this.overlayHasContent) {
        this.octx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.octx.clearRect(0, 0, this.viewW, this.viewH);
        this.overlayHasContent = false;
      }
      return;
    }

    this.overlayHasContent = true;
    const ctx = this.octx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.viewW, this.viewH);
    const pOut = this._projOut;

    if (hasReticle) {
      this.projectToUV(state.player.x, state.player.y, 10, pOut);
      const x0 = pOut.sx, y0 = pOut.sy;
      this.projectToUV(state.mouseTarget.x, state.mouseTarget.y, 4, pOut);
      const x1 = pOut.sx, y1 = pOut.sy;

      ctx.save();
      ctx.strokeStyle = 'rgba(120, 235, 255, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(x1, y1, 8, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(155, 245, 255, 0.72)';
      ctx.stroke();
      ctx.restore();
    }

    if (hasPopups) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      const vwScale = Math.max(0.75, Math.min(1.15, this.viewW / 1280));
      for (let i = 0; i < popups.length; i++) {
        const pop = popups[i];
        const t = pop.age / pop.duration;
        const alpha = t < 0.14 ? t / 0.14 : Math.max(0, 1 - (t - 0.14) / 0.86);
        this.projectToUV(pop.x, pop.y, 14, pOut);
        const scale = (pop.big ? 1 + (1 - Math.min(1, t * 4)) * 0.32 : 1) * vwScale;

        ctx.save();
        ctx.translate(pOut.sx, pOut.sy);
        ctx.scale(scale, scale);
        ctx.font = `700 ${pop.fontSize}px Orbitron, sans-serif`;
        ctx.strokeStyle = `rgba(${pop.rgb}, ${(alpha * 0.35).toFixed(2)})`;
        ctx.lineWidth = pop.big ? 5 : 3.5;
        ctx.strokeText(pop.text, 0, 0);
        ctx.fillStyle = `rgba(${pop.rgb}, ${alpha.toFixed(2)})`;
        ctx.fillText(pop.text, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    }
  }
}
