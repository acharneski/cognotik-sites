import {
  check,
  compile,
  locator,
  rat,
  eq,
  sub,
  toNumber,
  AudioEngine,
} from '../../vendor/tartlet-player.mjs';

/**
 * Zero-asset procedural Tartlet SFX Engine with per-category cooldowns and
 * sliding-window polyphony budgeting.
 *
 * Three synthesis modes:
 *  1. Direct voice synthesis via `AudioEngine.play(...)` (low-latency collisions & hits)
 *  2. Cached Tartlet pattern stingers via `check()` + `compile()` (powerups, fanfares, game over)
 *  3. Sustained continuous voices via `<tartlet-player>` `noteOn()` / `updateVoice()` / `noteOff()`
 */

const OPTS = { documentId: 'game-sfx', blobIndex: '0' };
// D minor pentatonic / natural minor MIDI notes (harmonizes with soundtrack-starter.tartlet)
const SCALE_NOTES = [50, 53, 55, 57, 60, 62, 65, 67, 69, 72, 74, 77, 79, 81];

const CATEGORY_COOLDOWNS_MS = {
  hit: 32,
  special: 18,
  bounce: 40,
  ui: 45,
};

const VOICE_WINDOW_MS = 250;
const MAX_VOICES_PER_WINDOW = 10;

export class SfxEngine {
  constructor(player = null) {
    this.player = player;
    this.engine = null;
    this.muted = false;
    this.volume = 0.85;
    this._cache = new Map();
    this._lastCategoryMs = new Map();
    this._voiceTimestamps = [];
    this._sustainedVoices = new Set();
  }

  /**
   * Must be invoked inside a user gesture (click / pointerdown / keydown).
   */
  async unlock() {
    if (!this.engine) {
      this.engine = await AudioEngine.create();
    }
    if (this.engine?.ctx && this.engine.ctx.state === 'suspended') {
      await this.engine.ctx.resume();
    }
    return this.engine;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this.stopAllSustainedVoices();
    }
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  _nowMs() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  _pruneVoiceWindow(nowMs) {
    const cutoff = nowMs - VOICE_WINDOW_MS;
    while (this._voiceTimestamps.length > 0 && this._voiceTimestamps[0] < cutoff) {
      this._voiceTimestamps.shift();
    }
  }

  _canPlayCategory(category, priority = false) {
    const nowMs = this._nowMs();
    const cooldown = CATEGORY_COOLDOWNS_MS[category] ?? 0;
    if (cooldown > 0) {
      const prev = this._lastCategoryMs.get(category) ?? -Infinity;
      if (nowMs - prev < cooldown) return false;
    }

    this._pruneVoiceWindow(nowMs);
    if (!priority && this._voiceTimestamps.length >= MAX_VOICES_PER_WINDOW) {
      return false;
    }

    if (cooldown > 0) {
      this._lastCategoryMs.set(category, nowMs);
    }
    return true;
  }

  _hasHeadroom(maxActive = 6) {
    this._pruneVoiceWindow(this._nowMs());
    return this._voiceTimestamps.length < maxActive;
  }

  /**
   * Trigger a single synthesized voice directly through Tartlet's AudioEngine.
   * Normalizes numeric MIDI notes to `{ kind: 'midi', value }`.
   */
  _triggerVoice(controls, dur = 0.16, delayOffset = 0, priority = false) {
    if (this.muted || !this.engine || this.volume <= 0.01) return;
    const nowMs = this._nowMs();
    this._pruneVoiceWindow(nowMs);
    if (!priority && this._voiceTimestamps.length >= MAX_VOICES_PER_WINDOW) return;

    this._voiceTimestamps.push(nowMs);
    const now = this.engine.ctx.currentTime + 0.006 + delayOffset;
    const gain = Math.min(0.65, (controls.gain ?? 0.25) * this.volume);
    const normalized = { ...controls, gain };
    if (typeof normalized.note === 'number') {
      normalized.note = { kind: 'midi', value: normalized.note };
    }
    this.engine.play(normalized, now, dur);
  }

