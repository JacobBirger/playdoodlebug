/**
 * PROCEDURAL music — a WebAudio synth that plays the looping per-area + boss tracks with NO asset
 * files. It's a drop-in replacement for the old file-based `Music` (same public API: `setTrack` /
 * `setMuted` / `stop`, keyed by the same `TrackId`s), so `juice.ts` and `boot.ts` need no changes
 * beyond the import.
 *
 * The sound: pencil-on-paper SCHOOL-ROOM music (a lilting classroom waltz/march, a plucky "ballpoint"
 * lead, a soft noise-brush "eraser" on the backbeat) with a BATTLE-TANK edge underneath (a marching
 * low-square bass ostinato + a snare pulse, in a minor key that darkens page by page and goes full
 * military on the boss). Everything is scheduled on a small look-ahead clock so it loops seamlessly.
 *
 * Determinism note: this is PRESENTATION only — like `Sfx`, it may use `Math.random` freely (see
 * juice.ts). It never touches the sim, so the determinism contract is untouched.
 */
// Type-only import — importing a *value* from ./juice would create a runtime cycle (juice re-exports
// Music from here), so THEMES is keyed by the track-id string LITERALS directly. These must stay in
// sync with `Track` in juice.ts (guarded by a compile-time check at the bottom of this file).
import type { TrackId } from './juice';

// ---- note helpers ------------------------------------------------------------------------------

/** MIDI note number → frequency (A4 = 69 = 440Hz). Notes below are written as MIDI ints. */
const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

// scale degrees (semitone offsets from the root) for the modes we use
const NAT_MINOR = [0, 2, 3, 5, 7, 8, 10]; // aeolian — the schoolyard-melancholy default
const DORIAN = [0, 2, 3, 5, 7, 9, 10]; // a touch brighter/jauntier (The Margins)
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10]; // that flat-2 gives the boss its menace

/** Pick a MIDI note from a scale by degree index (wraps across octaves). */
const deg = (root: number, scale: readonly number[], i: number): number => {
  const n = scale.length;
  const oct = Math.floor(i / n);
  const step = ((i % n) + n) % n;
  return root + 12 * oct + scale[step]!;
};

// ---- one voice = an oscillator through its own gain, plucked with a short envelope --------------

type Ctx = AudioContext;

/**
 * A theme is a compact recipe the scheduler expands into notes. Rather than hand-writing every bar we
 * describe the FEEL (key, tempo, which layers are on, how busy the lead is) and generate a looping,
 * lightly-varied line from it — so each area is recognisably its own tune without a giant note table.
 */
type Theme = {
  root: number; // MIDI root of the key
  scale: readonly number[];
  bpm: number;
  /** beats per loop (the ostinato + drums repeat every this-many beats) */
  loopBeats: number;
  /** the marching tank bass: a low square that stomps the root/5th every beat. 0 = off. */
  bass: number;
  /** the snare-ish noise pulse on the backbeat (military drive). 0 = off. */
  snare: number;
  /** the plucky ballpoint lead volume. 0 = off. */
  lead: number;
  /** the soft eraser-brush (filtered noise swell) volume. 0 = off. */
  brush: number;
  /** lead oscillator flavour */
  leadType: OscillatorType;
  /** how often the lead plays a note, in 16th-note steps (2 = eighths, 1 = sixteenths) */
  leadEvery: number;
};

