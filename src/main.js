// Main entrypoint: pure WebGPU HDR Compute engine for Neon Drift

import { ARENA_W, ARENA_H, getMedalForScore, getNextMedal } from './entities.js?v=24';
import { WebGPUHDRRenderer } from './renderer-webgpu.js?v=21';
import { MAX_PARTICLES } from './particles.js?v=20';
import { SynthAudio } from './audio.js?v=22';
import { InputController } from './input.js?v=27';
import { PacifismGame } from './game.js?v=26';

const gameShell = document.getElementById('game-shell');
const canvasGPU = document.getElementById('game-canvas-gpu');
const overlayCanvas = document.getElementById('overlay-canvas');
const touchJoystickEl = document.getElementById('touch-joystick');
const touchJoystickBaseEl = touchJoystickEl ? touchJoystickEl.querySelector('.joystick-base') : null;
const touchJoystickKnobEl = document.getElementById('touch-joystick-knob');

// HUD & Overlay Elements
const hudEl = document.getElementById('hud');
const hudScoreEl = document.getElementById('hud-score');
const hudMultEl = document.getElementById('hud-multiplier');
const hudMultBlock = document.getElementById('hud-mult-block');
const hudHiEl = document.getElementById('hud-highscore');
const hudTimeEl = document.getElementById('hud-time');
const hudKillsEl = document.getElementById('hud-kills');
const hudMedalDot = document.getElementById('hud-medal-dot');
const hudMedalLabel = document.getElementById('hud-medal-label');

const overlayTitle = document.getElementById('overlay-title');
const overlayPause = document.getElementById('overlay-pause');
const overlayGameover = document.getElementById('overlay-gameover');
const webgpuErrorEl = document.getElementById('webgpu-error');
const webgpuErrorMsgEl = document.getElementById('webgpu-error-msg');

const titleBestBar = document.getElementById('title-best-bar');
const titleBestScore = document.getElementById('title-best-score');
const titleBestMedal = document.getElementById('title-best-medal');

const goRecordBadge = document.getElementById('gameover-record-badge');
const goScore = document.getElementById('go-score');
const goMedal = document.getElementById('go-medal');
const goTime = document.getElementById('go-time');
const goMult = document.getElementById('go-mult');
const goKills = document.getElementById('go-kills');
const goGates = document.getElementById('go-gates');
const goBlast = document.getElementById('go-blast');
const goCause = document.getElementById('go-cause');
const goLeaderboardWrap = document.getElementById('go-leaderboard-wrap');
const goLeaderboard = document.getElementById('go-leaderboard');

const btnStart = document.getElementById('btn-start');
const btnDiffStd = document.getElementById('btn-diff-std');
const btnDiff2m = document.getElementById('btn-diff-2m');
const btnResume = document.getElementById('btn-resume');
const btnPauseRestart = document.getElementById('btn-pause-restart');
const btnPauseMenu = document.getElementById('btn-pause-menu');
const btnTitleReload = document.getElementById('btn-title-reload');
const btnPauseReload = document.getElementById('btn-pause-reload');
const btnTrack = document.getElementById('btn-track');
const btnTitleTrack = document.getElementById('btn-title-track');
const btnPauseTrack = document.getElementById('btn-pause-track');
const titleTrackLabel = document.getElementById('title-track-label');
const pauseTrackLabel = document.getElementById('pause-track-label');
const btnRetry = document.getElementById('btn-retry');
const btnGoMenu = document.getElementById('btn-go-menu');
const btnPause = document.getElementById('btn-pause');
const btnMusic = document.getElementById('btn-music');
const btnSfx = document.getElementById('btn-sfx');
const btnMouseMode = document.getElementById('btn-mouse-mode');
const btnPerf = document.getElementById('btn-perf');
const toastEl = document.getElementById('toast');
const perfHudEl = document.getElementById('perf-hud');

let toastTimer = null;
let multPopTimer = null;
let showPerfHud = false;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 2100);
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const tenths = Math.floor((sec * 10) % 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
}

