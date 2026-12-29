import { clamp } from "./math";

// ゲーム全体の定数と、定数だけから決まる小さな計算関数。
// 依存先を持たない最下層モジュール。

export const W = 960;
export const H = 600;
export const PLAYER_MAX_HP = 10;

// Balance tuning (2026-12-28 adjustment)
// Weak point = each boss graphic's face: centre offset from the boss origin
// and a radius that fits the drawn face (keeps the enlarged, easy-to-hit
// size from the previous adjustment without spilling past the face).
export const FACE_WEAK: Record<number, { x: number; y: number; r: number }> = {
  1: { x: 0, y: -30, r: 31 }, // TOMOKI face circle r34 at (0,-30)
  2: { x: 0, y: -28, r: 32 }, // KUMA eyes/muzzle area
  3: { x: 0, y: -28, r: 30 }, // MATSUMOTO face circle r33 at (0,-28), rotates
  4: { x: 0, y: -26, r: 30 }, // HONMA face circle r32 at (0,-26)
  5: { x: 0, y: -30, r: 31 }, // Dr.Hayakawa face circle r33 at (0,-30)
};
// Dr.Hayakawa armor shutter (Tama-style appear/hide cycle)
export const ARMOR_VULNERABLE_OPEN = 0.7; // face counts as exposed past this opening
export const ARMOR_PANEL_TOP = -98; // panel top edge, relative to boss origin
export const ARMOR_PANEL_BOTTOM_CLOSED = 52; // panel bottom edge when fully closed
export const ARMOR_PANEL_BOTTOM_OPEN = -72; // panel bottom edge when fully open
export const ARMOR_PANEL_HALF_W = 80;
// Armor hitbox is inset from the drawn shutter panel so it no longer covers
// the weak point: width 160 -> 112, closed height 150 -> 136, fully-open
// height 26 -> 12 (bottom edge sits at -78, clear of the face top at -61).
export const ARMOR_HIT_HALF_W = 56;
export const ARMOR_HIT_TOP = -90; // panel top -98, inset by 8
export const ARMOR_HIT_BOTTOM_INSET = 6; // closed bottom 52 -> 46, open -72 -> -78

export type AttackKind = "spread" | "homing" | "magic" | "laser";
export const ATTACK_LABEL: Record<AttackKind, string> = {
  spread: "散弾",
  homing: "自機追尾弾",
  magic: "魔法陣のタマ",
  laser: "三連レーザー",
};