// Keyed by the (non-null) track-id string union from juice.ts. Typing it as a full record means TS
// FAILS THE BUILD if a `Track` value is added/renamed without a matching theme here — the sync guard.
const THEMES: Record<NonNullable<TrackId>, Theme> = {
  // Floor 0 — The Margins: jaunty graph-paper doodle-march, dorian so it's more curious than grim.
  'music/margins.mp3': {
    root: 57, // A3
    scale: DORIAN,
    bpm: 116,
    loopBeats: 8,
    bass: 0.5,
    snare: 0.22,
    lead: 0.42,
    brush: 0.16,
    leadType: 'triangle',
    leadEvery: 2,
  },
  // Floor 1 — Detention: slower, heavier, natural minor. The tank bass gets meaner.
  'music/detention.wav': {
    root: 55, // G3
    scale: NAT_MINOR,
    bpm: 104,
    loopBeats: 8,
    bass: 0.62,
    snare: 0.3,
    lead: 0.34,
    brush: 0.2,
    leadType: 'square',
    leadEvery: 2,
  },
  // Floor 2 — The Box Fort: driving, boxy, a busier sixteenth lead like a cardboard skirmish.
  'music/boxfort.mp3': {
    root: 53, // F3
    scale: NAT_MINOR,
    bpm: 124,
    loopBeats: 8,
    bass: 0.6,
    snare: 0.34,
    lead: 0.38,
    brush: 0.12,
    leadType: 'sawtooth',
    leadEvery: 1,
  },
  // Floor 3 — The Last Page: scorched, sparse, ominous. Lead thins out; the march looms.
  'music/lastpage.ogg': {
    root: 50, // D3
    scale: PHRYGIAN,
    bpm: 96,
    loopBeats: 8,
    bass: 0.68,
    snare: 0.26,
    lead: 0.26,
    brush: 0.24,
    leadType: 'triangle',
    leadEvery: 2,
  },
  // ALL bosses: full military march — fast, phrygian, hard bass + snare, a shrill lead fanfare.
  'music/boss.mp3': {
    root: 52, // E3
    scale: PHRYGIAN,
    bpm: 138,
    loopBeats: 8,
    bass: 0.78,
    snare: 0.42,
    lead: 0.44,
    brush: 0.1,
    leadType: 'sawtooth',
    leadEvery: 1,
  },
};

/**
 * Procedural music player. Public surface matches the old file-based Music so it's a drop-in swap.
 * Uses a WebAudio look-ahead scheduler: every ~`LOOKAHEAD_MS` a timer wakes, and any 16th-note that
 * falls inside the next `SCHEDULE_AHEAD` seconds is scheduled precisely on the audio clock. That keeps
 * timing rock-solid even when the JS timer jitters, and the loop is gapless.
 */
export class Music {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  private current: TrackId = undefined as unknown as TrackId; // force first setTrack to apply
  private muted = false;

  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0; // 16th-note counter (drives which notes fire)
  private nextNoteTime = 0; // audio-clock time of the next 16th

  private static readonly LOOKAHEAD_MS = 25;
  private static readonly SCHEDULE_AHEAD = 0.12; // seconds of audio to schedule per wake

  // --- lifecycle / API (mirrors the old Music) --------------------------------------------------

