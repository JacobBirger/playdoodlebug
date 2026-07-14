/**
 * Game-feel "juice" — screen-shake + lightweight audio. PRESENTATION ONLY: this reads sim state and
 * produces a camera offset + sounds; it never mutates the sim, so determinism is untouched. Driven by
 * watching frame-to-frame deltas in the sim (hp drops, kills, boss hits) rather than sim callbacks.
 *
 * SFX are WebAudio synthesised on the fly (no asset files): short ballpoint "ticks", a paper "crunch"
 * on damage, and the doodlebug buzz tell. MUSIC (the looping per-area + boss tracks) is also fully
 * synthesised now — the `Music` class lives in `./music` (a procedural school-march engine) and is
 * re-exported here so callers keep importing it from `juice`. Both respect a muted flag / gesture.
 */
import type { GameState } from '../shared/sim/types';
import { Phase, RoomKind } from '../shared/sim/types';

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
  /** a rising "ka-chunk" chime when a depth band lands (a room cleared → the score jumps a full band). */
  scoreUp(): void {
    this.blip(520, 0.09, 'triangle', 0.5);
    setTimeout(() => this.blip(780, 0.11, 'triangle', 0.55), 60);
    setTimeout(() => this.blip(1040, 0.12, 'triangle', 0.5), 130);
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

  setMuted(m: boolean): void {
    this.muted = m;
    if (m) this.buzz(false);
  }
}

// ---- music (procedurally synthesised, per area + bosses) ---------------------------------------

/**
 * The looping music tracks. These are now opaque THEME IDS (no asset files) — the procedural engine in
 * `./music` maps each to a synthesised arrangement. `null` = silence (the Altar/devil deal). The string
 * values are kept stable (they read like the old file paths) so nothing else has to change.
 */
export const Track = {
  Margins: 'music/margins.mp3', // floor 0 — The Margins (jaunty doodle-march)
  Detention: 'music/detention.wav', // floor 1 — Detention (heavier minor)
  BoxFort: 'music/boxfort.mp3', // floor 2 — The Box Fort (busy skirmish)
  LastPage: 'music/lastpage.ogg', // floor 3 — The Last Page (scorched, sparse)
  Boss: 'music/boss.mp3', // ALL bosses (full military march — overrides the area track)
} as const;
export type TrackId = (typeof Track)[keyof typeof Track] | null;

const AREA_TRACKS: readonly TrackId[] = [Track.Margins, Track.Detention, Track.BoxFort, Track.LastPage];

/**
 * Which track should be playing for the current room. A live boss takes the Boss track (any boss, any
 * room — incl. the Altar's Monument and the Cover's Student). The Altar (devil deal) is silent. Every
 * other room plays its AREA track keyed off the floor. Returning the SAME id as before means "keep
 * playing" — the controller only swaps when the id actually changes, so a tear never restarts a song.
 */
export const trackForState = (s: JuiceSnapshot): TrackId => {
  if (s.dead) return null; // the music cuts out the instant the tank crumples — silence over the defeat
  if (s.bossAlive) return Track.Boss;
  if (s.roomKind === RoomKind.Altar) return null; // the devil deal plays no music
  return AREA_TRACKS[Math.min(s.floor, AREA_TRACKS.length - 1)] ?? null;
};

// The looping area/boss music is now procedurally synthesised (no asset files). The player lives in
// `./music`; it's re-exported here so callers keep importing `Music` from `juice`. Same API as before
// (setTrack/setMuted/stop): the track only changes when `setTrack` gets a DIFFERENT id, so a tear
// within an area keeps the song playing; it fades only when the area/boss changes or the Altar silences.
export { Music } from './music';
import type { Music } from './music';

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
  /** current floor index — drives the per-floor music track */
  floor: number;
  /** current room kind — the Altar (devil deal) plays NO music; bosses override with the boss track */
  roomKind: number;
  /** the player has crumpled — cut the music (silence over the defeat animation) */
  dead: boolean;
  /** enemy rooms cleared — a rise means the score jumped a full band (drives the score-up chime) */
  depth: number;
  /** player i-frames: rises from 0 to invFrames on EVERY hit (via hurtPlayer). The 0→+ edge is our
   *  clean "just got hit" signal — catches laminated Cover hits (no hp loss) and excludes the Pact cost. */
  inv: number;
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
  roomKind: s.roomKind,
  dead: s.phase === Phase.Dead,
  depth: s.depth,
  inv: s.player.inv,
});

