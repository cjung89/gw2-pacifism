// Upgraded Studio-Grade Procedural Web Audio Synthesizer & Adaptive Soundtrack for GW2 Pacifism
// Features:
//  - 32-Bar (512-step) evolving electronic trance/arcade arrangement at 136 BPM in C minor / Eb major
//  - Procedural stereo hall reverb (ConvolverNode) + tempo-synced dotted-8th stereo ping-pong delay
//  - Real kick-triggered sidechain pumping bus for lush detuned supersaw pads & rolling acid/trance bass
//  - Crystalline stereo arpeggiator, soaring melodic lead hook, breakdown risers & snare fills
//  - Key-matched SFX (C minor / Eb major pentatonic geom chimes & blast chords) that harmonize with the track

const BPM = 136;
const STEP_DUR = 60 / BPM / 4; // ~0.1103s per 16th note

// MIDI note number -> Hz
function midiHz(note) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

// 8-Bar Uplifting Arcade Trance Progression in C minor / Eb major
// Phrase A: Cm9 -> Abmaj7 -> Eb(add9) -> Bb(add9)
// Phrase B: Cm9 -> Abmaj7 -> Fm9 -> G7sus4/G7
const BARS = [
  { root: 36, bass: 36, pad: [60, 63, 67, 70, 74], arp: [60, 63, 67, 70, 72, 74, 75, 79] }, // Cm9
  { root: 32, bass: 32, pad: [56, 60, 63, 67, 72], arp: [56, 60, 63, 67, 68, 72, 75, 79] }, // Abmaj7
  { root: 39, bass: 39, pad: [58, 63, 65, 67, 70], arp: [63, 65, 67, 70, 72, 75, 77, 79] }, // Eb(add9)
  { root: 34, bass: 34, pad: [58, 60, 62, 65, 70], arp: [58, 62, 65, 67, 70, 72, 74, 77] }, // Bb(add9)
  { root: 36, bass: 36, pad: [60, 63, 67, 70, 74], arp: [60, 63, 67, 70, 72, 74, 75, 79] }, // Cm9
  { root: 32, bass: 32, pad: [56, 60, 63, 67, 72], arp: [56, 60, 63, 67, 68, 72, 75, 79] }, // Abmaj7
  { root: 41, bass: 41, pad: [56, 60, 63, 65, 67], arp: [53, 56, 60, 63, 65, 67, 68, 72] }, // Fm9
  { root: 43, bass: 43, pad: [55, 60, 62, 65, 71], arp: [55, 59, 62, 65, 67, 71, 74, 77] }, // G7sus4 -> G7
];

// Soaring 8-bar arcade trance melody (16th-note steps; null = rest, [midi, lengthSteps])
// Key: C minor / Eb major — catchy, uplifting, Geometry Wars 2 vibe
const LEAD_MELODY = (() => {
  const m = new Array(128).fill(null);
  const put = (step, note, len = 3) => { m[step] = [note, len]; };

  // Bar 0 (Cm9)
  put(0, 79, 3); put(3, 75, 3); put(6, 74, 2); put(8, 72, 4); put(12, 74, 2); put(14, 75, 2);
  // Bar 1 (Abmaj7)
  put(16, 79, 4); put(20, 75, 2); put(22, 72, 4); put(26, 70, 3); put(30, 72, 2);
  // Bar 2 (Ebadd9)
  put(32, 75, 3); put(35, 79, 3); put(38, 82, 4); put(42, 79, 3); put(46, 77, 2);
  // Bar 3 (Bbadd9)
  put(48, 74, 6); put(54, 75, 2); put(56, 77, 4); put(60, 75, 2); put(62, 74, 2);

  // Bar 4 (Cm9 - climbs higher!)
  put(64, 79, 3); put(67, 82, 3); put(70, 84, 4); put(74, 82, 3); put(78, 79, 2);
  // Bar 5 (Abmaj7)
  put(80, 84, 4); put(84, 82, 2); put(86, 79, 4); put(90, 75, 3); put(94, 79, 2);
  // Bar 6 (Fm9)
  put(96, 80, 3); put(99, 79, 3); put(102, 77, 3); put(105, 75, 3); put(108, 77, 4);
  // Bar 7 (G7 - dramatic turnaround back to Cm9)
  put(112, 79, 4); put(116, 77, 2); put(118, 74, 4); put(122, 71, 3); put(126, 74, 2);
  return m;
})();