  private ensureCtx(): Ctx | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = 0.0; // start silent; a track fades this in
    master.connect(ctx.destination);
    // one shared 1s noise buffer, reused for the snare + brush voices
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.ctx = ctx;
    this.master = master;
    this.noiseBuf = buf;
    return ctx;
  }

  /** Switch to `id` (a track key, or null for silence). No-op when already on it — that's what keeps
   *  a song going across a tear within the same area. Safe to call every frame. */
  setTrack(id: TrackId): void {
    if (id === this.current) return;
    this.current = id;
    if (this.muted) return; // remembered; applied on unmute
    this.apply(id);
  }

  private apply(id: TrackId): void {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master) return;
    if (ctx.state === 'suspended') void ctx.resume();

    if (id === null || !THEMES[id]) {
      // silence (the Altar) — fade out and park the scheduler
      this.master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
      this.stopScheduler();
      return;
    }
    // (re)start the scheduler for the new theme and fade the master back up
    this.step = 0;
    this.nextNoteTime = ctx.currentTime + 0.06;
    this.master.gain.cancelScheduledValues(ctx.currentTime);
    this.master.gain.setTargetAtTime(0.32, ctx.currentTime, 0.12);
    this.startScheduler();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (m) {
      if (this.master && this.ctx) this.master.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      this.stopScheduler();
    } else {
      this.apply(this.current); // resume the remembered track
    }
  }

  stop(): void {
    this.stopScheduler();
    if (this.master && this.ctx) this.master.gain.setValueAtTime(0.0001, this.ctx.currentTime);
  }

  // --- the look-ahead scheduler -----------------------------------------------------------------

  private startScheduler(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), Music.LOOKAHEAD_MS);
  }

  private stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tick(): void {
    const ctx = this.ctx;
    const theme = this.current ? THEMES[this.current] : undefined;
    if (!ctx || !theme) return;
    const secPer16th = 60 / theme.bpm / 4;
    while (this.nextNoteTime < ctx.currentTime + Music.SCHEDULE_AHEAD) {
      this.scheduleStep(ctx, theme, this.step, this.nextNoteTime, secPer16th);
      this.nextNoteTime += secPer16th;
      this.step++;
    }
  }

  // --- voices -----------------------------------------------------------------------------------

  /** A plucked tonal voice: osc → gain (short AD envelope) → master. */
  private pluck(
    ctx: Ctx,
    freq: number,
    t: number,
    dur: number,
    type: OscillatorType,
    gain: number
  ): void {
    if (!this.master) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** A noise burst through a band/high-pass — the snare crack, or (lowpassed, long) the eraser brush. */
  private noise(
    ctx: Ctx,
    t: number,
    dur: number,
    gain: number,
    kind: 'snare' | 'brush'
  ): void {
    if (!this.master || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    if (kind === 'snare') {
      f.type = 'highpass';
      f.frequency.value = 1400;
    } else {
      f.type = 'lowpass';
      f.frequency.value = 900; // soft paper "shh"
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + (kind === 'snare' ? 0.004 : 0.05));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /**
   * Schedule everything that lands on 16th-note `step` at audio time `t`. `beat`/`sub` derive the
   * position in the bar; the theme flags decide which layers sound. Small `Math.random` jitters give
   * the fixed loop a hand-played, restless feel (presentation-only — never feeds the sim).
   */
  private scheduleStep(ctx: Ctx, theme: Theme, step: number, t: number, secPer16th: number): void {
    const loop16 = theme.loopBeats * 4; // 16ths per loop
    const pos = step % loop16; // position within the loop
    const beat = Math.floor(pos / 4); // which quarter-note
    const sub = pos % 4; // 0=downbeat .. 3

    // --- the marching TANK bass: a low square stomping root on the beat, 5th on the "and" ---------
    if (theme.bass > 0 && sub === 0) {
      const onFive = beat % 2 === 1;
      const bassNote = theme.root - 12 + (onFive ? 7 : 0);
      this.pluck(ctx, mtof(bassNote), t, secPer16th * 3.2, 'square', theme.bass * 0.5);
    }

    // --- SNARE pulse on beats 2 & 4 (the military backbeat) ---------------------------------------
    if (theme.snare > 0 && sub === 0 && (beat === 2 || beat === 6)) {
      this.noise(ctx, t, 0.14, theme.snare * 0.6, 'snare');
    }
    // a light march "flam" of sixteenth ticks approaching the backbeat, on the boss track only
    if (theme.snare > 0 && theme.leadEvery === 1 && (pos === 7 || pos === 15)) {
      this.noise(ctx, t, 0.05, theme.snare * 0.3, 'snare');
    }

    // --- ERASER brush swell: a soft filtered-noise "shh" once per bar --------------------------
    if (theme.brush > 0 && sub === 0 && beat % 4 === 0) {
      this.noise(ctx, t, secPer16th * 6, theme.brush * 0.5, 'brush');
    }

    // --- the plucky BALLPOINT lead: a wandering scale line over a fixed chord progression ----------
    if (theme.lead > 0 && pos % theme.leadEvery === 0) {
      // a slow i–VI–VII–i-ish walk: the chord root steps each pair of beats
      const chordRoots = [0, 5, 6, 0, 3, 4, 6, 5];
      const chordDeg = chordRoots[beat % chordRoots.length]!;
      // the melody note = chord degree + an arpeggio/step figure that varies by sub + a little chance
      const figure = [0, 2, 4, 2][sub]!;
      const wander = Math.random() < 0.25 ? 1 : 0; // occasional passing note — keeps it alive
      const noteIdx = chordDeg + figure + wander + 7; // +7 = up an octave from the bass register
      const midi = deg(theme.root, theme.scale, noteIdx);
      const dur = secPer16th * (theme.leadEvery === 1 ? 1.6 : 2.6);
      // tiny timing/velocity humanisation
      const jitter = (Math.random() * 2 - 1) * secPer16th * 0.08;
      const vel = theme.lead * (0.75 + Math.random() * 0.35);
      this.pluck(ctx, mtof(midi), t + jitter, dur, theme.leadType, vel * 0.5);
      // a soft octave-down shadow on downbeats fills the low-mid like a second doodled pen
      if (sub === 0) this.pluck(ctx, mtof(midi - 12), t, dur * 1.3, 'triangle', vel * 0.16);
    }
  }
}