  /**
   * Compile once, cache, and play a short Tartlet pattern stinger over cycle [0, 1].
   */
  _playPattern(source, gainScale = 1) {
    if (this.muted || !this.engine || this.volume <= 0.01) return;
    let compiled = this._cache.get(source);
    if (!compiled) {
      const r = check(source, OPTS);
      if (!r.program) return;
      const program = compile(r.program, { locate: locator(source), ...OPTS });
      const cps = toNumber(r.program.settings.cps);
      compiled = { program, cps };
      this._cache.set(source, compiled);
    }

    const now = this.engine.ctx.currentTime + 0.01;
    const { program, cps } = compiled;
    const events = program.query({ begin: rat(0), end: rat(1) }, { provenance: false }).events;
    for (const ev of events) {
      if (!ev.whole || !eq(ev.whole.begin, ev.part.begin)) continue;
      const at = now + toNumber(ev.whole.begin) / cps;
      const dur = toNumber(sub(ev.whole.end, ev.whole.begin)) / cps;
      const val = {
        ...ev.value,
        gain: Math.min(0.65, (ev.value.gain ?? 0.28) * this.volume * gainScale),
      };
      this.engine.play(val, at, dur);
    }
  }

  // --- Example Gameplay & UI SFX Methods (customize per game) ---

  playHit({ combo = 1, xNorm = 0.5, danger = 0 } = {}) {
    if (!this._canPlayCategory('hit')) return;
    const idx = Math.max(0, (combo - 1) % SCALE_NOTES.length);
    const midi = SCALE_NOTES[idx];
    const pan = 0.14 + Math.max(0, Math.min(1, xNorm)) * 0.72;
    this._triggerVoice(
      {
        note: midi,
        s: 'sine',
        fm: 0.9,
        fmh: 4,
        peak: 5,
        peakfreq: 1100,
        peakq: 2.4,
        lpf: Math.min(5000, 1200 + combo * 200 + danger * 800),
        attack: 0.002,
        decay: 0.11,
        sustain: 0.04,
        release: 0.12,
        pan,
        room: 0.2,
        gain: 0.28,
      },
      0.13
    );
  }

  playUiClick() {
    if (!this._canPlayCategory('ui')) return;
    this._triggerVoice(
      {
        s: 'click',
        hpf: 2500,
        decay: 0.03,
        sustain: 0,
        gain: 0.28,
      },
      0.04
    );
  }

  playPowerup() {
    this._playPattern(
      'setcpm(200/4); $: note("d5 f5 a5 d6").echo(2, 1/12, 0.55).s("triangle").timbre("glass").attack(0.004).decay(0.14).sustain(0.05).release(0.22).room(0.42).gain(0.28);'
    );
  }

  playLevelClear() {
    this._playPattern(
      'setcpm(180/4); $: note("d4 f4 a4 d5 f5 a5").s("triangle").timbre("glass").lpf(3400).attack(0.008).release(0.35).room(0.48).gain(0.3);'
    );
  }

  playGameOver() {
    this._playPattern(
      'setcpm(115/4); $: note("a3 f3 d3 a2").s("sawtooth").lpf(900).release(0.35).room(0.5).gain(0.32);'
    );
  }

  // --- Sustained Continuous Voices (e.g. gravity hum, engine, laser charge) ---

  updateSustainedVoice(id, controls, glideSec = 0.1) {
    if (this.muted || !this.player || this.volume <= 0.01) {
      this.stopSustainedVoice(id);
      return;
    }
    const scaled = {
      ...controls,
      gain: Math.min(0.4, (controls.gain ?? 0.2) * this.volume),
    };
    if (!this._sustainedVoices.has(id)) {
      if (typeof this.player.noteOn === 'function') {
        this._sustainedVoices.add(id);
        this.player.noteOn(id, scaled).catch(() => {
          this._sustainedVoices.delete(id);
        });
      }
    } else if (typeof this.player.updateVoice === 'function') {
      this.player.updateVoice(id, scaled, glideSec);
    }
  }

  stopSustainedVoice(id) {
    if (this._sustainedVoices.has(id) && this.player && typeof this.player.noteOff === 'function') {
      this.player.noteOff(id);
    }
    this._sustainedVoices.delete(id);
  }

  stopAllSustainedVoices() {
    for (const id of Array.from(this._sustainedVoices)) {
      this.stopSustainedVoice(id);
    }
  }
}
