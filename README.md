# Neon Drift (WebGPU)

A pure-browser neon arcade survival game built with zero external JavaScript or game libraries. Everything—rendering, physics particles, deformable 3D grid, HDR bloom, and the 32-bar adaptive soundtrack—runs natively on **WebGPU (`WGSL`)**, **Web Audio API**, and vanilla **ES Modules** (~61 KB gzipped total).

## Features

- **Pure WebGPU Compute + HDR Pipeline** (`src/renderer-webgpu.js`):
  - **160,000-particle GPU compute pool** (`PARTICLE_COMPUTE_WGSL`) with curling embers, sparks, shards, flares, and enemies shattering into their exact 8 tumbling wireframe line segments.
  - **3D spring-mass deformable grid** (`GRID_COMPUTE_WGSL`) simulated and rendered zero-copy from GPU storage buffers.
  - **48-light dynamic grid light-field** casting colored light pools from the player ship, active gates, swarms, geoms, and explosions.
  - **6-level velvety HDR bloom**, shockwave gravitational lensing, chromatic aberration, and ACES filmic tone mapping.
  - Hardware `timestamp-query` GPU frame timing built into the toggleable Perf Monitor (`F`).
- **One-Life Gate Survival Gameplay** (`src/game.js`, `src/entities.js`):
  - No weapons, one life—herd swarms of Blue Diamonds across the grid and fly through laser gates to detonate them (avoid the golden-orange end-posts!).
  - Collect snapping multiplier Geoms dropped by blasted swarms; track local Top 5 high scores and Bronze/Silver/Gold/Platinum medals.
  - Choose between **Standard (`0:00`)** and **2:00 Mayhem** starting difficulty.
- **Studio-Grade Procedural Synth Soundtrack** (`src/audio.js`):
  - 32-bar evolving electronic trance/arcade arrangement at 136 BPM (C minor / E♭ major) with procedural stereo hall reverb, dotted-8th ping-pong delay, kick-triggered sidechain pumping, and key-matched SFX.
- **Unified Input & Mobile Polish** (`src/input.js`, `styles.css`):
  - Keyboard (`WASD` / Arrow keys), fixed bottom-right precision touch joystick (auto-sized for iPad and iPhone landscape with safe-area support), optional Mouse Follow steering (`C`), Gamepad support, and one-tap **Reload / Update** buttons.

## Controls

| Action | Key / Input |
| --- | --- |
| Move | `WASD` / Arrow Keys / Touch Stick / Gamepad Left Stick / Mouse Follow |
| Toggle Mouse Follow | `C` |
| Toggle Music | `M` |
| Toggle SFX | `N` |
| Toggle Perf Monitor | `F` |
| Pause | `P` / `Esc` |

## Requirements

A browser with **WebGPU** enabled (Chrome, Edge, Safari 26+, or Firefox Nightly).

## Run Locally

Because ES modules require HTTP, serve the directory with any static server:

```bash
python3 -m http.server 8087
```

Then open `http://localhost:8087/`.

## Project Structure

```text
index.html             # App shell, HUD, title & game-over overlays
styles.css             # Arcade neon styling & responsive layout
src/
  main.js              # Bootstrapping, HUD updates, perf monitor & UI events
  game.js              # Neon Drift simulation, wave director & state machine
  entities.js          # Arena constants, Player, Gate, BlueDiamond, Geom, medals
  grid.js              # GPU force queue & wall tint controller
  particles.js         # GPU particle spawners & blast palettes
  renderer-webgpu.js   # WGSL compute/render shaders & 6-level HDR bloom pipeline
  audio.js             # Procedural Web Audio synthesizer & 32-bar soundtrack
  input.js             # Keyboard, mouse, touch & gamepad input controller
```
