# Tartlet Composition & Procedural SFX Recipes

Practical language rules, adaptive soundtrack patterns, and zero-asset SFX
synthesis recipes drawn from `Tools/tools/tartlet/docs/language.md`,
`Tools/tools/tartlet/apps/playground/albums/`, and
`Games/games/chromatic-breakout/`.

## 1. Language Quick Reference & Common Pitfalls

Tartlet parses a closed Strudel-family expression language (never JavaScript
`eval`). Run `node .tartlet/tartlet.mjs prompt` anytime for the full
registry-generated cheatsheet.

### Structure & Bindings

- **Tempo:** `setcpm(bpm / 4)` for 4/4 bars (e.g. `setcpm(116 / 4)`), or
  `setcpm(bpm / 3)` for 3/4. Default is `0.5` cps (120 BPM in 4/4).
- **Named tracks:** `drums: s(...)` or `$: s(...)`. All outputs play in
  parallel and are checked independently — a broken track is muted while valid
  tracks keep playing.
- **Bindings & functions:** `const motif = n('0 2 4 7')` and
  `const fx = (x) => x.lpf(1600).room(0.3)`. No forward references, no loops,
  no `if`, no object literals, no template interpolation `${...}`.
- **Never shadow built-ins (`E-NAME-SHADOW`):** Do **not** write
  `const cutoff = param('cutoff', ...)`, `const space = ...`, `const room = ...`,
  or `const gain = ...`. Always use a non-colliding identifier such as
  `filterHz`, `spaceAmt`, `energyLvl`, `tensionLvl`.
- **Orbits:** `.orbit(0)` through `.orbit(15)` isolate shared reverb (`room`,
  `size`, `space`) and delay (`delay`, `delaytime`, `delayfeedback`) buses. Put
  backing tracks on `orbit(0)`, foreground gameplay voice on `orbit(1)`, and
  echo/multiball/accent layers on `orbit(2)`.

### Built-In Synthesized Sounds (Zero Audio Files)

| Category | Names |
| :------- | :---- |
| **Drums** | `bd`, `sd`, `hh`, `oh`, `cp`, `rim`, `lt`, `mt`, `ht`, `cr`, `rd` |
| **Oscillators** | `sine`, `square`, `triangle`, `sawtooth` |
| **Noise** | `white`, `pink`, `brown` |
| **Voices** | `voice`, `aah`, `ooh`, `hum`, `whisper`, `choir` |
| **Ambiences** | `rain`, `wind`, `fire`, `stream`, `surf`, `crowd` (use `.slow(4)` or `.slow(8)`, `.intensity()`, `.density()`) |
| **Foley & Creatures** | `drip`, `click`, `tick`, `creak`, `step`, `bird`, `insect`, `engine` |

### High-Value Synthesis Controls

- **Timbre & tone:** `.timbre('organ' | 'hollow' | 'bright' | 'soft' | 'reed' | 'glass')`,
  `.pw(0.25)` (pulse width on `square`), `.unison(2..4).detune(12..30)`.
- **FM & pitch sweep:** `.fm(0.6..4).fmh(2..5.4)` (bell/marimba/metallic),
  `.penv(semitones).pdecay(sec)` (kick thumps `+24..30`, jumps `-12`, lasers `+24`).
- **Filters & EQ:** `.lpf(hz).lpq(q)`, `.hpf(hz)`, `.lpenv(oct).lpattack().lpdecay()`,
  `.peak(dB).peakfreq(hz).peakq(q)` (lightweight wooden/metallic body resonance
  with zero convolver cost).
- **Modulation & grit:** `.vib(hz).vibdepth(st)`, `.trem(hz).tremdepth(0..1)`,
  `.shape(0..1)` (soft clip), `.crush(1..16)` (bit-crush),
  `.ringmod(hz).ringmix(0..1)`, `.fshift(hz)`.
- **Space & stereo:** `.pan(0..1)`, `.room(0..1).size(0..1)`,
  `.delay(0..1).delaytime(sec).delayfeedback(0..0.98)`.
