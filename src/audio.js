// Upgraded Studio-Grade Procedural Web Audio Synthesizer & Adaptive Soundtrack for Neon Drift
// Includes two switchable soundtracks with automatic key-matched SFX:
//  - 'synth':  16-Bar (256-step) 88 BPM C-major indietronica arrangement (default)
//  - 'trance': 32-Bar (512-step) 136 BPM C-minor / Eb-major arcade trance arrangement (original)

const TRACK_STORAGE_KEY = 'neon_drift_track_v1';
const TRACKS = {
  synth:  { id: 'synth',  label: 'INDIE SYNTH',   bpm: 88,  stepDur: 60 / 88 / 4,  cycleSteps: 256 },
  trance: { id: 'trance', label: 'ARCADE TRANCE', bpm: 136, stepDur: 60 / 136 / 4, cycleSteps: 512 },
};

// MIDI note number -> Hz
function midiHz(note) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

// Original 8-Bar Uplifting Arcade Trance Progression in C minor / Eb major
const TRANCE_BARS = [
  { root: 36, bass: 36, pad: [60, 63, 67, 70, 74], arp: [60, 63, 67, 70, 72, 74, 75, 79] }, // Cm9
  { root: 32, bass: 32, pad: [56, 60, 63, 67, 72], arp: [56, 60, 63, 67, 68, 72, 75, 79] }, // Abmaj7
  { root: 39, bass: 39, pad: [58, 63, 65, 67, 70], arp: [63, 65, 67, 70, 72, 75, 77, 79] }, // Eb(add9)
  { root: 34, bass: 34, pad: [58, 60, 62, 65, 70], arp: [58, 62, 65, 67, 70, 72, 74, 77] }, // Bb(add9)
  { root: 36, bass: 36, pad: [60, 63, 67, 70, 74], arp: [60, 63, 67, 70, 72, 74, 75, 79] }, // Cm9
  { root: 32, bass: 32, pad: [56, 60, 63, 67, 72], arp: [56, 60, 63, 67, 68, 72, 75, 79] }, // Abmaj7
  { root: 41, bass: 41, pad: [56, 60, 63, 65, 67], arp: [53, 56, 60, 63, 65, 67, 68, 72] }, // Fm9
  { root: 43, bass: 43, pad: [55, 60, 62, 65, 71], arp: [55, 59, 62, 65, 67, 71, 74, 77] }, // G7sus4 -> G7
];