// Ethereal bell counter-melody for the Starlight Breakdown (Bars 16..23)
const BREAKDOWN_BELLS = (() => {
  const b = new Array(128).fill(null);
  const put = (step, note) => { b[step] = note; };
  put(0, 84); put(6, 79); put(12, 82);
  put(16, 79); put(22, 75); put(28, 79);
  put(32, 82); put(38, 79); put(44, 84);
  put(48, 86); put(54, 82); put(60, 79);
  put(64, 84); put(68, 86); put(72, 87); put(76, 84);
  put(80, 82); put(86, 79); put(92, 84);
  put(96, 80); put(102, 77); put(108, 80);
  put(112, 79); put(116, 83); put(120, 86); put(124, 91);
  return b;
})();

export class SynthAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.musicFilter = null;
    this.sidechainBus = null;
    this.drumBus = null;
    this.reverbSend = null;
    this.delaySend = null;
    this.sfxReverbSend = null;
    this.noiseBuffer = null;

    this.sfxEnabled = true;
    this.musicEnabled = true;
    this.paused = false;
    this.intensity = 0;

    // Rate-limiting & melodic streak state
    this.lastCascadeTime = 0;
    this.lastGeomTime = 0;
    this.geomStreak = 0;
    this.lastWaveTime = 0;

    // Music sequencer state (32-bar / 512-step full cycle)
    this.musicPlaying = false;
    this.seqTimer = null;
    this.nextStepTime = 0;
    this.stepIndex = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      // Master warm analog soft-clipper + mastering compressor
      const saturator = this.ctx.createWaveShaper();
      saturator.curve = this.createWarmCurve(0.28);
      saturator.oversample = '2x';

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 16;
      comp.ratio.value = 5.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      this.master = this.ctx.createGain();
      this.master.gain.value = 0.86;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxEnabled ? 0.88 : 0;

      // Music master bus with pause lowpass filter
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.50 : 0;

      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 20000;
      this.musicFilter.Q.value = 0.7;

      // Sidechain pumping bus (bass, pads, supersaw stabs duck cleanly under kick)
      this.sidechainBus = this.ctx.createGain();
      this.sidechainBus.gain.value = 1.0;

      // Punchy dry drum bus (bypasses sidechain)
      this.drumBus = this.ctx.createGain();
      this.drumBus.gain.value = 1.0;

      // Algorithmic Stereo Hall Reverb Send
      const reverb = this.ctx.createConvolver();
      reverb.buffer = this.createHallImpulse(2.15, 2.8);
      const reverbFilter = this.ctx.createBiquadFilter();
      reverbFilter.type = 'highpass';
      reverbFilter.frequency.value = 260;
      const reverbReturn = this.ctx.createGain();
      reverbReturn.gain.value = 0.36;

      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 1.0;
      this.reverbSend.connect(reverb);
      reverb.connect(reverbFilter);
      reverbFilter.connect(reverbReturn);
      reverbReturn.connect(this.musicFilter);

      // Subtle reverb send for SFX (gives chimes & blast chords lush arcade depth)
      this.sfxReverbSend = this.ctx.createGain();
      this.sfxReverbSend.gain.value = 0.24;
      this.sfxReverbSend.connect(reverb);

      // Tempo-Synced Dotted-8th Stereo Ping-Pong Delay
      const dTime = STEP_DUR * 3; // Dotted 8th note (~331ms at 136 BPM)
      const delayL = this.ctx.createDelay(1.0);
      const delayR = this.ctx.createDelay(1.0);
      delayL.delayTime.value = dTime;
      delayR.delayTime.value = dTime;

      const delayFilter = this.ctx.createBiquadFilter();
      delayFilter.type = 'bandpass';
      delayFilter.frequency.value = 1750;
      delayFilter.Q.value = 0.65;

      const fbGain = this.ctx.createGain();
      fbGain.gain.value = 0.36;

      const panL = this.createPanner(-0.78);
      const panR = this.createPanner(0.78);
      const delayReturn = this.ctx.createGain();
      delayReturn.gain.value = 0.34;

      this.delaySend = this.ctx.createGain();
      this.delaySend.gain.value = 1.0;
      this.delaySend.connect(delayFilter);
      delayFilter.connect(delayL);
      delayL.connect(delayR);
      delayR.connect(fbGain);
      fbGain.connect(delayFilter);

      delayL.connect(panL);
      delayR.connect(panR);
      panL.connect(delayReturn);
      panR.connect(delayReturn);
      delayReturn.connect(this.musicFilter);

      // Connect signal graph
      this.sidechainBus.connect(this.musicFilter);
      this.drumBus.connect(this.musicFilter);
      this.musicFilter.connect(this.musicGain);

      this.musicGain.connect(saturator);
      this.sfxGain.connect(saturator);
      saturator.connect(comp);
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  createPanner(panVal) {
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, panVal));
      return p;
    }
    const g = this.ctx.createGain();
    g.gain.value = 1;
    return g;
  }

  createWarmCurve(drive = 0.25) {
    const samples = 256;
    const curve = new Float32Array(samples);
    const k = drive * 3.5;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * (1 + k)) / Math.tanh(1 + k);
    }
    return curve;
  }

  createHallImpulse(seconds = 2.0, decay = 2.6) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      const preDelay = Math.floor(sr * (0.016 + ch * 0.005));
      for (let i = 0; i < len; i++) {
        if (i < preDelay) {
          data[i] = 0;
          continue;
        }
        const t = (i - preDelay) / (len - preDelay);
        const env = Math.pow(1 - t, decay) * Math.min(1, (i - preDelay) / (sr * 0.025));
        const white = Math.random() * 2 - 1;
        // Progressive high-frequency damping so tail is velvety warm
        const damp = 0.28 + 0.55 * (1 - t);
        lp += damp * (white - lp);
        data[i] = lp * env * 0.55;
      }
    }
    return buf;
  }

  createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 1.6;
    const buffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  setSfxEnabled(enabled) {
    this.sfxEnabled = enabled;
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(enabled ? 0.88 : 0, this.ctx.currentTime, 0.03);
    }
  }

  setMusicEnabled(enabled) {
    this.musicEnabled = enabled;
    if (this.musicGain && this.ctx) {
      const target = enabled ? (this.paused ? 0.16 : 0.50) : 0;
      this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.06);
    }
  }

  setPaused(paused) {
    this.paused = paused;
    if (this.musicGain && this.musicFilter && this.ctx) {
      const now = this.ctx.currentTime;
      const gainTarget = !this.musicEnabled ? 0 : (paused ? 0.16 : 0.50);
      const freqTarget = paused ? 380 : 20000;
      this.musicGain.gain.setTargetAtTime(gainTarget, now, 0.08);
      this.musicFilter.frequency.setTargetAtTime(freqTarget, now, 0.08);
    }
  }

  setIntensity(val) {
    this.intensity = Math.max(0, Math.min(1, val));
  }

  // ---------------- KEY-MATCHED SFX (C Minor / Eb Major) ----------------

  playStart() {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    // Sparkling Cm9 ascending fanfare
    const notes = [midiHz(60), midiHz(67), midiHz(70), midiHz(74), midiHz(79)];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.048;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.36);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      if (this.sfxReverbSend) gain.connect(this.sfxReverbSend);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  playGateSpawn() {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiHz(60), now);
    osc.frequency.exponentialRampToValueAtTime(midiHz(72), now + 0.16);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playGateBlast() {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;

    // 1. Deep sub-bass shockwave thump
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(150, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.40);
    subGain.gain.setValueAtTime(0.46, now);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.44);
    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.46);

    // 2. Filtered noise plasma burst
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1850, now);
      filter.frequency.exponentialRampToValueAtTime(240, now + 0.36);
      filter.Q.value = 1.1;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.32, now);
      nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.38);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.sfxGain);
      if (this.sfxReverbSend) nGain.connect(this.sfxReverbSend);
      noise.start(now);
      noise.stop(now + 0.40);
    }

    // 3. Resonant golden energy sweep (tuned to C4 -> C3)
    const ring = this.ctx.createOscillator();
    const rGain = this.ctx.createGain();
    ring.type = 'sawtooth';
    const rFilter = this.ctx.createBiquadFilter();
    rFilter.type = 'lowpass';
    rFilter.frequency.setValueAtTime(2600, now);
    rFilter.frequency.exponentialRampToValueAtTime(300, now + 0.30);

    ring.frequency.setValueAtTime(midiHz(67), now);
    ring.frequency.exponentialRampToValueAtTime(midiHz(48), now + 0.30);
    rGain.gain.setValueAtTime(0.14, now);
    rGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.32);

    ring.connect(rFilter);
    rFilter.connect(rGain);
    rGain.connect(this.sfxGain);
    ring.start(now);
    ring.stop(now + 0.34);
  }

  playEnemyCascade(frameKills, totalBlastKills) {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCascadeTime < 0.032) return;
    this.lastCascadeTime = now;

    // C-minor pentatonic climbing crystalline shatter ticks
    const penta = [60, 63, 65, 67, 70, 72, 75, 77, 79, 82, 84, 87, 91];
    const idx = Math.min(penta.length - 1, Math.floor(totalBlastKills / 3));
    const pitch = midiHz(penta[idx]) * (1 + (Math.random() - 0.5) * 0.02);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.35, now + 0.07);

    const vol = Math.min(0.15, 0.065 + frameKills * 0.014);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  playMegaBlastChord(kills) {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    // Lush Eb major9 / Cm11 chord shimmer harmonized to track
    const chord = kills >= 40
      ? [midiHz(63), midiHz(67), midiHz(70), midiHz(74), midiHz(79)]
      : [midiHz(60), midiHz(67), midiHz(70), midiHz(75)];
    chord.forEach((freq) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.075, now + 0.028);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.52);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      if (this.sfxReverbSend) gain.connect(this.sfxReverbSend);
      osc.start(now);
      osc.stop(now + 0.55);
    });
  }

  playGeomPickup(count) {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastGeomTime > 0.44) {
      this.geomStreak = 0;
    }
    if (now - this.lastGeomTime < 0.028) {
      this.geomStreak = Math.min(18, this.geomStreak + 1);
      return;
    }
    this.lastGeomTime = now;

    // C-minor / Eb-major bright arcade pentatonic chime climb (harmonizes with music!)
    const scale = [72, 74, 75, 79, 82, 84, 86, 87, 91, 94];
    const note = midiHz(scale[this.geomStreak % scale.length]);
    this.geomStreak = Math.min(18, this.geomStreak + Math.min(2, count));

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(note, now);
    osc.frequency.exponentialRampToValueAtTime(note * 1.035, now + 0.075);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.10, now + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.115);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    if (this.sfxReverbSend) gain.connect(this.sfxReverbSend);
    osc.start(now);
    osc.stop(now + 0.125);
  }

  playWaveSpawn() {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastWaveTime < 0.35) return;
    this.lastWaveTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiHz(75), now);
    osc.frequency.exponentialRampToValueAtTime(midiHz(60), now + 0.18);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.042, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.2);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  playPlayerDeath() {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.85);

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.88);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.92);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.95);

    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const nFilter = this.ctx.createBiquadFilter();
      nFilter.type = 'lowpass';
      nFilter.frequency.setValueAtTime(3200, now);
      nFilter.frequency.exponentialRampToValueAtTime(180, now + 0.72);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.38, now);
      nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.75);
      noise.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(this.sfxGain);
      if (this.sfxReverbSend) nGain.connect(this.sfxReverbSend);
      noise.start(now);
      noise.stop(now + 0.78);
    }
  }

  playMilestone() {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    const notes = [midiHz(72), midiHz(75), midiHz(79), midiHz(82), midiHz(84), midiHz(91)];
    notes.forEach((f, i) => {
      const t = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.36);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      if (this.sfxReverbSend) gain.connect(this.sfxReverbSend);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  // ---------------- STUDIO PROCEDURAL SOUNDTRACK (32-BAR TRANCE/ELECTRO) ----------------

  startMusic() {
    if (!this.ctx || this.musicPlaying) return;
    this.musicPlaying = true;
    this.paused = false;
    this.stepIndex = 0;
    const now = this.ctx.currentTime;
    this.nextStepTime = now + 0.06;
    if (this.musicGain) {
      this.musicGain.gain.setTargetAtTime(this.musicEnabled ? 0.50 : 0, now, 0.08);
    }
    if (this.musicFilter) {
      this.musicFilter.frequency.setTargetAtTime(20000, now, 0.08);
    }
    this.seqTimer = window.setInterval(() => this.scheduleMusicSteps(), 25);
  }

  stopMusic() {
    this.musicPlaying = false;
    if (this.seqTimer !== null) {
      window.clearInterval(this.seqTimer);
      this.seqTimer = null;
    }
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

  scheduleMusicSteps() {
    if (!this.ctx || !this.musicPlaying) return;
    // Guard against background-tab timer throttling causing a burst of stacked notes
    if (this.nextStepTime < this.ctx.currentTime - 0.25) {
      this.nextStepTime = this.ctx.currentTime + 0.04;
    }
    while (this.nextStepTime < this.ctx.currentTime + 0.14) {
      if (this.musicEnabled) {
        this.triggerMusicStep(this.stepIndex, this.nextStepTime, STEP_DUR);
      }
      this.nextStepTime += STEP_DUR;
      this.stepIndex = (this.stepIndex + 1) % 512; // 32 bars x 16 steps
    }
  }

  // Sidechain pump on kick hit
  triggerSidechain(t, depth = 0.30) {
    const g = this.sidechainBus.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(1.0, t);
    g.linearRampToValueAtTime(depth, t + 0.012);
    g.exponentialRampToValueAtTime(1.0, t + STEP_DUR * 3.1);
  }

  // 1. Punchy Layered Arcade Trance Kick
  playKick(t, soft = false) {
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(soft ? 115 : 158, t);
    sub.frequency.exponentialRampToValueAtTime(43, t + 0.065);
    sub.frequency.exponentialRampToValueAtTime(36, t + 0.18);

    const amp = soft ? 0.28 : 0.48;
    subGain.gain.setValueAtTime(0.001, t);
    subGain.gain.linearRampToValueAtTime(amp, t + 0.003);
    subGain.gain.exponentialRampToValueAtTime(0.0008, t + (soft ? 0.14 : 0.21));

    sub.connect(subGain);
    subGain.connect(this.drumBus);
    sub.start(t);
    sub.stop(t + 0.23);

    // Tight transient beater click
    if (!soft) {
      const click = this.ctx.createOscillator();
      const cGain = this.ctx.createGain();
      click.type = 'triangle';
      click.frequency.setValueAtTime(1650, t);
      click.frequency.exponentialRampToValueAtTime(180, t + 0.016);
      cGain.gain.setValueAtTime(0.18, t);
      cGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.02);
      click.connect(cGain);
      cGain.connect(this.drumBus);
      click.start(t);
      click.stop(t + 0.024);
    }

    this.triggerSidechain(t, soft ? 0.62 : 0.28);
  }

  // 2. Layered Stereo Electro Clap / Snare
  playSnareClap(t, vel = 1.0, fill = false) {
    // Punchy snare body
    const body = this.ctx.createOscillator();
    const bGain = this.ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(fill ? 245 : 215, t);
    body.frequency.exponentialRampToValueAtTime(118, t + 0.075);
    bGain.gain.setValueAtTime(0.16 * vel, t);
    bGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.095);
    body.connect(bGain);
    bGain.connect(this.drumBus);
    body.start(t);
    body.stop(t + 0.105);

    if (!this.noiseBuffer) return;

    // 2 micro-staggered stereo noise clap transients
    const offsets = fill ? [0] : [0, 0.011];
    for (let i = 0; i < offsets.length; i++) {
      const st = t + offsets[i];
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = i === 0 ? 1550 : 2150;
      bp.Q.value = 1.1;

      const ng = this.ctx.createGain();
      const dur = fill ? 0.075 : 0.145;
      ng.gain.setValueAtTime((i === 0 ? 0.19 : 0.14) * vel, st);
      ng.gain.exponentialRampToValueAtTime(0.0008, st + dur);

      const pan = this.createPanner(i === 0 ? -0.18 : 0.18);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(pan);
      pan.connect(this.drumBus);
      if (!fill) ng.connect(this.reverbSend);
      n.start(st, Math.random() * 0.4, dur + 0.02);
    }
  }

  // 3. Crisp Stereo Hi-Hat / 16th Shaker
  playHat(t, open = false, vel = 0.7, panVal = 0) {
    if (!this.noiseBuffer) return;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = open ? 6800 : 8600;

    const g = this.ctx.createGain();
    const dur = open ? 0.15 : 0.036;
    g.gain.setValueAtTime(0.0008, t);
    g.gain.linearRampToValueAtTime((open ? 0.11 : 0.075) * vel, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0006, t + dur);

    const pan = this.createPanner(panVal);
    n.connect(hp);
    hp.connect(g);
    g.connect(pan);
    pan.connect(this.drumBus);
    if (open) g.connect(this.reverbSend);
    n.start(t, Math.random() * 0.5, dur + 0.015);
  }

  // 4. Rolling Analog Trance Bass (Dual Detuned Saw + Sub Sine)
  playBass(t, midiNote, dur, cutoffBoost = 0, vel = 1.0) {
    const freq = midiHz(midiNote);

    const saw1 = this.ctx.createOscillator();
    const saw2 = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    saw1.type = 'sawtooth';
    saw2.type = 'sawtooth';
    sub.type = 'sine';

    saw1.frequency.setValueAtTime(freq, t);
    saw2.frequency.setValueAtTime(freq * 1.0045, t); // warm analog chorus detune
    sub.frequency.setValueAtTime(freq, t);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3.2;
    const peakCut = Math.min(4800, 620 + this.intensity * 950 + cutoffBoost);
    filter.frequency.setValueAtTime(peakCut, t);
    filter.frequency.exponentialRampToValueAtTime(165, t + dur * 0.92);

    const sawGain = this.ctx.createGain();
    sawGain.gain.setValueAtTime(0.001, t);
    sawGain.gain.linearRampToValueAtTime(0.145 * vel, t + 0.006);
    sawGain.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.001, t);
    subGain.gain.linearRampToValueAtTime(0.14 * vel, t + 0.005);
    subGain.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    saw1.connect(filter);
    saw2.connect(filter);
    filter.connect(sawGain);
    sawGain.connect(this.sidechainBus);

    sub.connect(subGain);
    subGain.connect(this.sidechainBus);

    saw1.start(t); saw2.start(t); sub.start(t);
    const end = t + dur + 0.015;
    saw1.stop(end); saw2.stop(end); sub.stop(end);
  }

  // 5. Crystalline Stereo GW2 Arpeggiator Pluck (feeds Ping-Pong Delay + Hall Reverb!)
  playArpPluck(t, midiNote, dur, panVal = 0, vel = 1.0) {
    const freq = midiHz(midiNote);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq * 2.002, t); // crystalline octave shimmer

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.4;
    const bright = 2000 + this.intensity * 3200;
    filter.frequency.setValueAtTime(bright, t);
    filter.frequency.exponentialRampToValueAtTime(480, t + dur * 1.15);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0008, t);
    gain.gain.linearRampToValueAtTime(0.068 * vel, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0006, t + dur * 1.25);

    const pan = this.createPanner(panVal);
    const mix2 = this.ctx.createGain();
    mix2.gain.value = 0.42 + this.intensity * 0.25;

    osc1.connect(filter);
    osc2.connect(mix2);
    mix2.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    pan.connect(this.sidechainBus);
    pan.connect(this.delaySend);
    pan.connect(this.reverbSend);

    osc1.start(t); osc2.start(t);
    const end = t + dur * 1.32;
    osc1.stop(end); osc2.stop(end);
  }

  // 6. Lush Detuned Stereo Supersaw Pad / Chord Swell
  playPadChord(t, midiNotes, dur, vel = 1.0, filterPeak = 2200) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(520, t);
    filter.frequency.linearRampToValueAtTime(filterPeak + this.intensity * 1100, t + dur * 0.45);
    filter.frequency.exponentialRampToValueAtTime(680, t + dur);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0008, t);
    env.gain.linearRampToValueAtTime(0.036 * vel, t + Math.min(0.28, dur * 0.25));
    env.gain.setValueAtTime(0.034 * vel, t + dur * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0006, t + dur);

    filter.connect(env);
    env.connect(this.sidechainBus);
    env.connect(this.reverbSend);

    // 2 detuned stereo saw voices per chord tone
    const detunes = [-9, 9];
    const pans = [-0.55, 0.55];
    for (let i = 0; i < midiNotes.length; i++) {
      const f = midiHz(midiNotes[i]);
      for (let d = 0; d < 2; d++) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, t);
        osc.detune.setValueAtTime(detunes[d], t);
        const pan = this.createPanner(pans[d] * (i % 2 === 0 ? 1 : -0.7));
        osc.connect(pan);
        pan.connect(filter);
        osc.start(t);
        osc.stop(t + dur + 0.03);
      }
    }
  }

  // 7. Punchy Trance Supersaw Chord Stab (for Peak Overdrive section!)
  playChordStab(t, midiNotes, dur, vel = 1.0) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.8;
    filter.frequency.setValueAtTime(3400 + this.intensity * 1600, t);
    filter.frequency.exponentialRampToValueAtTime(620, t + dur);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0008, t);
    env.gain.linearRampToValueAtTime(0.042 * vel, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0006, t + dur);

    filter.connect(env);
    env.connect(this.sidechainBus);
    env.connect(this.delaySend);
    env.connect(this.reverbSend);

    for (let i = 0; i < midiNotes.length; i++) {
      const f = midiHz(midiNotes[i]);
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      osc.detune.setValueAtTime((i % 2 === 0 ? -8 : 8), t);
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  // 8. Soaring Melodic Arcade Synth Lead (dual detuned supersaw + square sub + vibrato)
  playLeadNote(t, midiNote, dur, addOctave = false, vel = 1.0) {
    const freq = midiHz(midiNote);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const osc3 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc3.type = addOctave ? 'triangle' : 'square';

    osc1.frequency.setValueAtTime(freq, t);
    osc2.frequency.setValueAtTime(freq, t);
    osc1.detune.setValueAtTime(-11, t);
    osc2.detune.setValueAtTime(11, t);
    osc3.frequency.setValueAtTime(addOctave ? freq * 2 : freq * 0.5, t);

    // Gentle expressive vibrato LFO
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 5.6;
    lfoGain.gain.setValueAtTime(0, t);
    lfoGain.gain.linearRampToValueAtTime(7.5, t + Math.min(0.18, dur * 0.6));
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.detune);
    lfoGain.connect(osc2.detune);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.0;
    filter.frequency.setValueAtTime(4200 + this.intensity * 1800, t);
    filter.frequency.exponentialRampToValueAtTime(1400, t + dur);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0008, t);
    env.gain.linearRampToValueAtTime(0.068 * vel, t + 0.014);
    env.gain.setValueAtTime(0.056 * vel, t + dur * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0006, t + dur + 0.06);

    const subMix = this.ctx.createGain();
    subMix.gain.value = addOctave ? 0.36 : 0.22;

    const pan1 = this.createPanner(-0.28);
    const pan2 = this.createPanner(0.28);

    osc1.connect(pan1); pan1.connect(filter);
    osc2.connect(pan2); pan2.connect(filter);
    osc3.connect(subMix); subMix.connect(filter);

    filter.connect(env);
    env.connect(this.sidechainBus);
    env.connect(this.delaySend);
    env.connect(this.reverbSend);

    osc1.start(t); osc2.start(t); osc3.start(t); lfo.start(t);
    const end = t + dur + 0.08;
    osc1.stop(end); osc2.stop(end); osc3.stop(end); lfo.stop(end);
  }

  // 9. Glassy Starlight Bell Pluck (for Breakdown)
  playBell(t, midiNote, vel = 0.85) {
    const f = midiHz(midiNote);
    const osc = this.ctx.createOscillator();
    const over = this.ctx.createOscillator();
    osc.type = 'sine';
    over.type = 'triangle';
    osc.frequency.setValueAtTime(f, t);
    over.frequency.setValueAtTime(f * 3.0, t);

    const g1 = this.ctx.createGain();
    const g2 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.0008, t);
    g1.gain.linearRampToValueAtTime(0.085 * vel, t + 0.005);
    g1.gain.exponentialRampToValueAtTime(0.0005, t + 0.75);

    g2.gain.setValueAtTime(0.0008, t);
    g2.gain.linearRampToValueAtTime(0.024 * vel, t + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0005, t + 0.24);

    const pan = this.createPanner((Math.random() - 0.5) * 0.7);
    osc.connect(g1); over.connect(g2);
    g1.connect(pan); g2.connect(pan);
    pan.connect(this.sidechainBus);
    pan.connect(this.delaySend);
    pan.connect(this.reverbSend);

    osc.start(t); over.start(t);
    osc.stop(t + 0.78); over.stop(t + 0.26);
  }

  // 10. Filtered Noise Riser Sweep (for Build-ups into drops)
  playRiser(t, dur) {
    if (!this.noiseBuffer) return;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    n.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.5;
    bp.frequency.setValueAtTime(280, t);
    bp.frequency.exponentialRampToValueAtTime(5800, t + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.14, t + dur * 0.92);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);

    n.connect(bp);
    bp.connect(g);
    g.connect(this.drumBus);
    g.connect(this.reverbSend);
    n.start(t);
    n.stop(t + dur + 0.04);
  }

  // ---------------- 32-BAR SEQUENCER ENGINE ----------------

  triggerMusicStep(step, t, dur) {
    const totalBar = Math.floor(step / 16); // 0..31
    const section = Math.floor(totalBar / 8); // 0=Ignition, 1=Anthem, 2=Breakdown/Build, 3=Supernova
    const barInSec = totalBar % 8; // 0..7
    const stepInSec = step % 128; // 0..127
    const beatStep = step % 16; // 0..15

    const chord = BARS[barInSec];
    const inBreakdown = section === 2;
    const inBuild = inBreakdown && barInSec >= 4;
    const inQuietBreak = inBreakdown && barInSec < 4;

    // --- A. KICK DRUM ---
    if (!inQuietBreak) {
      if (inBuild) {
        // Accelerating build-up kick: half-time -> 4-on-floor -> 8ths on last bar
        if (barInSec === 4 || barInSec === 5) {
          if (beatStep % 4 === 0) this.playKick(t, true);
        } else if (barInSec === 6) {
          if (beatStep % 4 === 0) this.playKick(t, false);
        } else {
          // Bar 23: dramatic 8th-note kick drop build + silence on last 2 steps!
          if (beatStep < 12 && beatStep % 2 === 0) this.playKick(t, false);
        }
      } else {
        if (beatStep % 4 === 0) this.playKick(t, false);
      }
    } else if (this.intensity > 0.65 && beatStep % 8 === 0) {
      // Keep subtle pulse if player is deep in 2:00 mayhem during breakdown
      this.playKick(t, true);
    }

    // --- B. SNARE / CLAP & FILLS ---
    if (section === 1 || section === 3 || (section === 0 && barInSec >= 4)) {
      if (beatStep === 4 || beatStep === 12) {
        this.playSnareClap(t, section === 3 ? 1.05 : 0.88, false);
      }
      // End-of-section turnaround snare fill
      if (barInSec === 7 && (beatStep === 13 || beatStep === 14 || beatStep === 15)) {
        this.playSnareClap(t, 0.65 + (beatStep - 13) * 0.16, true);
      }
    } else if (inBuild) {
      // Iconic trance build-up snare roll!
      if (barInSec === 4 && (beatStep === 4 || beatStep === 12)) {
        this.playSnareClap(t, 0.72, true);
      } else if (barInSec === 5 && beatStep % 4 === 0) {
        this.playSnareClap(t, 0.78, true);
      } else if (barInSec === 6 && beatStep % 2 === 0) {
        this.playSnareClap(t, 0.68 + (beatStep / 16) * 0.25, true);
      } else if (barInSec === 7 && beatStep < 14) {
        this.playSnareClap(t, 0.62 + (beatStep / 14) * 0.45, true);
      }
    }

    // --- C. NOISE RISER INTO DROPS ---
    if (section === 2 && barInSec === 4 && beatStep === 0) {
      this.playRiser(t, dur * 60); // 4-bar epic sweep into Supernova Overdrive!
    } else if (section === 0 && barInSec === 7 && beatStep === 0) {
      this.playRiser(t, dur * 16); // 1-bar lift into Hyperspace Anthem
    }

    // --- D. STEREO HI-HATS & 16TH SHAKER ---
    if (!inQuietBreak) {
      if (beatStep % 4 === 2) {
        const open = section === 1 || section === 3;
        this.playHat(t, open, 0.78 + this.intensity * 0.22, 0.22);
      } else if (beatStep % 2 === 1 && (section !== 0 || this.intensity > 0.25)) {
        const vel = (section === 3 ? 0.58 : 0.40) + this.intensity * 0.22;
        this.playHat(t, false, vel, (beatStep % 4 === 1) ? -0.35 : 0.35);
      }
    }

    // --- E. ROLLING ANALOG TRANCE BASSLINE ---
    if (!inQuietBreak) {
      // Classic driving trance rolling pattern: offbeat punch + 16th gallop
      // Steps: 0(sub), 2(oct), 3(root), 6(oct), 7(root), 8(sub), 10(oct), 11(root), 14(oct), 15(oct)
      const isPeak = section === 3 || this.intensity > 0.55;
      const pattern = isPeak
        ? [0, -1, 12, 0, -1, 0, 12, 0, 0, -1, 12, 0, -1, 0, 12, 7]
        : [0, -1, 12, -1, -1, 0, 12, -1, 0, -1, 12, -1, -1, 0, 12, 0];
      const semi = pattern[beatStep];
      if (semi >= 0 && !(inBuild && barInSec === 7 && beatStep >= 12)) {
        const boost = (inBuild ? (barInSec - 3) * 380 : 0) + (section === 3 ? 420 : 0);
        this.playBass(t, chord.bass + semi, dur * (isPeak ? 1.05 : 1.45), boost, section === 3 ? 1.08 : 0.94);
      }
    }

    // --- F. LUSH DETUNED SUPERSAW PADS (Every Bar on Beat 0) ---
    if (beatStep === 0) {
      if (inBreakdown) {
        const sweep = inBuild ? 1800 + (barInSec - 3) * 650 : 2100;
        this.playPadChord(t, chord.pad, dur * 15.8, 1.25, sweep);
      } else if (section === 0 || section === 1) {
        this.playPadChord(t, chord.pad, dur * 15.8, 0.92, 1850);
      } else if (section === 3) {
        this.playPadChord(t, chord.pad, dur * 15.8, 1.05, 2800);
      }
    }

    // --- G. SYNCOPATED TRANCE SUPERSAW STABS (Section 3 Peak Climax) ---
    if (section === 3 && (beatStep === 0 || beatStep === 3 || beatStep === 6 || beatStep === 10 || beatStep === 14)) {
      this.playChordStab(t, chord.pad.slice(1), dur * 1.9, 0.85 + this.intensity * 0.25);
    }

    // --- H. CRYSTALLINE STEREO 16TH-NOTE ARPEGGIATOR ---
    const arpIdxSeq = section === 3
      ? [0, 2, 4, 7, 5, 3, 6, 4, 1, 3, 5, 7, 6, 4, 2, 5]
      : [0, 1, 2, 4, 3, 2, 5, 4, 0, 2, 3, 6, 5, 4, 7, 5];
    const arpNote = chord.arp[arpIdxSeq[beatStep]];
    const arpPan = Math.sin(step * 0.42) * 0.62;
    const arpVel = inQuietBreak ? 0.65 : (section === 3 ? 1.05 : 0.85);
    // Slight breathing rest on beat 0 during Anthem so lead cuts cleanly
    if (!(section === 1 && beatStep === 0 && LEAD_MELODY[stepInSec])) {
      this.playArpPluck(t, arpNote, dur * 0.95, arpPan, arpVel);
    }

    // --- I. SOARING MELODIC LEAD HOOK (Section 1 Anthem & Section 3 Supernova) ---
    if (section === 1 || section === 3) {
      const ev = LEAD_MELODY[stepInSec];
      if (ev) {
        const [note, lenSteps] = ev;
        const addOctave = section === 3 || this.intensity > 0.7;
        this.playLeadNote(t, note, dur * lenSteps * 0.94, addOctave, section === 3 ? 1.05 : 0.92);
      }
    }

    // --- J. ETHEREAL STARLIGHT BELLS (Section 2 Breakdown) ---
    if (inBreakdown) {
      const bellNote = BREAKDOWN_BELLS[stepInSec];
      if (bellNote) {
        this.playBell(t, bellNote, inBuild ? 0.95 : 0.80);
      }
    }
  }
}
