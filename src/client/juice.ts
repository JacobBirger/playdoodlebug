/**
 * Game-feel "juice" — screen-shake + lightweight audio. PRESENTATION ONLY: this reads sim state and
 * produces a camera offset + sounds; it never mutates the sim, so determinism is untouched. Driven by
 * watching frame-to-frame deltas in the sim (hp drops, kills, boss hits) rather than sim callbacks.
 *
 * Audio is WebAudio synthesised on the fly (no asset files): short ballpoint "ticks", a paper "crunch"
 * on damage, and the doodlebug buzz tell. Respects a muted flag and only starts after a user gesture.
 */
import type { GameState } from '../shared/sim/types';

export type Shake = { x: number; y: number; mag: number };

export const makeShake = (): Shake => ({ x: 0, y: 0, mag: 0 });

/** Kick the shake to at least `mag` (takes the stronger of current/!new). */
export const addShake = (s: Shake, mag: number): void => {
  s.mag = Math.max(s.mag, mag);
};

/** Advance the shake: jitter the offset by the current magnitude, then decay. */
export const tickShake = (s: Shake): void => {
  if (s.mag < 0.2) {
    s.mag = 0;
    s.x = 0;
    s.y = 0;
    return;
  }
  s.x = (Math.random() * 2 - 1) * s.mag;
  s.y = (Math.random() * 2 - 1) * s.mag;
  s.mag *= 0.82;
};

// ---- audio -------------------------------------------------------------
type Ctx = AudioContext & { _doodleGain?: GainNode };

export class Sfx {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  muted = false;
  private buzzOsc: OscillatorNode | null = null;
  private buzzGain: GainNode | null = null;

  /** Lazily create the context on first sound (browsers require a user gesture first). */
  private ensure(): boolean {
    if (this.muted) return false;
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.18;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return true;
  }

  private blip(freq: number, dur: number, type: OscillatorType, gain = 1): void {
    if (!this.ensure() || !this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(gain, this.ctx.currentTime + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
    o.connect(g);
    g.connect(this.master);
    o.start();
    o.stop(this.ctx.currentTime + dur + 0.02);
  }

  shoot(): void {
    this.blip(420 + Math.random() * 40, 0.06, 'triangle', 0.5);
  }
  hitFoe(): void {
    this.blip(180, 0.08, 'square', 0.4);
  }
  break(): void {
    this.blip(90, 0.12, 'sawtooth', 0.5);
  }
  hurt(): void {
    this.blip(70, 0.22, 'sawtooth', 0.9);
  }
  pickup(): void {
    this.blip(660, 0.1, 'triangle', 0.6);
    setTimeout(() => this.blip(880, 0.1, 'triangle', 0.6), 70);
  }

  /** The doodlebug buzz — a low droning tell that runs while a boss is alive (eyes-up audio cue). */
  buzz(on: boolean): void {
    if (on) {
      if (this.buzzOsc || !this.ensure() || !this.ctx || !this.master) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.value = 58;
      lfo.frequency.value = 17; // the buzzing wobble
      lfoGain.gain.value = 8;
      lfo.connect(lfoGain);
      lfoGain.connect(o.frequency);
      g.gain.value = 0.06;
      o.connect(g);
      g.connect(this.master);
      o.start();
      lfo.start();
      this.buzzOsc = o;
      this.buzzGain = g;
    } else if (this.buzzOsc && this.buzzGain && this.ctx) {
      this.buzzGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      this.buzzOsc.stop(this.ctx.currentTime + 0.2);
      this.buzzOsc = null;
      this.buzzGain = null;
    }
  }

  // ---- per-floor ambient music (procedural pads, no asset files) ----
  private musicNodes: { osc: OscillatorNode; gain: GainNode }[] = [];
  private musicFloor = -1;

  /** A soft chord pad whose notes + timbre shift per floor (0..3). Idempotent per floor. */
  setFloorMusic(floor: number): void {
    if (floor === this.musicFloor) return;
    this.musicFloor = floor;
    this.stopMusic();
    if (this.muted || !this.ensure() || !this.ctx || !this.master) return;
    // a quiet triad per page — rises and sours as the notebook gets darker
    const chords = [
      [196.0, 246.94, 293.66], // The Margins — G major, calm
      [220.0, 261.63, 329.63], // Detention — A minor-ish, edgier
      [174.61, 220.0, 261.63], // The Box Fort — F, boxy
      [164.81, 207.65, 246.94], // The Last Page — E, tense & low
    ];
    const notes = chords[Math.min(floor, chords.length - 1)]!;
    for (const f of notes) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.value = 0.0001;
      g.gain.setTargetAtTime(0.025, this.ctx.currentTime, 1.5); // fade in slowly
      o.connect(g);
      g.connect(this.master);
      o.start();
      this.musicNodes.push({ osc: o, gain: g });
    }
  }

  private stopMusic(): void {
    if (!this.ctx) {
      this.musicNodes = [];
      return;
    }
    for (const n of this.musicNodes) {
      n.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.4);
      n.osc.stop(this.ctx.currentTime + 1.0);
    }
    this.musicNodes = [];
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (m) {
      this.buzz(false);
      this.stopMusic();
      this.musicFloor = -1; // so unmuting re-arms the current floor's pad
    }
  }
}