function formatCompact(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

async function boot() {
  let renderer;
  try {
    renderer = await WebGPUHDRRenderer.create(canvasGPU, overlayCanvas, ARENA_W, ARENA_H);
  } catch (err) {
    console.error('WebGPU initialization failed:', err);
    overlayTitle.classList.add('hidden');
    webgpuErrorMsgEl.textContent = `WebGPU is required to run this build (${err?.message || err}).`;
    webgpuErrorEl.classList.remove('hidden');
    return;
  }

  const rendererType = `WebGPU Compute HDR${renderer.hasTimestamps ? ' (TS)' : ''}`;
  const audio = new SynthAudio();
  let game = null;

  const input = new InputController(gameShell, {
    onKeyAction(code) {
      if (!game) return;
      if (code === 'Escape' || code === 'KeyP') {
        if (game.mode === 'playing') game.pause();
        else if (game.mode === 'paused') game.resume();
      } else if (code === 'Space' || code === 'Enter') {
        if (game.mode === 'title' || game.mode === 'gameover') {
          game.startRun();
        }
      } else if (code === 'KeyR') {
        if (game.mode === 'playing' || game.mode === 'paused' || game.mode === 'gameover') {
          game.startRun();
        }
      } else if (code === 'KeyM') {
        toggleMusic();
      } else if (code === 'KeyT') {
        toggleTrack();
      } else if (code === 'KeyN') {
        toggleSfx();
      } else if (code === 'KeyC') {
        toggleMouseMode();
      } else if (code === 'KeyF') {
        togglePerfHud();
      }
    },
    onGamepadConfirm() {
      if (!game) return;
      if (game.mode === 'title' || game.mode === 'gameover') {
        game.startRun();
      } else if (game.mode === 'paused') {
        game.resume();
      }
    },
    onGamepadPause() {
      if (!game) return;
      if (game.mode === 'playing') game.pause();
      else if (game.mode === 'paused') game.resume();
    },
    canStartTouch() {
      return Boolean(game && game.mode === 'playing');
    },
    getJoystickOrigin() {
      if (!touchJoystickEl) return null;
      const rect = touchJoystickEl.getBoundingClientRect();
      return { x: rect.left, y: rect.top };
    },
    onTouchJoystickChange(state) {
      if (!touchJoystickEl || !touchJoystickKnobEl) return;
      if (!state.active) {
        touchJoystickEl.classList.remove('active', 'max');
        touchJoystickKnobEl.style.transform = 'translate3d(0px, 0px, 0px)';
        return;
      }
      touchJoystickEl.classList.add('active');
      touchJoystickEl.classList.toggle('max', state.magnitude >= 0.96);
      touchJoystickKnobEl.style.transform = `translate3d(${state.knobX}px, ${state.knobY}px, 0px)`;
    },
  });

  function setOverlayState(mode) {
    if (mode !== 'playing') {
      input.resetTouch();
    }
    if (touchJoystickEl) {
      touchJoystickEl.classList.toggle('visible', mode === 'playing');
    }
    overlayTitle.classList.toggle('hidden', mode !== 'title');
    overlayPause.classList.toggle('hidden', mode !== 'paused');
    overlayGameover.classList.toggle('hidden', mode !== 'gameover');
    hudEl.classList.toggle('hidden', mode === 'title');
    if (mode === 'title') {
      refreshTitleBest();
    }
  }

  function refreshTitleBest() {
    if (!game || game.highScore <= 0) {
      titleBestBar.classList.add('hidden');
      return;
    }
    titleBestBar.classList.remove('hidden');
    titleBestScore.textContent = game.highScore.toLocaleString();
    const medal = getMedalForScore(game.highScore);
    if (medal) {
      titleBestMedal.textContent = `${medal.name} MEDAL`;
      titleBestMedal.className = `medal-tag ${medal.className}`;
      titleBestMedal.style.display = 'inline-flex';
    } else {
      titleBestMedal.style.display = 'none';
    }
  }

  function renderGameOver(summary, leaderboard) {
    setOverlayState('gameover');
    goRecordBadge.classList.toggle('hidden', !summary.isNewBest);
    goScore.textContent = summary.score.toLocaleString();
    goTime.textContent = formatTime(summary.time);
    goMult.textContent = `×${summary.peakMult.toLocaleString()}`;
    goKills.textContent = summary.kills.toLocaleString();
    goGates.textContent = summary.gates.toString();
    goBlast.textContent = summary.biggestBlast > 0 ? `${summary.biggestBlast}×` : '0';
    goCause.textContent = summary.cause || '—';

    if (summary.medal) {
      goMedal.textContent = `${summary.medal.name} MEDAL`;
      goMedal.className = `go-medal-badge ${summary.medal.className}`;
      goMedal.style.display = 'inline-flex';
    } else {
      goMedal.textContent = 'NO MEDAL YET — REACH 250K FOR BRONZE';
      goMedal.className = 'go-medal-badge';
      goMedal.style.display = 'inline-flex';
      goMedal.style.color = '#8ea4c9';
      goMedal.style.border = '1px solid rgba(142,164,201,0.3)';
      goMedal.style.background = 'transparent';
    }

    if (leaderboard && leaderboard.length > 0) {
      goLeaderboardWrap.classList.remove('hidden');
      goLeaderboard.innerHTML = leaderboard
        .map((entry, idx) => {
          const isCurrent = entry.id === summary.id ? 'current-run' : '';
          return `<li class="${isCurrent}">
            <span class="lb-rank">#${idx + 1}</span>
            <span class="lb-score">${entry.score.toLocaleString()}</span>
            <span class="lb-mult">×${entry.peakMult}</span>
            <span class="lb-time">${formatTime(entry.time)}</span>
          </li>`;
        })
        .join('');
    } else {
      goLeaderboardWrap.classList.add('hidden');
    }
  }

  game = new PacifismGame(renderer, audio, input, {
    onStateChange(mode) {
      setOverlayState(mode);
    },
    onMultiplierPop() {
      hudMultBlock.classList.add('pop');
      if (multPopTimer) clearTimeout(multPopTimer);
      multPopTimer = setTimeout(() => hudMultBlock.classList.remove('pop'), 110);
    },
    onGameOver(summary, leaderboard) {
      renderGameOver(summary, leaderboard);
    },
  });

  refreshTitleBest();

  function syncTrackUI() {
    const meta = audio.getTrackMeta();
    const label = `TRACK: ${meta.label}`;
    if (titleTrackLabel) titleTrackLabel.textContent = label;
    if (pauseTrackLabel) pauseTrackLabel.textContent = label;
    if (btnTrack) {
      btnTrack.title = `Switch Soundtrack (T) — ${meta.label}`;
      btnTrack.classList.toggle('active', meta.id === 'trance');
    }
  }

  function toggleTrack() {
    audio.unlock();
    const meta = audio.toggleTrack();
    syncTrackUI();
    showToast(`TRACK: ${meta.label} (${meta.bpm} BPM)`);
  }

  syncTrackUI();

  function toggleMusic() {
    audio.unlock();
    const next = !audio.musicEnabled;
    audio.setMusicEnabled(next);
    btnMusic.classList.toggle('active', next);
    showToast(next ? `SOUNDTRACK: ${audio.getTrackMeta().label}` : 'SYNTH SOUNDTRACK: OFF');
  }

  function toggleSfx() {
    audio.unlock();
    const next = !audio.sfxEnabled;
    audio.setSfxEnabled(next);
    btnSfx.classList.toggle('active', next);
    showToast(next ? 'SOUND EFFECTS: ON' : 'SOUND EFFECTS: OFF');
  }

  function toggleMouseMode() {
    const next = !input.mouseFollowAlways;
    input.setMouseFollowAlways(next);
    btnMouseMode.classList.toggle('active', next);
    showToast(next ? 'MOUSE FOLLOW STEERING: ON' : 'MOUSE FOLLOW: HOLD CLICK OR WASD');
  }

  let smoothFps = 60;
  let smoothCpuMs = 0.5;
  let perfAccum = 0;

  function renderPerfText() {
    const segs = renderer.lastSegCount || 0;
    const sprs = renderer.lastSpriteCount || 0;
    const gpuStr = renderer.lastGpuFrameMs > 0
      ? ` | GPU ${renderer.lastGpuFrameMs.toFixed(2)} ms`
      : '';
    const errStr = renderer.lastError
      ? `\nERR(${renderer.errorCount}): ${renderer.lastError.slice(0, 140)}`
      : '';
    perfHudEl.textContent =
      `${rendererType} | ${Math.round(smoothFps)} FPS | CPU ${smoothCpuMs.toFixed(2)} ms${gpuStr}\n` +
      `Particles ${game.particleSystem.count}/${MAX_PARTICLES / 1000}K | Segs ${segs} | Enemies ${game.enemies.length}${errStr}`;
  }

  function togglePerfHud() {
    showPerfHud = !showPerfHud;
    perfHudEl.classList.toggle('hidden', !showPerfHud);
    if (btnPerf) btnPerf.classList.toggle('active', showPerfHud);
    if (showPerfHud) {
      perfAccum = 0;
      renderPerfText();
    }
    showToast(showPerfHud ? 'PERF MONITOR: ON (F)' : 'PERF MONITOR: OFF');
  }

  function setStartDifficulty(seconds) {
    game.setDifficultyOffset(seconds);
    if (btnDiffStd) btnDiffStd.classList.toggle('active', seconds === 0);
    if (btnDiff2m) btnDiff2m.classList.toggle('active', seconds >= 120);
    showToast(seconds >= 120 ? 'DIFFICULTY: 2:00 MAYHEM' : 'DIFFICULTY: STANDARD (0:00)');
  }

  async function hardReloadApp(triggerBtn) {
    if (triggerBtn) triggerBtn.disabled = true;
    showToast('REFRESHING TO LATEST VERSION…');
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.unregister()));
      }
    } catch {
      // ignore SW cleanup errors
    }
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    } catch {
      // ignore cache cleanup errors
    }
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(Date.now()));
    window.location.replace(url.toString());
  }

  if (btnDiffStd) btnDiffStd.addEventListener('click', () => setStartDifficulty(0));
  if (btnDiff2m) btnDiff2m.addEventListener('click', () => setStartDifficulty(120));

  btnStart.addEventListener('click', () => game.startRun());
  btnRetry.addEventListener('click', () => game.startRun());
  btnResume.addEventListener('click', () => game.resume());
  btnPauseRestart.addEventListener('click', () => game.startRun());
  btnPauseMenu.addEventListener('click', () => game.returnToTitle());
  if (btnTitleReload) btnTitleReload.addEventListener('click', () => hardReloadApp(btnTitleReload));
  if (btnPauseReload) btnPauseReload.addEventListener('click', () => hardReloadApp(btnPauseReload));
  btnGoMenu.addEventListener('click', () => game.returnToTitle());
  btnPause.addEventListener('click', () => {
    if (game.mode === 'playing') game.pause();
    else if (game.mode === 'paused') game.resume();
  });
  btnMusic.addEventListener('click', toggleMusic);
  if (btnTrack) btnTrack.addEventListener('click', toggleTrack);
  if (btnTitleTrack) btnTitleTrack.addEventListener('click', toggleTrack);
  if (btnPauseTrack) btnPauseTrack.addEventListener('click', toggleTrack);
  btnSfx.addEventListener('click', toggleSfx);
  btnMouseMode.addEventListener('click', toggleMouseMode);
  if (btnPerf) btnPerf.addEventListener('click', togglePerfHud);

  const handleViewportChange = () => {
    renderer.resize();
    input.syncJoystickMetrics();
  };
  let orientTimerA = null;
  let orientTimerB = null;
  const handleOrientationChange = () => {
    handleViewportChange();
    if (orientTimerA) clearTimeout(orientTimerA);
    if (orientTimerB) clearTimeout(orientTimerB);
    orientTimerA = setTimeout(handleViewportChange, 120);
    orientTimerB = setTimeout(handleViewportChange, 320);
  };
  window.addEventListener('resize', handleViewportChange);
  window.addEventListener('orientationchange', handleOrientationChange);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', handleViewportChange);
  }
  input.syncJoystickMetrics();

  let prevScore = -1;
  let prevMult = -1;
  let prevHi = -1;
  let prevTimeTenths = -1;
  let prevKills = -1;
  let prevMedalKey = '';

  function updateHud() {
    if (game.mode === 'title') return;

    const dispScore = game.displayScore;
    if (dispScore !== prevScore) {
      prevScore = dispScore;
      hudScoreEl.textContent = dispScore.toLocaleString();
    }
    const mult = game.multiplier;
    if (mult !== prevMult) {
      prevMult = mult;
      hudMultEl.textContent = `×${mult.toLocaleString()}`;
    }
    const liveHi = game.score > game.highScore ? game.score : game.highScore;
    if (liveHi !== prevHi) {
      prevHi = liveHi;
      hudHiEl.textContent = liveHi.toLocaleString();
    }
    const timeTenths = (game.runTime * 10) | 0;
    if (timeTenths !== prevTimeTenths) {
      prevTimeTenths = timeTenths;
      hudTimeEl.textContent = formatTime(game.runTime);
    }
    const kills = game.kills;
    if (kills !== prevKills) {
      prevKills = kills;
      hudKillsEl.textContent = kills.toLocaleString();
    }
    const nextMedal = getNextMedal(game.score);
    const medalKey = nextMedal ? nextMedal.id : 'master';
    if (medalKey !== prevMedalKey) {
      prevMedalKey = medalKey;
      if (nextMedal) {
        hudMedalDot.style.background = nextMedal.color;
        hudMedalDot.style.color = nextMedal.color;
        hudMedalLabel.textContent = `NEXT: ${nextMedal.name} (${formatCompact(nextMedal.score)})`;
      } else {
        hudMedalDot.style.background = '#58f0ff';
        hudMedalDot.style.color = '#58f0ff';
        hudMedalLabel.textContent = 'PLATINUM MASTER!';
      }
    }
  }

  let lastFrame = performance.now();

  function loop(now) {
    const rawDt = (now - lastFrame) / 1000;
    lastFrame = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    const cpuStart = showPerfHud ? performance.now() : 0;

    input.pollGamepadActions();
    game.update(dt);
    renderer.render(game.getRenderState(), dt);
    updateHud();

    if (showPerfHud) {
      const cpuMs = performance.now() - cpuStart;
      const instFps = rawDt > 0.0001 ? 1 / rawDt : 60;
      smoothFps += (instFps - smoothFps) * 0.1;
      smoothCpuMs += (cpuMs - smoothCpuMs) * 0.1;
      perfAccum += dt;
      if (perfAccum >= 0.25) {
        perfAccum = 0;
        renderPerfText();
      }
    }

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);

  window.__NEON_DRIFT__ = { game, renderer, rendererType, input, audio };
}

boot();