export function armorTiming(hp: number) {
  const low = hp < 40;
  return {
    hidden: low ? 1.0 : 1.4,
    opening: low ? 0.45 : 0.5,
    exposed: low ? 3.4 : 4.0,
    closing: low ? 0.45 : 0.5,
  };
}
export function armorBottomY(open: number): number {
  return ARMOR_PANEL_BOTTOM_CLOSED + (ARMOR_PANEL_BOTTOM_OPEN - ARMOR_PANEL_BOTTOM_CLOSED) * open;
}
// Hitbox bottom edge follows the shutter's drawn bottom edge (minus inset),
// so the armor判定 rises/shrinks with the opening animation.
export function armorHitBottomY(open: number): number {
  return armorBottomY(open) - ARMOR_HIT_BOTTOM_INSET;
}
export const MAEKEN_DURATION = 3.2; // was 1.8s (x1.78)
export const MAEKEN_STUN = 2.9; // was 1.6s (x1.81)
export const MAEKEN_RADIUS = 112;
// Iwami rush: 10 punches (was 3) at 2 damage each (was 5), so the max
// total is 20 (was 15) — a big chunk, not a one-item kill. The recover
// pause between punches is 0.35s (was 0.65s) for a rapid-fire feel; when
// Iwami turns on the player, the 1.2s post-hit invincibility means at
// most every other punch can land, so it cannot instant-kill.
export const IWAMI_PUNCHES = 10;
export const IWAMI_PUNCH_DAMAGE = 2;
export const IWAMI_RECOVER_SECS = 0.35; // pause between punches
export const IWAMI_DURATION = 20; // long enough for all 10 punches to play out
// Fighting-game facing: Sebastian faces the boss. A 36px deadband around
// the player's x keeps the facing from flickering when the two overlap.
export const FACE_DEADBAND = 36;
export const SHIRATAMA_DURATION = 8;
export const SHIRATAMA_BASE_SPEED = 460;
export const SHIRATAMA_MAX_SPEED = 920; // 2x base, reached after ~6s
export const SHIRATAMA_ACCEL_SECS = 6;
export const KUMA_SHIELD_COUNT = 3; // was 1 (+2)
// Body判定 for every boss: was a r64 circle on the boss origin, which
// covered the face weak point and stopped shots before they reached it.
// Now a smaller r46 circle shifted below the face, inside the drawn body
// ellipse (rx62/ry70); shots on a weak-point lane bypass it entirely.
export const BODY_HIT = { x: 0, y: 18, r: 46 };
// KUMA shield判定: drawn hexagon radius 34, hit circle shrunk to r28
// (about the hexagon's inradius) so only shots that visually hit the
// shield are blocked/converted.
export const KUMA_SHIELD_DRAW_R = 34;
export const KUMA_SHIELD_HIT_R = 28;
// Magic-circle frequency swap (2026-12-28): HONMA used to spawn a throw
// bullet every 1.0/0.75/0.5s (60/80/120 per minute by HP), while
// Dr.Hayakawa's magic attack averaged only ~6/min (~11/min at low HP:
// 2-3 tama on roughly 1 in 3 armor cycles). Now HONMA is the sparse one
// and Hayakawa's magic reveal is the barrage: picked with double weight
// (~45% of cycles instead of ~33%) and firing 7 tama (9 at low HP) in
// quick succession, averaging ~29/min (~46/min at low HP) with a much
// denser burst while the armor is open. Spread/homing selection is
// unchanged otherwise.
// Third round (2026-12-28): HONMA felt too sparse at 5.0/4.0/3.0s
// (12/15/20 per minute), so his interval is shortened to 3.2/2.6/1.9s
// (~19/23/32 per minute) — clearly more tama, still far below the
// original 60/80/120 and below Hayakawa's barrage.
export function honmaMagicInterval(hp: number): number {
  return hp > 30 ? 3.2 : hp > 20 ? 2.6 : 1.9;
}
export const HAYAKAWA_MAGIC_WEIGHT = 2; // vs 1 each for spread/homing
export const HAYAKAWA_MAGIC_SHOTS = 7; // was 2
export const HAYAKAWA_MAGIC_SHOTS_LOW = 9; // was 3 (HP < 40)
export const HAYAKAWA_MAGIC_INTERVAL = 0.42; // was 0.7s between tama
export const HAYAKAWA_MAGIC_INTERVAL_LOW = 0.34;