const countCardboard = (s: GameState): number => {
  let n = 0;
  for (const row of s.grid) for (const c of row) if (c === 1) n++;
  return n;
};

/**
 * A tiny shared "score just jumped a band" pulse. `applyJuice` kicks it when depth rises; the HUD's
 * `drawScore` reads `scorePop()` each frame to briefly scale + colour the score readout, and ticks it
 * down. Presentation-only module state (like the boil) — never touches the sim.
 */
const SCORE_POP_FRAMES = 26;
let scorePopFrames = 0;
export const kickScorePop = (): void => {
  scorePopFrames = SCORE_POP_FRAMES;
};
/** 0..1 pop strength for this frame (1 = just landed), and advance the timer. Call once per HUD frame. */
export const scorePop = (): number => {
  if (scorePopFrames <= 0) return 0;
  const t = scorePopFrames / SCORE_POP_FRAMES;
  scorePopFrames--;
  return t;
};

/**
 * DAMAGE FLASH — the "you got hit" red screen-edge vignette pulse (FPS-style). Same module-state shape as
 * the score pop: `applyJuice` kicks it on the hit edge, the scene reads `damageFlash()` each frame to draw
 * a red edge glow that fades over ~0.4s. Presentation-only — never touches the sim.
 */
const DAMAGE_FLASH_FRAMES = 26;
let damageFlashFrames = 0;
export const kickDamageFlash = (): void => {
  damageFlashFrames = DAMAGE_FLASH_FRAMES;
};
/** 0..1 flash strength for this frame (1 = just hit), and advance the timer. Call once per rendered frame. */
export const damageFlash = (): number => {
  if (damageFlashFrames <= 0) return 0;
  const t = damageFlashFrames / DAMAGE_FLASH_FRAMES;
  damageFlashFrames--;
  return t;
};

/**
 * Hit-stop lengths (in RENDER frames the sim is held for). Presentation-only, like the shake: boot.ts
 * skips sim steps for the returned count, which is exactly the pause path — the replay stream stays
 * 1:1 with executed sim ticks, so determinism/banking are untouched. Boss HITS deliberately get no
 * stop (the SCORCH stream lands many hits per second and would stutter-lock the fight).
 */
const STOP_KILL = 3;
const STOP_HURT = 5;
const STOP_BOSS_DOWN = 10;

export const applyJuice = (
  prev: JuiceSnapshot,
  cur: JuiceSnapshot,
  shake: Shake,
  sfx: Sfx,
  music: Music
): number => {
  let stop = 0;
  if (cur.hp < prev.hp) {
    addShake(shake, 14);
    sfx.hurt();
    stop = Math.max(stop, STOP_HURT);
  }
  // "just got hit" edge: i-frames rose from 0 → invFrames (hurtPlayer). Fires on EVERY combat hit,
  // including a laminated Cover hit that costs no hp — kick the red damage-flash vignette (see scene.ts).
  if (prev.inv <= 0 && cur.inv > 0) kickDamageFlash();
  if (cur.foes < prev.foes) {
    addShake(shake, 5);
    sfx.hitFoe();
    stop = Math.max(stop, STOP_KILL);
  }
  if (cur.bossAlive && cur.bossHp < prev.bossHp) {
    addShake(shake, 4);
    sfx.hitFoe();
  }
  if (prev.bossAlive && !cur.bossAlive) {
    addShake(shake, 22); // boss down
    stop = Math.max(stop, STOP_BOSS_DOWN);
  }
  if (cur.bullets > prev.bullets) sfx.shoot();
  if (cur.cardCount < prev.cardCount) sfx.break();
  // score juice: a room cleared → depth rose → the score jumps a full band. Chime + flag the HUD to
  // pop the score readout (a brief scale/colour flash — see drawScore). Kick the shake a touch too.
  if (cur.depth > prev.depth) {
    sfx.scoreUp();
    addShake(shake, 6);
    kickScorePop();
  }
  // the buzz tell: a hovering doodlebug drones (eyes-up!) and falls silent the instant it dives;
  // a boss on the page also keeps the buzz so you feel it even when it drifts off-screen.
  sfx.buzz(cur.buzzing || cur.bossAlive);
  // looping area/boss music (idempotent — only swaps when the selected track changes, so a tear into
  // the same area keeps the song playing; bosses override with the boss track; the Altar is silent).
  music.setTrack(trackForState(cur));
  return stop;
};