const TRANCE_LEAD_MELODY = (() => {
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

const TRANCE_BREAKDOWN_BELLS = (() => {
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

// Harmony pads for the 16-bar C-major arrangement (C | Em Am | C | Em Am | C | Em Am | F | G Em | ...)
const CHORDS = {
  C:  { pad: [60, 64, 67, 72], arp: [60, 64, 67, 72, 76, 79] },
  Em: { pad: [59, 64, 67, 71], arp: [59, 64, 67, 71, 76, 79] },
  Am: { pad: [57, 60, 64, 69], arp: [57, 60, 64, 69, 72, 76] },
  F:  { pad: [57, 60, 65, 69], arp: [57, 60, 65, 69, 72, 77] },
  G:  { pad: [55, 59, 62, 67], arp: [55, 59, 62, 67, 71, 74] },
};

// Syncopated 3+3+3+3+4 rhythm from Bars 1, 3, 5, 7 (steps 0..15)
const MOTIF_C_SINGLE = [
  [0, [79]], [1, [76]], [3, [79]], [4, [76]],
  [6, [79]], [7, [76]], [9, [79]], [10, [76]],
  [12, [79]], [14, [76]],
];

// Bar 2 & 4 (Em -> Am) with the signature 32nd-note ascending run into beat 2.5
const MOTIF_EM_AM_SINGLE = [
  [0, [76]], [1, [83]], [3, [76]],
  [4, [79]], [4.5, [81]], [5, [83]], [5.5, [84]], // rapid 32nd-note upward flourish
  [6, [83]],
  [8, [76]], [9, [72]], [11, [72]],
];

// Cello staccato counter-rhythm in Bars 1 & 3 (Treble clef E4 pulse)
const CELLO_INTRO_C = [0, 1, 3, 4, 6, 7, 9, 10, 12, 14];
// Cello staccato counter-rhythm in Bars 2 & 4 (Em: E4/B3 -> Am: C4/A3)
const CELLO_INTRO_EM_AM = [
  [0, 64], [1, 59], [3, 59], [6, 59], [8, 60], [9, 57], [11, 57],
];

// Double-stop synth chords for Bars 5..8 (and Climax Bars 12..15)
const MOTIF_C_CHORD = [
  [0, [72, 79]], [1, [72, 76]], [3, [72, 79]], [4, [72, 76]],
  [6, [72, 79]], [7, [72, 76]], [9, [72, 79]], [10, [72, 76]],
  [12, [72, 79]], [14, [72, 76]],
];

const MOTIF_EM_AM_CHORD = [
  [0, [71, 76]], [1, [76, 83]], [3, [71, 76]], [4, [76, 83]],
  [6, [71, 79]], [8, [72, 76]], [9, [69, 72]], [11, [69, 72]],
];

const MOTIF_F_CHORD = [
  [0, [69, 77]], [1, [69, 76]], [3, [69, 77]], [4, [69, 76]],
  [6, [69, 77]], [7, [69, 76]], [9, [69, 77]], [10, [69, 76]],
  [12, [69, 77]], [14, [69, 76]],
];

const MOTIF_G_EM_CHORD = [
  [0, [71, 79]], [1, [74, 83]], [3, [71, 79]], [4, [74, 83]],
  [6, [71, 79]], [8, [71, 76]], [9, [67, 71]], [11, [67, 71]],
];

// Bars 9..12 (4-bar verse/hook section, 64 steps) — Violin lead melody
// [midi, lengthInSteps]
const VERSE_MELODY = (() => {
  const m = new Array(64).fill(null);
  const put = (step, note, len = 2) => { m[step] = [note, len]; };

  // Bar 9 (C): rest(8th), G4, G4, E4, A4, G4, G4-E4-A4-G4(tied)
  put(2, 67, 2); put(4, 67, 2); put(6, 64, 2);
  put(8, 69, 2); put(10, 67, 2);
  put(12, 67, 1); put(13, 64, 1); put(14, 69, 1); put(15, 67, 2);

  // Bar 10 (Em -> Am)
  put(17, 67, 1); put(18, 67, 2);
  put(20, 67, 2); put(22, 67, 1); put(23, 64, 1);
  put(24, 69, 1); put(25, 67, 1); put(26, 67, 2);
  put(28, 67, 1); put(29, 67, 1); put(30, 67, 1); put(31, 67, 2);

  // Bar 11 (F): syncopated 16th-note melody
  put(33, 69, 1); put(34, 67, 1); put(35, 65, 2);
  put(37, 65, 2); put(39, 65, 1);
  put(40, 69, 1); put(41, 67, 1); put(42, 65, 2);
  put(44, 67, 1); put(45, 65, 1); put(46, 65, 2);

  // Bar 12 (G -> Em turnaround back into the loop)
  put(48, 67, 2); put(50, 71, 2); put(52, 74, 2); put(54, 71, 2);
  put(56, 71, 2); put(58, 67, 2); put(60, 64, 4);
  return m;
})();

// Pumping octave-jumping 16th-note bass rhythm from Bars 9..11 (and Bar 12 turnaround)
// Pattern per 8 steps: [low, rest, high, low, low, low, high, rest]
const PUMP_OFFSETS = [0, -1, 1, 0, 0, 0, 1, -1];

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
    this.delayL = null;
    this.delayR = null;
    this.sfxReverbSend = null;
    this.noiseBuffer = null;

    this.sfxEnabled = true;
    this.musicEnabled = true;
    this.paused = false;
    this.intensity = 0;

    // Active soundtrack ('synth' = 88 BPM C major, 'trance' = 136 BPM C minor / Eb major)
    this.trackId = 'synth';
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(TRACK_STORAGE_KEY) : null;
      if (saved && TRACKS[saved]) this.trackId = saved;
    } catch {
      // ignore storage errors
    }

    // Rate-limiting & melodic streak state
    this.lastCascadeTime = 0;
    this.lastGeomTime = 0;
    this.geomStreak = 0;
    this.lastWaveTime = 0;

    // Music sequencer state
    this.musicPlaying = false;
    this.seqTimer = null;
    this.nextStepTime = 0;
    this.stepIndex = 0;
  }

  getTrackMeta() {
    return TRACKS[this.trackId] || TRACKS.synth;
  }

  getStepDur() {
    return this.getTrackMeta().stepDur;
  }

  setTrack(trackId) {
    if (!TRACKS[trackId]) return this.getTrackMeta();
    this.trackId = trackId;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(TRACK_STORAGE_KEY, trackId);
    } catch {
      // ignore storage errors
    }
    const meta = this.getTrackMeta();
    this.stepIndex = 0;
    if (this.ctx) {
      const dTime = meta.stepDur * 3;
      if (this.delayL) this.delayL.delayTime.setTargetAtTime(dTime, this.ctx.currentTime, 0.04);
      if (this.delayR) this.delayR.delayTime.setTargetAtTime(dTime, this.ctx.currentTime, 0.04);
      if (this.musicPlaying) {
        this.nextStepTime = this.ctx.currentTime + 0.05;
      }
    }
    return meta;
  }

  toggleTrack() {
    return this.setTrack(this.trackId === 'synth' ? 'trance' : 'synth');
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
      const dTime = this.getStepDur() * 3;
      const delayL = this.ctx.createDelay(1.0);
      const delayR = this.ctx.createDelay(1.0);
      delayL.delayTime.value = dTime;
      delayR.delayTime.value = dTime;
      this.delayL = delayL;
      this.delayR = delayR;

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

  // ---------------- KEY-MATCHED SFX (Matches Active Track Key) ----------------

  playStart() {
    if (!this.ctx || !this.sfxEnabled) return;
    const now = this.ctx.currentTime;
    const notes = this.trackId === 'trance'
      ? [midiHz(60), midiHz(67), midiHz(70), midiHz(74), midiHz(79)]
      : [midiHz(60), midiHz(64), midiHz(67), midiHz(71), midiHz(76)];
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

    // 3. Resonant golden energy sweep (tuned to G4 -> C3)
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

    const penta = this.trackId === 'trance'
      ? [60, 63, 65, 67, 70, 72, 75, 77, 79, 82, 84, 87, 91]
      : [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86, 88];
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
    const chord = this.trackId === 'trance'
      ? (kills >= 40
        ? [midiHz(63), midiHz(67), midiHz(70), midiHz(74), midiHz(79)]
        : [midiHz(60), midiHz(67), midiHz(70), midiHz(75)])
      : (kills >= 40
        ? [midiHz(60), midiHz(64), midiHz(67), midiHz(71), midiHz(74)]
        : [midiHz(60), midiHz(64), midiHz(67), midiHz(72)]);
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

    const scale = this.trackId === 'trance'
      ? [72, 74, 75, 79, 82, 84, 86, 87, 91, 94]
      : [72, 74, 76, 79, 81, 84, 86, 88, 91, 93];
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
    osc.frequency.setValueAtTime(midiHz(this.trackId === 'trance' ? 75 : 76), now);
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
    const notes = this.trackId === 'trance'
      ? [midiHz(72), midiHz(75), midiHz(79), midiHz(82), midiHz(84), midiHz(91)]
      : [midiHz(72), midiHz(76), midiHz(79), midiHz(81), midiHz(84), midiHz(91)];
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

  // ---------------- DUAL SOUNDTRACK SEQUENCER ----------------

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
      const meta = this.getTrackMeta();
      if (this.musicEnabled) {
        this.triggerMusicStep(this.stepIndex, this.nextStepTime, meta.stepDur);
      }
      this.nextStepTime += meta.stepDur;
      this.stepIndex = (this.stepIndex + 1) % meta.cycleSteps;
    }
  }

  // Sidechain pump on kick hit
  triggerSidechain(t, depth = 0.30) {
    const g = this.sidechainBus.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(1.0, t);
    g.linearRampToValueAtTime(depth, t + 0.012);
    g.exponentialRampToValueAtTime(1.0, t + this.getStepDur() * 3.1);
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

  // ---------------- 16-BAR C-MAJOR SYNTH SEQUENCER ENGINE ----------------

  playMotifEvents(events, beatStep, t, dur, vel = 0.95, isChord = false) {
    for (let i = 0; i < events.length; i++) {
      const [evStep, notes] = events[i];
      if (Math.floor(evStep) !== beatStep) continue;
      const offsetSec = (evStep - beatStep) * dur;
      const noteTime = t + offsetSec;
      const isFlourish = evStep % 1 !== 0 || (i + 1 < events.length && events[i + 1][0] - evStep < 1);
      const noteDur = isFlourish ? dur * 0.55 : dur * 1.15;

      for (let n = 0; n < notes.length; n++) {
        const pan = notes.length > 1 ? (n === 0 ? -0.32 : 0.32) : Math.sin((beatStep + i) * 0.7) * 0.35;
        this.playArpPluck(noteTime, notes[n], noteDur, pan, isChord ? vel * 0.78 : vel);
      }
    }
  }

  triggerMusicStep(step, t, dur) {
    if (this.trackId === 'trance') {
      this.triggerTranceStep(step, t, dur);
    } else {
      this.triggerSynthStep(step, t, dur);
    }
  }

  // Original 32-Bar (512-step) 136 BPM C-minor / Eb-major arcade trance sequencer
  triggerTranceStep(step, t, dur) {
    const totalBar = Math.floor(step / 16); // 0..31
    const section = Math.floor(totalBar / 8); // 0=Ignition, 1=Anthem, 2=Breakdown/Build, 3=Supernova
    const barInSec = totalBar % 8; // 0..7
    const stepInSec = step % 128; // 0..127
    const beatStep = step % 16; // 0..15

    const chord = TRANCE_BARS[barInSec];
    const inBreakdown = section === 2;
    const inBuild = inBreakdown && barInSec >= 4;
    const inQuietBreak = inBreakdown && barInSec < 4;

    if (!inQuietBreak) {
      if (inBuild) {
        if (barInSec === 4 || barInSec === 5) {
          if (beatStep % 4 === 0) this.playKick(t, true);
        } else if (barInSec === 6) {
          if (beatStep % 4 === 0) this.playKick(t, false);
        } else if (beatStep < 12 && beatStep % 2 === 0) {
          this.playKick(t, false);
        }
      } else if (beatStep % 4 === 0) {
        this.playKick(t, false);
      }
    } else if (this.intensity > 0.65 && beatStep % 8 === 0) {
      this.playKick(t, true);
    }

    if (section === 1 || section === 3 || (section === 0 && barInSec >= 4)) {
      if (beatStep === 4 || beatStep === 12) {
        this.playSnareClap(t, section === 3 ? 1.05 : 0.88, false);
      }
      if (barInSec === 7 && (beatStep === 13 || beatStep === 14 || beatStep === 15)) {
        this.playSnareClap(t, 0.65 + (beatStep - 13) * 0.16, true);
      }
    } else if (inBuild) {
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

    if (section === 2 && barInSec === 4 && beatStep === 0) {
      this.playRiser(t, dur * 60);
    } else if (section === 0 && barInSec === 7 && beatStep === 0) {
      this.playRiser(t, dur * 16);
    }

    if (!inQuietBreak) {
      if (beatStep % 4 === 2) {
        const open = section === 1 || section === 3;
        this.playHat(t, open, 0.78 + this.intensity * 0.22, 0.22);
      } else if (beatStep % 2 === 1 && (section !== 0 || this.intensity > 0.25)) {
        const vel = (section === 3 ? 0.58 : 0.40) + this.intensity * 0.22;
        this.playHat(t, false, vel, (beatStep % 4 === 1) ? -0.35 : 0.35);
      }
    }

    if (!inQuietBreak) {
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

    if (section === 3 && (beatStep === 0 || beatStep === 3 || beatStep === 6 || beatStep === 10 || beatStep === 14)) {
      this.playChordStab(t, chord.pad.slice(1), dur * 1.9, 0.85 + this.intensity * 0.25);
    }

    const arpIdxSeq = section === 3
      ? [0, 2, 4, 7, 5, 3, 6, 4, 1, 3, 5, 7, 6, 4, 2, 5]
      : [0, 1, 2, 4, 3, 2, 5, 4, 0, 2, 3, 6, 5, 4, 7, 5];
    const arpNote = chord.arp[arpIdxSeq[beatStep]];
    const arpPan = Math.sin(step * 0.42) * 0.62;
    const arpVel = inQuietBreak ? 0.65 : (section === 3 ? 1.05 : 0.85);
    if (!(section === 1 && beatStep === 0 && TRANCE_LEAD_MELODY[stepInSec])) {
      this.playArpPluck(t, arpNote, dur * 0.95, arpPan, arpVel);
    }

    if (section === 1 || section === 3) {
      const ev = TRANCE_LEAD_MELODY[stepInSec];
      if (ev) {
        const [note, lenSteps] = ev;
        const addOctave = section === 3 || this.intensity > 0.7;
        this.playLeadNote(t, note, dur * lenSteps * 0.94, addOctave, section === 3 ? 1.05 : 0.92);
      }
    }

    if (inBreakdown) {
      const bellNote = TRANCE_BREAKDOWN_BELLS[stepInSec];
      if (bellNote) {
        this.playBell(t, bellNote, inBuild ? 0.95 : 0.80);
      }
    }
  }

  triggerSynthStep(step, t, dur) {
    const bar = Math.floor(step / 16); // 0..15
    const section = Math.floor(bar / 4); // 0=Intro(1-4), 1=Swell(5-8), 2=Verse(9-12), 3=Climax(13-16)
    const barInSec = bar % 4; // 0..3
    const beatStep = step % 16; // 0..15

    // Active chord name for pads & shimmer
    const isFirstHalf = beatStep < 8;
    let chordKey = 'C';
    if (section === 0) {
      chordKey = (barInSec % 2 === 0) ? 'C' : (isFirstHalf ? 'Em' : 'Am');
    } else {
      if (barInSec === 0) chordKey = 'C';
      else if (barInSec === 1) chordKey = isFirstHalf ? 'Em' : 'Am';
      else if (barInSec === 2) chordKey = 'F';
      else chordKey = isFirstHalf ? 'G' : 'Em';
    }
    const chord = CHORDS[chordKey];

    // --- A. ELECTRONIC DRUMS (Indietronica 88 BPM Groove) ---
    if (section === 0) {
      // Bars 1-2: pure synth duet; Bars 3-4: soft kick & crisp 16th hi-hats enter
      if (barInSec >= 2) {
        if (beatStep === 0 || beatStep === 8) this.playKick(t, true);
        if (beatStep % 2 === 0) {
          this.playHat(t, false, 0.34 + (beatStep % 4 === 2 ? 0.16 : 0), beatStep % 4 === 0 ? -0.25 : 0.25);
        }
      }
    } else {
      // Punchy 88 BPM electronic beat: kick on 1, 2.75(syncopated), 3 + snare/clap on 2 & 4
      if (beatStep === 0 || beatStep === 8 || (section >= 2 && beatStep === 10)) {
        this.playKick(t, section === 1 && beatStep !== 0);
      }
      if (beatStep === 4 || beatStep === 12) {
        this.playSnareClap(t, section === 3 ? 0.96 : 0.80, false);
      }
      // Subtle turnaround fill at end of each 4-bar phrase
      if (barInSec === 3 && (beatStep === 14 || beatStep === 15)) {
        this.playSnareClap(t, 0.55 + (beatStep - 14) * 0.22, true);
      }
      // Crisp stereo 16th-note shaker/hat
      if (beatStep % 4 === 2) {
        this.playHat(t, section === 3, 0.68 + this.intensity * 0.20, 0.22);
      } else if (beatStep % 2 === 1) {
        this.playHat(t, false, 0.32 + this.intensity * 0.18, beatStep % 4 === 1 ? -0.35 : 0.35);
      }
    }

    // --- B. WARM SUPERSAW PADS (Bars 5..16) ---
    if (section >= 1) {
      const isSplitBar = barInSec === 1 || barInSec === 3;
      if (beatStep === 0) {
        const padDur = isSplitBar ? dur * 7.8 : dur * 15.8;
        this.playPadChord(t, chord.pad, padDur, section === 3 ? 0.92 : 0.72, section === 3 ? 2400 : 1800);
      } else if (isSplitBar && beatStep === 8) {
        this.playPadChord(t, chord.pad, dur * 7.8, section === 3 ? 0.92 : 0.72, section === 3 ? 2400 : 1800);
      }
    }

    // --- C. SECTION 0 (BARS 1-4): SYNCOPATED VIOLIN + CELLO INTRO DUET ---
    if (section === 0) {
      const isC = barInSec % 2 === 0;
      this.playMotifEvents(isC ? MOTIF_C_SINGLE : MOTIF_EM_AM_SINGLE, beatStep, t, dur, 1.0, false);

      // Violoncello counter-rhythm (warm analog synth pluck)
      if (isC) {
        if (CELLO_INTRO_C.includes(beatStep)) {
          this.playBass(t, 64 - 12, dur * 0.85, 420, 0.72); // E3 resonant pluck matching score rhythm
        }
      } else {
        for (let i = 0; i < CELLO_INTRO_EM_AM.length; i++) {
          if (CELLO_INTRO_EM_AM[i][0] === beatStep) {
            this.playBass(t, CELLO_INTRO_EM_AM[i][1] - 12, dur * 0.85, 380, 0.72);
          }
        }
      }
      return;
    }

    // --- D. SECTION 1 (BARS 5-8): DOUBLE-STOP CHORDS + SUSTAINED CELLO BASS ---
    if (section === 1) {
      const motifs = [MOTIF_C_CHORD, MOTIF_EM_AM_CHORD, MOTIF_F_CHORD, MOTIF_G_EM_CHORD];
      this.playMotifEvents(motifs[barInSec], beatStep, t, dur, 1.05, true);

      // Sustained Bass Clef Cello notes: C3 | E3, A2 | F2 | G2, E2
      if (barInSec === 0 && beatStep === 0) {
        this.playBass(t, 48, dur * 15.2, 200, 0.92);
      } else if (barInSec === 1 && beatStep === 0) {
        this.playBass(t, 52, dur * 7.6, 220, 0.92);
      } else if (barInSec === 1 && beatStep === 8) {
        this.playBass(t, 45, dur * 7.6, 220, 0.92);
      } else if (barInSec === 2 && beatStep === 0) {
        this.playBass(t, 41, dur * 15.2, 200, 0.95);
      } else if (barInSec === 3 && beatStep === 0) {
        this.playBass(t, 43, dur * 7.6, 240, 0.95);
      } else if (barInSec === 3 && beatStep === 8) {
        this.playBass(t, 40, dur * 7.6, 220, 0.95);
      }
      return;
    }

    // --- E. PUMPING OCTAVE-JUMPING SYNTH BASS (Sections 2 & 3: Bars 9..16) ---
    const pumpSlot = PUMP_OFFSETS[beatStep % 8];
    if (pumpSlot >= 0) {
      let lowNote = 48;
      let highNote = 60;
      if (barInSec === 0) {
        lowNote = 48; highNote = 60; // C3 -> C4
      } else if (barInSec === 1) {
        if (isFirstHalf) { lowNote = 52; highNote = 55; } // Em: E3 -> G3
        else { lowNote = 45; highNote = 52; }             // Am: A2 -> E3
      } else if (barInSec === 2) {
        lowNote = 41; highNote = 53; // F2 -> F3
      } else {
        if (isFirstHalf) { lowNote = 43; highNote = 55; } // G2 -> G3
        else { lowNote = 40; highNote = 52; }             // E2 -> E3
      }
      const bassMidi = pumpSlot === 1 ? highNote : lowNote;
      const bassDur = (beatStep % 8 === 0 || beatStep % 8 === 6) ? dur * 1.65 : dur * 0.92;
      this.playBass(t, bassMidi, bassDur, section === 3 ? 520 : 340, section === 3 ? 1.02 : 0.94);
    }

    // --- F. SECTION 2 (BARS 9-12): VERSE LEAD MELODY + SOFT SHIMMER ---
    if (section === 2) {
      const stepInSec = barInSec * 16 + beatStep;
      const ev = VERSE_MELODY[stepInSec];
      if (ev) {
        const [note, lenSteps] = ev;
        // Play +1 octave (C5 register) so the singing synth lead cuts brightly above the bass
        this.playLeadNote(t, note + 12, dur * lenSteps * 0.92, this.intensity > 0.65, 0.96);
      }
      // Gentle background shimmer on offbeats
      if (beatStep % 4 === 2) {
        const arpNote = chord.arp[(barInSec + Math.floor(beatStep / 4)) % chord.arp.length];
        this.playBell(t, arpNote + 12, 0.42);
      }
      return;
    }

    // --- G. SECTION 3 (BARS 13-16): FULL-ENERGY DOUBLE-STOP CLIMAX + BELL SPARKLE ---
    const motifs = [MOTIF_C_CHORD, MOTIF_EM_AM_CHORD, MOTIF_F_CHORD, MOTIF_G_EM_CHORD];
    this.playMotifEvents(motifs[barInSec], beatStep, t, dur, 1.08, true);
    if (beatStep === 0 || beatStep === 6 || beatStep === 12) {
      const bellNote = chord.arp[(barInSec + beatStep) % chord.arp.length] + 12;
      this.playBell(t, bellNote, 0.62);
    }
  }
}
