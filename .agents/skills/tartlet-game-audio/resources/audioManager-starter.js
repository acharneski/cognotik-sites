import { defineTartletPlayer } from '../../vendor/tartlet-player.mjs';
import { SfxEngine } from './sfxEngine.js';

/**
 * Coordinates the adaptive Tartlet soundtrack (`<tartlet-player>`) and procedural SfxEngine.
 * Strictly defers Web Audio startup until the first user gesture.
 *
 * Performance safeguards:
 *  - Batches & debounces `player.setParams()` (~200ms steady-state cadence, 60ms min debounce
 *    floor for discrete state transitions)
 *  - Quantizes and diffs every parameter against the last sent snapshot, transmitting only
 *    changed keys and skipping worker IPC when nothing meaningfully changed
 */

const PARAM_BATCH_INTERVAL = 0.2; // 5 Hz steady-state batching
const PARAM_URGENT_DEBOUNCE = 0.06; // Min debounce floor for discrete state changes

function quantize(val, step) {
  return Math.round(val / step) * step;
}

export class AudioManager {
  constructor(playerElement) {
    defineTartletPlayer();
    this.player = playerElement;
    this.sfx = new SfxEngine(playerElement);
    this.unlocked = false;
    this.muted = false;
    this.musicEnabled = true;
    this._sourceLoaded = false;

    // Batch / debounce state
    this._paramAccum = 0;
    this._urgentDirty = false;
    this._prevDiscreteKey = '';
    this._lastParams = null;
    this._sentParams = {};
    this._paramFlushCount = 0;

    // Smoothed soundtrack parameters
    this._cutoff = 1200;
    this._energy = 0.45;
    this._space = 0.28;
    this._tension = 0.2;
  }

  get paramFlushCount() {
    return this._paramFlushCount;
  }

  getLastParams() {
    return this._lastParams ? { ...this._lastParams } : null;
  }

  async loadSoundtrack(url = './audio/soundtrack.tartlet') {
    if (this._sourceLoaded || !this.player) return;
    try {
      const resp = await fetch(url);
      if (!resp.ok) return;
      this.player.source = await resp.text();
      this._sourceLoaded = true;
      this._sentParams = {};
    } catch (err) {
      console.warn('Could not load Tartlet soundtrack:', err);
    }
  }

  /**
   * Call inside a user gesture (click, pointerdown, keydown) to unlock Web Audio.
   */
  async unlockAndStartMusic() {
    await this.sfx.unlock();
    this.unlocked = true;
    if (!this._sourceLoaded) {
      await this.loadSoundtrack();
    }
    if (!this.muted && this.musicEnabled && this.player && !this.player.playing) {
      try {
        await this.player.play();
      } catch (err) {
        console.warn('Tartlet player play() deferred:', err);
      }
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.sfx.setMuted(this.muted);
    if (!this.player) return;
    if (this.muted) {
      if (this.player.playing) this.player.stop();
    } else if (this.unlocked && this.musicEnabled && !this.player.playing) {
      this.player.play().catch(() => {});
    }
  }

  setMusicEnabled(enabled) {
    this.musicEnabled = Boolean(enabled);
    if (!this.player) return;
    if (!this.musicEnabled && this.player.playing) {
      this.player.stop();
    } else if (this.musicEnabled && !this.muted && this.unlocked && !this.player.playing) {
      this.player.play().catch(() => {});
    }
  }

  /**
   * Continuously steer Tartlet soundtrack `param(...)` values from live gameplay telemetry,
   * with smoothing, debouncing, quantization, and delta-diffing.
   */
  update(
    dt,
    {
      combo = 0,
      danger = 0,
      slowMo = false,
      ambientBoost = 0,
      discreteStateKey = '',
    } = {}
  ) {
    if (!this.unlocked || this.muted) return;

    const discreteKey = `${slowMo ? 1 : 0}|${discreteStateKey}`;
    if (discreteKey !== this._prevDiscreteKey) {
      this._prevDiscreteKey = discreteKey;
      this._urgentDirty = true;
    }

    this._paramAccum += dt;
    const minInterval = this._urgentDirty ? PARAM_URGENT_DEBOUNCE : PARAM_BATCH_INTERVAL;
    if (this._paramAccum < minInterval || !this.player || !this.player.playing) return;
    this._paramAccum = 0;
    this._urgentDirty = false;

    const targetCutoff = slowMo
      ? 680
      : Math.min(4000, 1050 + combo * 210 + danger * 850);
    const targetEnergy = Math.min(0.92, 0.32 + combo * 0.045 + danger * 0.25);
    const targetSpace = slowMo
      ? 0.68
      : Math.min(0.7, 0.22 + ambientBoost * 0.35);
    const targetTension = Math.max(0.12, Math.min(0.88, 0.14 + danger * 0.72));

    const k = 0.45;
    this._cutoff += (targetCutoff - this._cutoff) * k;
    this._energy += (targetEnergy - this._energy) * k;
    this._space += (targetSpace - this._space) * k;
    this._tension += (targetTension - this._tension) * k;

    const nextParams = {
      cutoff: quantize(this._cutoff, 50),
      energy: Number(quantize(this._energy, 0.02).toFixed(2)),
      space: Number(quantize(this._space, 0.02).toFixed(2)),
      tension: Number(quantize(this._tension, 0.02).toFixed(2)),
    };

    const delta = {};
    let changed = false;
    for (const key in nextParams) {
      if (this._sentParams[key] !== nextParams[key]) {
        delta[key] = nextParams[key];
        this._sentParams[key] = nextParams[key];
        changed = true;
      }
    }

    this._lastParams = nextParams;
    if (changed) {
      this._paramFlushCount += 1;
      this.player.setParams(delta);
    }
  }
}