- **Headphone 3D / binaural (optional):** `.azimuth(-180..180)`,
  `.elevation(-90..90)`, `.distance(0.5..50)`, `.posglide(sec)`,
  `.occlude(0..1)`, `.earsplit('harmonics' | 'bands')`, `.ild(dB)`,
  `.earswap('0 1 ...')`. Keep `.binaural()`, `.isochronic()`, and `.irate()`
  below `3 Hz` (e.g. `0.25–2 Hz`) to avoid `I-EXT-PULSE` warnings.

## 2. Adaptive Soundtrack Architecture

### Tier 1: 4-Parameter Adaptive Bed

Expose 4 core `param(...)` controls and route them into distinct musical roles:

```js
setcpm(116 / 4);

const filterHz = param('cutoff', 1200, 350, 4200);
const spaceAmt = param('space', 0.28, 0.05, 0.72);
const energyLvl = param('energy', 0.45, 0.15, 0.95);
const tensionLvl = param('tension', 0.2, 0.1, 0.9);
```

- `cutoff` -> bass & lead `.lpf(filterHz)` (opens on combos/speed, closes on slow-mo/pause).
- `energy` -> top-end arpeggio/sparkle `.gain(energyLvl)` (builds excitement).
- `space` -> chord & tension `.room(spaceAmt)` (expands in portals, slow-mo, or open rooms).
- `tension` -> upper-register pulsing motif `.gain(tensionLvl)` (rises with danger/countdown).

### Tier 2: Foreground Entity Track + Rotating Voices