/**
 * Diff the previous and current sim snapshots and emit juice (shake + sfx). Returns nothing; mutates
 * the shake. `prev` is the values captured at the end of the last frame.
 */
export type JuiceSnapshot = {
  hp: number;
  foes: number;
  bossHp: number;
  bossAlive: boolean;
  bullets: number;
  cardCount: number;
  /** a doodlebug is hovering (buzzing) — drives the audio tell; goes false as it dives (silence) */
  buzzing: boolean;
  /** current floor index — drives the per-floor ambient pad */
  floor: number;
};

const FOE_DOODLEBUG = 6; // FoeKind.Doodlebug

export const snapshot = (s: GameState): JuiceSnapshot => ({
  hp: s.player.hp,
  foes: s.foes.length,
  bossHp: s.boss ? s.boss.hp : 0,
  bossAlive: !!s.boss && !s.boss.dead,
  bullets: s.bullets.filter((b) => !b.foe).length,
  cardCount: countCardboard(s),
  // buzz only while a doodlebug is in its hovering phase (fire>0); diving doodlebugs go silent
  buzzing: s.foes.some((f) => f.kind === FOE_DOODLEBUG && f.fire > 0),
  floor: s.floor,
});

const countCardboard = (s: GameState): number => {
  let n = 0;
  for (const row of s.grid) for (const c of row) if (c === 1) n++;
  return n;
};

export const applyJuice = (
  prev: JuiceSnapshot,
  cur: JuiceSnapshot,
  shake: Shake,
  sfx: Sfx
): void => {
  if (cur.hp < prev.hp) {
    addShake(shake, 14);
    sfx.hurt();
  }
  if (cur.foes < prev.foes) {
    addShake(shake, 5);
    sfx.hitFoe();
  }
  if (cur.bossAlive && cur.bossHp < prev.bossHp) {
    addShake(shake, 4);
    sfx.hitFoe();
  }
  if (prev.bossAlive && !cur.bossAlive) addShake(shake, 22); // boss down
  if (cur.bullets > prev.bullets) sfx.shoot();
  if (cur.cardCount < prev.cardCount) sfx.break();
  // the buzz tell: a hovering doodlebug drones (eyes-up!) and falls silent the instant it dives;
  // a boss on the page also keeps the buzz so you feel it even when it drifts off-screen.
  sfx.buzz(cur.buzzing || cur.bossAlive);
  // per-floor ambient pad (idempotent — only changes the chord when the floor changes)
  sfx.setFloorMusic(cur.floor);
};