// Boss attack upgrades (2026-12-28, second round)
// TOMOKI: was 1 aimed shot every 1.05s (0.62s under 20 HP). Now HP<20 fires
// a 3-stage rapid burst (0.14s apart, 1.15s cycle) and HP<10 a 5-stage
// burst (0.11s apart, 1.05s cycle) — a visible machine-gun volley, with a
// dodgeable gap between bursts.
export function tomokiBurst(hp: number): { stages: number; gap: number; cycle: number; speed: number } {
  if (hp < 10) return { stages: 5, gap: 0.11, cycle: 1.05, speed: 360 };
  if (hp < 20) return { stages: 3, gap: 0.14, cycle: 1.15, speed: 335 };
  return { stages: 1, gap: 0, cycle: 1.05, speed: 265 };
}
// KUMA: each shield shot is randomly a normal bullet or a homing bullet
// (50/50). Fire cadence unchanged (0.75/0.55/0.38s by HP phase); homing
// shots are slower (225 vs 285) with the usual capped turn rate.
export const KUMA_HOMING_CHANCE = 0.5;
export const KUMA_HOMING_SPEED = 225;
// MATSUMOTO (third round): no longer parked on the right with an
// occasional forward charge — he now roams the whole field edge to edge.
// He steers toward random waypoints (biased toward the edges, always a
// long traverse away) with velocity easing, so paths curve in big arcs
// across the full 105..855 x 100..500 area, bouncing off the bounds.
// He keeps firing aimed shots the whole time (0.85s interval, 0.55s
// 3-way under 20 HP), and every 5-8s (4-6.5s under 20 HP) he brakes,
// telegraphs 0.55s with a dashed line to the player's locked position,
// then dashes straight at it at 850px/s before resuming the roam.
// Roam speed rises as HP falls: 300 -> 360 (HP<30) -> 430 (HP<20).
export const MATSUMOTO_BOUNDS = { minX: 105, maxX: 855, minY: 100, maxY: 500 };
export const MATSUMOTO_DASH_TELEGRAPH = 0.55;
export const MATSUMOTO_DASH_SPEED = 850;
export function matsumotoSpeed(hp: number): number {
  return hp < 20 ? 430 : hp < 30 ? 360 : 300;
}
export function matsumotoFireInterval(hp: number): number {
  return hp < 20 ? 0.55 : 0.85;
}
export function pickRoamTarget(boss: { x: number; y: number; roamX: number; roamY: number }): void {
  const b = MATSUMOTO_BOUNDS;
  let bestX = b.minX;
  let bestY = b.minY;
  let bestD = -1;
  for (let i = 0; i < 10; i++) {
    let cx: number;
    let cy: number;
    if (Math.random() < 0.65) {
      // edge-biased: hug one of the four sides so he reaches the extremes
      const side = Math.floor(Math.random() * 4);
      const alongX = b.minX + Math.random() * (b.maxX - b.minX);
      const alongY = b.minY + Math.random() * (b.maxY - b.minY);
      const inset = Math.random() * 45;
      cx = side === 0 ? b.minX + inset : side === 1 ? b.maxX - inset : alongX;
      cy = side === 2 ? b.minY + inset : side === 3 ? b.maxY - inset : alongY;
    } else {
      cx = b.minX + Math.random() * (b.maxX - b.minX);
      cy = b.minY + Math.random() * (b.maxY - b.minY);
    }
    const d = Math.hypot(cx - boss.x, cy - boss.y);
    if (d > bestD) { bestD = d; bestX = cx; bestY = cy; }
    if (d > 430) break; // long traverse found: take it
  }
  boss.roamX = bestX;
  boss.roamY = bestY;
}
// Dr.Hayakawa homing attack: 3 shots (4 at low HP) -> 9 shots, staggered
// every 0.32s (0.28s at low HP) so all 9 leave while the armor is open.
// Third round: speed raised 188 -> 285px/s (x1.52; 320 at low HP) so they
// feel clearly faster. The capped turn rate (1.9 rad/s) is unchanged, so
// a sharp direction change still shakes them off.
export const HAYAKAWA_HOMING_SHOTS = 9;
export const HAYAKAWA_HOMING_INTERVAL = 0.32;
export const HAYAKAWA_HOMING_INTERVAL_LOW = 0.28;
export const HAYAKAWA_HOMING_SPEED = 285; // was 188
export const HAYAKAWA_HOMING_SPEED_LOW = 320;
// Magic-circle tama (HONMA + Hayakawa): destructible with 3 player-bullet
// hits (was indestructible). Orca bullets count; items do not.
export const THROW_HP = 3;
export const THROW_R = 27;
// Boss repositioning (2026-12-28): Dr.Hayakawa slides between three
// anchors (left/centre/right) while his armor is closed, arriving before
// the shutter opens. Each cycle he stays put with 20% probability and
// moves to one of the other two anchors otherwise (80% move chance, so
// the repositioning is clearly felt). HONMA now also drifts left/right:
// x = 490 + 290*sin(2*pi*t/14 + 1.1), i.e. 200..780 over a slow 14s
// period, phase-shifted against his vertical sine for an elliptical path.
// Both bosses generate/launch attacks toward the player's side:
// side = sign(player.x - boss.x), so a boss on the left spawns magic
// circles and fires tama/bullets to the right, and vice versa.
export const HAYAKAWA_ANCHORS = [200, 480, 760];
export const HAYAKAWA_ANCHOR_LABELS = ["左", "中央", "右"];
export const HAYAKAWA_STAY_CHANCE = 0.2;
export const HONMA_CENTER_X = 490;
export const HONMA_X_AMP = 290; // x range 200..780
export const HONMA_X_PERIOD = 14; // seconds per full left-right cycle
export const HONMA_X_PHASE = 1.1; // offset vs the vertical sine (elliptical path)
export const BOSS_FACE_DEADBAND = 20;
export function honmaX(t: number): number {
  return HONMA_CENTER_X + Math.sin((t / HONMA_X_PERIOD) * Math.PI * 2 + HONMA_X_PHASE) * HONMA_X_AMP;
}
export function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}
// Weak-point blink (2026-12-29): every boss's face weak point breathes
// gently — glow alpha/blur and ring alpha follow a 1.8s sine so the
// eyes/mouth stay visible underneath. Dr.Hayakawa only blinks while his
// face is exposed (armor open), same condition as the glow itself.
export const WEAK_BLINK_PERIOD = 1.8; // seconds per breath
export function weakBlinkPhase(t: number): number {
  return (Math.sin((t / WEAK_BLINK_PERIOD) * Math.PI * 2) + 1) / 2; // 0..1
}
// Player-bullet colours, shared by the shots themselves and by the
// falling bullets they turn into when deflected by armor/body/shield
// (2026-12-29: falling bullets keep the player's yellow instead of
// turning enemy-red; behaviour and hit判定 are unchanged).
export const PLAYER_BULLET_FILL = "#ffe66d";
export const PLAYER_BULLET_GLOW = "#ffd32a";
export const PLAYER_BULLET_CORE = "#fff7d6";
// HONMA laser (2026-12-29): a new attack alongside the magic-circle
// tama. Every 9s (8s under 31 HP, 7s under 21 HP) he charges for 0.9s,
// tracking the player with a thin red dashed aim line; the direction
// locks 0.2s before firing so it can be dodged, then a 26px-wide beam
// (white core, cyan glow) fires for 0.7s toward the player's side,
// reaching the screen edge. Touching it deals 1 damage under the usual
// 1.2s post-hit invincibility. His drift pauses while charging/firing
// so the beam stays attached and does not sweep; a maeken stun pauses
// the charge (and using maeken cancels the laser outright).
export function honmaLaserInterval(hp: number): number {
  return hp > 30 ? 9 : hp > 20 ? 8 : 7;
}
export const HONMA_LASER_CHARGE = 0.9; // seconds of telegraph before firing
export const HONMA_LASER_LOCK_BEFORE = 0.2; // aim locks this long before firing
export const HONMA_LASER_DURATION = 0.7; // seconds the beam stays out
export const HONMA_LASER_WIDTH = 26; // beam body width in px
export const HONMA_LASER_FIRST_CD = 5; // first laser comes a bit sooner
// Dr.Hayakawa triple laser (2026-12-29): the 4th reveal attack, picked
// with the same weight as spread/homing (magic keeps its double weight,
// and repeating the previous attack stays unlikely). Unlike HONMA's
// aimed beam, the 3 directions are random inside a +-50 degree fan
// centred on the player's direction at telegraph start, at least 18
// degrees apart so there are always gaps to slip into. The directions
// are fixed for the whole 0.8s telegraph (no tracking); then all three
// 20px magenta beams fire together for 0.7s. Touching any of them deals
// 1 damage under the usual 1.2s invincibility. His vertical drift and
// sprite facing pause while charging/firing so the beams stay attached
// and do not sweep; a maeken stun pauses the charge and using maeken
// cancels the laser outright (same as HONMA's).
export const HAYAKAWA_LASER_WEIGHT = 1; // same as spread/homing; magic is 2
export const HAYAKAWA_LASER_COUNT = 3;
export const HAYAKAWA_LASER_CHARGE = 0.8; // seconds of aim-line telegraph
export const HAYAKAWA_LASER_DURATION = 0.7; // seconds the beams stay out
export const HAYAKAWA_LASER_WIDTH = 20; // beam body width in px (HONMA: 26)
export const HAYAKAWA_LASER_FAN_DEG = 50; // +-50 degrees around the player direction
export const HAYAKAWA_LASER_MIN_GAP_DEG = 18; // minimum angle between beams
export function pickHayakawaLaserAngles(center: number): number[] {
  // Random sorted offsets in [-fan, +fan] with >= minGap between beams:
  // share the slack (fan*2 - (count-1)*minGap) randomly between the two
  // edge margins and the extra gaps, via normalised exponentials.
  const fan = (HAYAKAWA_LASER_FAN_DEG * Math.PI) / 180;
  const minGap = (HAYAKAWA_LASER_MIN_GAP_DEG * Math.PI) / 180;
  const slack = fan * 2 - (HAYAKAWA_LASER_COUNT - 1) * minGap;
  const raw = Array.from({ length: HAYAKAWA_LASER_COUNT + 1 }, () => -Math.log(1 - Math.random()));
  const total = raw.reduce((a, b) => a + b, 0) || 1;
  const gaps = raw.map((v) => (v / total) * slack);
  const angles: number[] = [];
  let offset = -fan + (gaps[0] ?? 0);
  for (let i = 0; i < HAYAKAWA_LASER_COUNT; i++) {
    angles.push(center + offset);
    offset += minGap + (gaps[i + 1] ?? 0);
  }
  return angles;
}