Model a live foreground voice (like Chromatic Breakout's `ball` track) on
`orbit(1)` with a reusable effect chain function and 4 crossfaded timbres:

```js
const leadMotif = n('0 2 4 7 6 4 2 5').iter(4).add(entityDegree).scale('D4:minor').ply(entityPly);

const leadFx = (x) =>
  x
    .orbit(1)
    .lpf(entityLpf)
    .pan(entityPan)
    .room(entityRoom)
    .delay(entityDelay)
    .shape(entityShape)       // defaults to 0 (skipped when inactive)
    .ringmod(entityRingFreq)  // defaults to 0
    .ringmix(0.28)
    .fshift(entityFshift)     // defaults to 0
    .attack(0.004)
    .decay(0.15)
    .sustain(0.1)
    .release(0.14);

lead: stack(
  leadMotif.s('triangle').timbre('glass').fm(entityFm).fmh(3.5).leadFx().gain(v0),
  leadMotif.s('sine').fm(entityFm).fmh(4).peak(6).peakfreq(920).peakq(2.2).leadFx().gain(v1),
  leadMotif.s('square').pw(0.25).lpenv(2).lpattack(0.004).lpdecay(0.12).leadFx().gain(v2),
  leadMotif.s('sawtooth').timbre('reed').peak(4).peakfreq(1400).leadFx().gain(v3)
);
```

> **Performance rule:** Always snap inactive voice gains (`v0..v3`) and
> conditional DSP params (`shape`, `ringmod`, `fshift`, `vib`, `trem`,
> `multiGain`) cleanly to `0` in `AudioManager` so Tartlet bypasses those DSP
> nodes completely.

### Multi-Section Structure (Title / Level / Boss / Victory)

For full-length level music (see `Tools/tools/tartlet/apps/playground/albums/binaural-games.json`),
use `song(...)`, `.sections(...)`, `.exceptSections(...)`, `.variant(...)`,
`bysec(...)`, and `.atEnd(1, x => x.ply(2))` for automatic drum fills:

```js
song('intro@4 (theme@8 1.turn@4 2.lift@4)*2 bridge@8');
// Apply per-section gain or filter:
// .gain(bysec('intro:.08 bridge:.14 *:.22'))
```

## 3. Zero-Asset Procedural SFX Recipes

### Lightweight Material Timbres (Collision / Hit / Pickup)

Avoid per-hit `body()` / `cavity()` convolvers on rapid-fire collisions. Use FM
+ `peak` resonance instead:

| Material | Controls |
| :------- | :------- |
| **Woody Marimba** | `{ s: 'sine', fm: 0.65, fmh: 4, peak: 6, peakfreq: 920, peakq: 2.4 }` |
| **Kalimba Tine** | `{ s: 'sine', fm: 0.9, fmh: 5.4, peak: 5, peakfreq: 1350, peakq: 2.8 }` |
| **Glass Crystal** | `{ s: 'triangle', timbre: 'glass', peak: 4, peakfreq: 2800, peakq: 2.0 }` |
| **Steel / Metal** | `{ s: 'sine', fm: 2.9, fmh: 2.76, peak: 6, peakfreq: 1900, peakq: 3.5 }` |
| **Chip Pluck** | `{ s: 'square', pw: 0.2, peak: 4, peakfreq: 1150, peakq: 1.8 }` |
| **Vibraphone** | `{ s: 'sine', fm: 2.0, fmh: 3.5, trem: 6, tremdepth: 0.3 }` |

### Classic Arcade & UI Stingers (Pattern Strings for `_playPattern`)

Adapted from `Tools/tools/tartlet/apps/playground/albums/sound-effects.json` and
`Games/games/chromatic-breakout/src/audio/sfxEngine.js`:

- **UI Click:** `setcpm(180/4); $: s("click").hpf(2500).decay(0.03).sustain(0).gain(0.32);`
- **UI Confirm / Chime:** `setcpm(180/4); $: note("e5 b5").s("sine").fm(2).fmh(3.5).decay(0.25).sustain(0).release(0.25).room(0.3).gain(0.22);`
- **UI Error Buzz:** `setcpm(150/4); $: note("[a2,bb2] [a2,bb2]").s("square").pw(0.5).lpf(1200).decay(0.12).sustain(0.2).release(0.05).gain(0.18);`
- **Coin Pickup:** `setcpm(180/4); $: note("b5 e6@3").s("square").pw(0.5).decay(0.24).sustain(0).gain(0.18);`
- **Jump:** `setcpm(180/4); $: note("c5").s("square").pw(0.25).penv(-12).pdecay(0.14).decay(0.18).sustain(0).gain(0.2);`
- **Laser Shot:** `setcpm(220/4); $: note("c6").s("square").pw(0.2).penv(24).pdecay(0.07).decay(0.09).sustain(0).gain(0.18);`
- **Explosion (2-track):** `setcpm(120/4); $: s("white").crush(4).lpf(1500).decay(0.45).sustain(0).release(0.25).room(0.45).gain(0.32); $: note("d1").s("sine").penv(24).pdecay(0.18).decay(0.45).sustain(0).gain(0.42);`
- **Powerup Fanfare:** `setcpm(200/4); $: note("d5 f5 a5 d6").echo(2, 1/12, 0.55).s("triangle").timbre("glass").attack(0.004).decay(0.14).sustain(0.05).release(0.22).room(0.42).gain(0.26);`
- **Level Clear:** `setcpm(180/4); $: note("d4 f4 a4 d5 f5 a5").s("triangle").timbre("glass").lpf(3400).attack(0.008).release(0.35).room(0.48).gain(0.3);`
- **Life Lost / Game Over:** `setcpm(120/4); $: note("a3 f3 d3 a2").s("sawtooth").lpf(900).release(0.35).room(0.5).gain(0.32);`

## 4. Reference Albums in This Repo

Explore `Tools/tools/tartlet/apps/playground/albums/` for additional genre
templates and idioms:

- `binaural-games.json` — Title Screen, Overworld, Dungeon Crawl, Stealth Mission, Boss Battle, Secret Area, Racing Circuit, Space Shooter, Puzzle Room, Save Point.
- `sound-effects.json` — Interface Kit, Arcade Cabinet, Starship Bridge, Haunted House, Cartoon Toolbox, Storm Kit, Alarms & Sirens, Trailer Hit.
- `biomes.json` & `nature-sounds.json` — Ambient weather, water, fire, and environmental beds.
- `instruments.json` — Detailed acoustic and synth timbre recipes.
