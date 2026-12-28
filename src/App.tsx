import { useCallback, useEffect, useRef, useState } from "react";
import { sound } from "./audio";
import {
  applyClear,
  applySettings,
  loadState,
  persistState,
  type GameState,
  type ItemId,
} from "./storage";

// ---------------------------------------------------------------------------
// MyUnity2DGame — web recreation of the Unity 2019 boss-battle shooter.
// Standalone browser edition: progress is saved in localStorage (see
// storage.ts); no server is required.
// Logical play field is 960x600 (the original's assumed resolution).
// Original image/audio assets are not embedded; sprites are drawn on Canvas
// and sounds are synthesized with Web Audio.
// ---------------------------------------------------------------------------

const W = 960;
const H = 600;
const PLAYER_MAX_HP = 10;

// Balance tuning (2026-12-28 adjustment)
// Weak point = each boss graphic's face: centre offset from the boss origin
// and a radius that fits the drawn face (keeps the enlarged, easy-to-hit
// size from the previous adjustment without spilling past the face).
const FACE_WEAK: Record<number, { x: number; y: number; r: number }> = {
  1: { x: 0, y: -30, r: 31 }, // TOMOKI face circle r34 at (0,-30)
  2: { x: 0, y: -28, r: 32 }, // KUMA eyes/muzzle area
  3: { x: 0, y: -28, r: 30 }, // MATSUMOTO face circle r33 at (0,-28), rotates
  4: { x: 0, y: -26, r: 30 }, // HONMA face circle r32 at (0,-26)
  5: { x: 0, y: -30, r: 31 }, // Dr.Hayakawa face circle r33 at (0,-30)
};
// Dr.Hayakawa armor shutter (Tama-style appear/hide cycle)
const ARMOR_VULNERABLE_OPEN = 0.7; // face counts as exposed past this opening
const ARMOR_PANEL_TOP = -98; // panel top edge, relative to boss origin
const ARMOR_PANEL_BOTTOM_CLOSED = 52; // panel bottom edge when fully closed
const ARMOR_PANEL_BOTTOM_OPEN = -72; // panel bottom edge when fully open
const ARMOR_PANEL_HALF_W = 80;
// Armor hitbox is inset from the drawn shutter panel so it no longer covers
// the weak point: width 160 -> 112, closed height 150 -> 136, fully-open
// height 26 -> 12 (bottom edge sits at -78, clear of the face top at -61).
const ARMOR_HIT_HALF_W = 56;
const ARMOR_HIT_TOP = -90; // panel top -98, inset by 8
const ARMOR_HIT_BOTTOM_INSET = 6; // closed bottom 52 -> 46, open -72 -> -78

type AttackKind = "spread" | "homing" | "magic" | "laser";
const ATTACK_LABEL: Record<AttackKind, string> = {
  spread: "散弾",
  homing: "自機追尾弾",
  magic: "魔法陣のタマ",
  laser: "三連レーザー",
};

function armorTiming(hp: number) {
  const low = hp < 40;
  return {
    hidden: low ? 1.0 : 1.4,
    opening: low ? 0.45 : 0.5,
    exposed: low ? 3.4 : 4.0,
    closing: low ? 0.45 : 0.5,
  };
}
function armorBottomY(open: number): number {
  return ARMOR_PANEL_BOTTOM_CLOSED + (ARMOR_PANEL_BOTTOM_OPEN - ARMOR_PANEL_BOTTOM_CLOSED) * open;
}
// Hitbox bottom edge follows the shutter's drawn bottom edge (minus inset),
// so the armor判定 rises/shrinks with the opening animation.
function armorHitBottomY(open: number): number {
  return armorBottomY(open) - ARMOR_HIT_BOTTOM_INSET;
}
const MAEKEN_DURATION = 3.2; // was 1.8s (x1.78)
const MAEKEN_STUN = 2.9; // was 1.6s (x1.81)
const MAEKEN_RADIUS = 112;
// Iwami rush: 10 punches (was 3) at 2 damage each (was 5), so the max
// total is 20 (was 15) — a big chunk, not a one-item kill. The recover
// pause between punches is 0.35s (was 0.65s) for a rapid-fire feel; when
// Iwami turns on the player, the 1.2s post-hit invincibility means at
// most every other punch can land, so it cannot instant-kill.
const IWAMI_PUNCHES = 10;
const IWAMI_PUNCH_DAMAGE = 2;
const IWAMI_RECOVER_SECS = 0.35; // pause between punches
const IWAMI_DURATION = 20; // long enough for all 10 punches to play out
// Fighting-game facing: Sebastian faces the boss. A 36px deadband around
// the player's x keeps the facing from flickering when the two overlap.
const FACE_DEADBAND = 36;
const SHIRATAMA_DURATION = 8;
const SHIRATAMA_BASE_SPEED = 460;
const SHIRATAMA_MAX_SPEED = 920; // 2x base, reached after ~6s
const SHIRATAMA_ACCEL_SECS = 6;
const KUMA_SHIELD_COUNT = 3; // was 1 (+2)
// Body判定 for every boss: was a r64 circle on the boss origin, which
// covered the face weak point and stopped shots before they reached it.
// Now a smaller r46 circle shifted below the face, inside the drawn body
// ellipse (rx62/ry70); shots on a weak-point lane bypass it entirely.
const BODY_HIT = { x: 0, y: 18, r: 46 };
// KUMA shield判定: drawn hexagon radius 34, hit circle shrunk to r28
// (about the hexagon's inradius) so only shots that visually hit the
// shield are blocked/converted.
const KUMA_SHIELD_DRAW_R = 34;
const KUMA_SHIELD_HIT_R = 28;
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
function honmaMagicInterval(hp: number): number {
  return hp > 30 ? 3.2 : hp > 20 ? 2.6 : 1.9;
}
const HAYAKAWA_MAGIC_WEIGHT = 2; // vs 1 each for spread/homing
const HAYAKAWA_MAGIC_SHOTS = 7; // was 2
const HAYAKAWA_MAGIC_SHOTS_LOW = 9; // was 3 (HP < 40)
const HAYAKAWA_MAGIC_INTERVAL = 0.42; // was 0.7s between tama
const HAYAKAWA_MAGIC_INTERVAL_LOW = 0.34;

// Boss attack upgrades (2026-12-28, second round)
// TOMOKI: was 1 aimed shot every 1.05s (0.62s under 20 HP). Now HP<20 fires
// a 3-stage rapid burst (0.14s apart, 1.15s cycle) and HP<10 a 5-stage
// burst (0.11s apart, 1.05s cycle) — a visible machine-gun volley, with a
// dodgeable gap between bursts.
function tomokiBurst(hp: number): { stages: number; gap: number; cycle: number; speed: number } {
  if (hp < 10) return { stages: 5, gap: 0.11, cycle: 1.05, speed: 360 };
  if (hp < 20) return { stages: 3, gap: 0.14, cycle: 1.15, speed: 335 };
  return { stages: 1, gap: 0, cycle: 1.05, speed: 265 };
}
// KUMA: each shield shot is randomly a normal bullet or a homing bullet
// (50/50). Fire cadence unchanged (0.75/0.55/0.38s by HP phase); homing
// shots are slower (225 vs 285) with the usual capped turn rate.
const KUMA_HOMING_CHANCE = 0.5;
const KUMA_HOMING_SPEED = 225;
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
const MATSUMOTO_BOUNDS = { minX: 105, maxX: 855, minY: 100, maxY: 500 };
const MATSUMOTO_DASH_TELEGRAPH = 0.55;
const MATSUMOTO_DASH_SPEED = 850;
function matsumotoSpeed(hp: number): number {
  return hp < 20 ? 430 : hp < 30 ? 360 : 300;
}
function matsumotoFireInterval(hp: number): number {
  return hp < 20 ? 0.55 : 0.85;
}
function pickRoamTarget(boss: { x: number; y: number; roamX: number; roamY: number }): void {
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
const HAYAKAWA_HOMING_SHOTS = 9;
const HAYAKAWA_HOMING_INTERVAL = 0.32;
const HAYAKAWA_HOMING_INTERVAL_LOW = 0.28;
const HAYAKAWA_HOMING_SPEED = 285; // was 188
const HAYAKAWA_HOMING_SPEED_LOW = 320;
// Magic-circle tama (HONMA + Hayakawa): destructible with 3 player-bullet
// hits (was indestructible). Orca bullets count; items do not.
const THROW_HP = 3;
const THROW_R = 27;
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
const HAYAKAWA_ANCHORS = [200, 480, 760];
const HAYAKAWA_ANCHOR_LABELS = ["左", "中央", "右"];
const HAYAKAWA_STAY_CHANCE = 0.2;
const HONMA_CENTER_X = 490;
const HONMA_X_AMP = 290; // x range 200..780
const HONMA_X_PERIOD = 14; // seconds per full left-right cycle
const HONMA_X_PHASE = 1.1; // offset vs the vertical sine (elliptical path)
const BOSS_FACE_DEADBAND = 20;
function honmaX(t: number): number {
  return HONMA_CENTER_X + Math.sin((t / HONMA_X_PERIOD) * Math.PI * 2 + HONMA_X_PHASE) * HONMA_X_AMP;
}
function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}
// Weak-point blink (2026-12-29): every boss's face weak point breathes
// gently — glow alpha/blur and ring alpha follow a 1.8s sine so the
// eyes/mouth stay visible underneath. Dr.Hayakawa only blinks while his
// face is exposed (armor open), same condition as the glow itself.
const WEAK_BLINK_PERIOD = 1.8; // seconds per breath
function weakBlinkPhase(t: number): number {
  return (Math.sin((t / WEAK_BLINK_PERIOD) * Math.PI * 2) + 1) / 2; // 0..1
}
// Player-bullet colours, shared by the shots themselves and by the
// falling bullets they turn into when deflected by armor/body/shield
// (2026-12-29: falling bullets keep the player's yellow instead of
// turning enemy-red; behaviour and hit判定 are unchanged).
const PLAYER_BULLET_FILL = "#ffe66d";
const PLAYER_BULLET_GLOW = "#ffd32a";
const PLAYER_BULLET_CORE = "#fff7d6";
// HONMA laser (2026-12-29): a new attack alongside the magic-circle
// tama. Every 9s (8s under 31 HP, 7s under 21 HP) he charges for 0.9s,
// tracking the player with a thin red dashed aim line; the direction
// locks 0.2s before firing so it can be dodged, then a 26px-wide beam
// (white core, cyan glow) fires for 0.7s toward the player's side,
// reaching the screen edge. Touching it deals 1 damage under the usual
// 1.2s post-hit invincibility. His drift pauses while charging/firing
// so the beam stays attached and does not sweep; a maeken stun pauses
// the charge (and using maeken cancels the laser outright).
function honmaLaserInterval(hp: number): number {
  return hp > 30 ? 9 : hp > 20 ? 8 : 7;
}
const HONMA_LASER_CHARGE = 0.9; // seconds of telegraph before firing
const HONMA_LASER_LOCK_BEFORE = 0.2; // aim locks this long before firing
const HONMA_LASER_DURATION = 0.7; // seconds the beam stays out
const HONMA_LASER_WIDTH = 26; // beam body width in px
const HONMA_LASER_FIRST_CD = 5; // first laser comes a bit sooner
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
const HAYAKAWA_LASER_WEIGHT = 1; // same as spread/homing; magic is 2
const HAYAKAWA_LASER_COUNT = 3;
const HAYAKAWA_LASER_CHARGE = 0.8; // seconds of aim-line telegraph
const HAYAKAWA_LASER_DURATION = 0.7; // seconds the beams stay out
const HAYAKAWA_LASER_WIDTH = 20; // beam body width in px (HONMA: 26)
const HAYAKAWA_LASER_FAN_DEG = 50; // +-50 degrees around the player direction
const HAYAKAWA_LASER_MIN_GAP_DEG = 18; // minimum angle between beams
function pickHayakawaLaserAngles(center: number): number[] {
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

type Screen = "stages" | "items" | "battle";

interface StageDef {
  n: number;
  label: string;
  title: string;
  bossName: string;
  hp: number;
  color: string;
  desc: string;
}

const STAGES: StageDef[] = [
  { n: 1, label: "BATTLE 1", title: "先鋒", bossName: "TOMOKI", hp: 50, color: "#ff4757", desc: "上下に揺れながら狙い撃ち。HP20未満で3段連射、HP10未満で5段連射になる。" },
  { n: 2, label: "BATTLE 2", title: "次鋒", bossName: "KUMA", hp: 50, color: "#e08a3c", desc: "3個の回転シールドが通常弾か追尾弾（紫のダイヤ）をランダムに撃ってくる。シールドは弾を弾く。" },
  { n: 3, label: "BATTLE 3", title: "中堅", bossName: "MATSUMOTO", hp: 50, color: "#a55eea", desc: "回転しながら画面の端から端まで縦横無尽に動き回り、移動中も撃ってくる。時々狙いを定めて突進（予兆あり）。HPが減ると移動も射撃も速くなる。" },
  { n: 4, label: "BATTLE 4", title: "参謀", bossName: "HONMA", hp: 50, color: "#22d3ee", desc: "上下左右にゆっくり往復しながら魔法陣から投擲弾を生成。魔法陣はセバスチャンのいる側に現れ、タマもそちらへ飛んでくる。タマは自機弾3発で破壊できる。時々チャージして太いレーザーも撃ってくる（赤い照準線が出たら線から逃げよう）。HPが減ると生成もレーザーも速くなる。" },
  { n: 5, label: "FINAL BATTLE", title: "最終戦", bossName: "Dr.Hayakawa", hp: 100, color: "#f4f6ff", desc: "装甲が閉まっている間に右・中央・左へランダムに移動し、顔が現れた時だけ弱点が通る。現れるたび散弾・高速追尾弾9発・大量の魔法陣のタマ（自機弾3発で破壊可）・三連レーザー（セバスチャンのいる向きへランダムな3方向。照準線の隙間へ逃げよう）からランダム攻撃。攻撃はセバスチャンのいる側へ出る。HP100。" },
];

interface ItemDef {
  id: ItemId;
  name: string;
  emoji: string;
  desc: string;
}

const ITEMS: ItemDef[] = [
  { id: "shiratama", name: "シラタマ", emoji: "🍡", desc: "ボム。画面内を跳ね回り、ボスに当たるたび継続ダメージ（8秒間）。自分にも命中するので注意。だんだん加速して最大2倍速になる。" },
  { id: "maeken", name: "マエケン", emoji: "🔯", desc: "魔法陣バリアを3.2秒間展開。敵弾を消し続け、ボスの攻撃を止める。" },
  { id: "orca", name: "オルカ", emoji: "🐋", desc: "シャチが追従して一緒に撃つ。射撃間隔が0.3秒→0.1秒に短縮（15秒間）。" },
  { id: "masuda", name: "マスダ", emoji: "👼", desc: "天使が回復エリアを展開。エリア内にいると少しずつ回復（8秒間）。" },
  { id: "iwami", name: "イワミ", emoji: "👊", desc: "10回パンチのラッシュで攻撃（1回2ダメージ）。ミルクティーに触れるとボスへ、触れないと…自分へ襲ってくる。" },
];

function itemName(id: ItemId): string {
  return ITEMS.find((i) => i.id === id)?.name ?? id;
}

// ---------------------------------------------------------------------------
// Engine types
// ---------------------------------------------------------------------------

interface Bullet {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  converted: boolean;
  homing: boolean;
  life: number;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface Drop {
  active: boolean;
  kind: "coffee" | "milktea";
  x: number;
  y: number;
  sway: number;
}

interface ThrowBullet {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  launched: boolean;
  splitCd: number;
  rot45: boolean;
  hp: number;
  flash: number;
}

interface Support {
  active: boolean;
  kind: ItemId;
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  mode: string;
  tick: number;
  punchesLeft: number;
  face: 1 | -1;
}

interface Engine {
  t: number;
  player: { x: number; y: number; tx: number; ty: number; hp: number; inv: number; fireCd: number; firing: boolean; face: 1 | -1 };
  boss: {
    x: number; y: number; hp: number; maxHp: number; fireCd: number; stun: number;
    dirY: number; turnCd: number; shieldAngle: number; shieldDir: number; shieldFlipCd: number; shieldShotIdx: number;
    unitAngle: number; flash: number;
    armorPhase: "hidden" | "opening" | "exposed" | "closing";
    armorT: number; armorOpen: number;
    attackKind: AttackKind | null; lastAttack: AttackKind | null;
    attackCd: number; attackShots: number;
    burstLeft: number; burstCd: number;
    roamX: number; roamY: number; velX: number; velY: number;
    dashPhase: "none" | "telegraph" | "dashing";
    dashT: number; dashCd: number; dashX: number; dashY: number;
    face: 1 | -1; // side the player is on (HONMA/Hayakawa sprite mirror)
    anchorIdx: number; slideFromX: number; slideToX: number; // Hayakawa anchors
    driftT: number; // HONMA drift clock (pauses while his laser is out)
    laserPhase: "idle" | "charge" | "fire";
    laserCd: number; laserT: number; laserAngle: number; laserLocked: boolean;
    triLaserPhase: "idle" | "charge" | "fire"; // Hayakawa triple laser
    triLaserT: number; triLaserAngles: number[];
    triLaserOx: number; triLaserOy: number; // frozen muzzle point
  };
  pBullets: Bullet[];
  eBullets: Bullet[];
  particles: Particle[];
  drops: Drop[];
  throws: ThrowBullet[];
  support: Support;
  itemUsed: boolean;
  dropTimer: number;
  shake: number;
  result: "win" | "lose" | null;
  paused: boolean;
  message: string;
  messageT: number;
  keys: Set<string>;
  stars: { x: number; y: number; s: number; tw: number }[];
}

function makePool<T>(n: number, make: () => T): T[] {
  return Array.from({ length: n }, make);
}

function newEngine(stage: StageDef): Engine {
  return {
    t: 0,
    player: { x: 150, y: 300, tx: 150, ty: 300, hp: PLAYER_MAX_HP, inv: 0, fireCd: 0, firing: false, face: 1 },
    boss: {
      x: stage.n === 5 ? 760 : stage.n === 4 ? honmaX(0) : 790,
      y: 300, hp: stage.hp, maxHp: stage.hp, fireCd: 1.2, stun: 0,
      dirY: 1, turnCd: 2, shieldAngle: 0, shieldDir: 1, shieldFlipCd: 7, shieldShotIdx: 0,
      unitAngle: 0, flash: 0,
      armorPhase: "hidden", armorT: 0.5, armorOpen: 0,
      attackKind: null, lastAttack: null, attackCd: 0, attackShots: 0,
      burstLeft: 0, burstCd: 0,
      roamX: 150, roamY: 130, velX: 0, velY: 0,
      dashPhase: "none", dashT: 0, dashCd: 5 + Math.random() * 3, dashX: 300, dashY: 300,
      face: -1, anchorIdx: 2, slideFromX: 760, slideToX: 760,
      driftT: 0,
      laserPhase: "idle", laserCd: HONMA_LASER_FIRST_CD, laserT: 0,
      laserAngle: Math.PI, laserLocked: false,
      triLaserPhase: "idle", triLaserT: 0, triLaserAngles: [],
      triLaserOx: 0, triLaserOy: 0,
    },
    pBullets: makePool(160, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, r: 6, converted: false, homing: false, life: 0 })),
    eBullets: makePool(400, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, r: 7, converted: false, homing: false, life: 0 })),
    particles: makePool(240, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, color: "#fff", size: 3 })),
    drops: makePool(6, () => ({ active: false, kind: "coffee" as const, x: 0, y: 0, sway: 0 })),
    throws: makePool(24, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, age: 0, launched: false, splitCd: 0, rot45: false, hp: THROW_HP, flash: 0 })),
    support: { active: false, kind: "shiratama", t: 0, x: 0, y: 0, vx: 0, vy: 0, mode: "", tick: 0, punchesLeft: 0, face: 1 },
    itemUsed: false,
    dropTimer: 4 + Math.random() * 6,
    shake: 0,
    result: null,
    paused: false,
    message: "",
    messageT: 0,
    keys: new Set(),
    stars: makePool(110, () => ({ x: Math.random() * W, y: Math.random() * H, s: Math.random() * 1.8 + 0.4, tw: Math.random() * Math.PI * 2 })),
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const dist2 = (x1: number, y1: number, x2: number, y2: number) => (x1 - x2) ** 2 + (y1 - y2) ** 2;
// Distance from a point to a segment (HONMA laser hit判定).
function distToSegment(
  px: number, py: number, ax: number, ay: number, bx: number, by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

interface Hud {
  playerHp: number;
  bossHp: number;
  itemUsed: boolean;
  result: "win" | "lose" | null;
  paused: boolean;
  message: string;
}

// ---------------------------------------------------------------------------
// Battle screen
// ---------------------------------------------------------------------------

function Battle(props: {
  stage: StageDef;
  item: ItemId;
  muted: boolean;
  onToggleMute: () => void;
  onClear: (stage: number) => void;
  onRetry: () => void;
  onNext: (() => void) | null;
  onExit: () => void;
}) {
  const { stage, item } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  if (!engineRef.current) engineRef.current = newEngine(stage);
  const clearSentRef = useRef(false);
  const [hud, setHud] = useState<Hud>({
    playerHp: PLAYER_MAX_HP, bossHp: stage.hp, itemUsed: false, result: null, paused: false, message: "",
  });
  const hudRef = useRef(hud);
  const propsRef = useRef(props);
  propsRef.current = props;

  const syncHud = useCallback(() => {
    const g = engineRef.current;
    if (!g) return;
    const next: Hud = {
      playerHp: g.player.hp,
      bossHp: Math.max(0, g.boss.hp),
      itemUsed: g.itemUsed,
      result: g.result,
      paused: g.paused,
      message: g.messageT > 0 ? g.message : "",
    };
    const prev = hudRef.current;
    if (
      prev.playerHp !== next.playerHp || prev.bossHp !== next.bossHp ||
      prev.itemUsed !== next.itemUsed || prev.result !== next.result ||
      prev.paused !== next.paused || prev.message !== next.message
    ) {
      hudRef.current = next;
      setHud(next);
    }
  }, []);

  const say = useCallback((g: Engine, text: string, secs = 2.4) => {
    g.message = text;
    g.messageT = secs;
  }, []);

  const burst = useCallback((g: Engine, x: number, y: number, color: string, count: number, speed = 220) => {
    let spawned = 0;
    for (const p of g.particles) {
      if (spawned >= count) break;
      if (p.active) continue;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      p.active = true; p.x = x; p.y = y;
      p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
      p.maxLife = p.life = 0.35 + Math.random() * 0.45;
      p.color = color; p.size = 2 + Math.random() * 3.5;
      spawned++;
    }
  }, []);

  const spawnEBullet = useCallback((g: Engine, x: number, y: number, vx: number, vy: number, r = 7, converted = false) => {
    const b = g.eBullets.find((bb) => !bb.active);
    if (!b) return;
    b.active = true; b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.r = r; b.converted = converted;
    b.homing = false; b.life = 0;
  }, []);

  const spawnHoming = useCallback((g: Engine, x: number, y: number, angle: number, speed: number, life = 4.5) => {
    const b = g.eBullets.find((bb) => !bb.active);
    if (!b) return;
    b.active = true; b.x = x; b.y = y;
    b.vx = Math.cos(angle) * speed; b.vy = Math.sin(angle) * speed;
    b.r = 9; b.converted = false; b.homing = true; b.life = life;
  }, []);

  const damageBoss = useCallback((g: Engine, amount: number, x: number, y: number): boolean => {
    if (g.result) return false;
    // Dr.Hayakawa: no damage while the armor shutter hides his face.
    if (stage.n === 5 && g.boss.armorOpen < ARMOR_VULNERABLE_OPEN) {
      burst(g, x, y, "#ffe66d", 10, 200);
      burst(g, x, y, "#8fa3c8", 6, 140);
      sound.deflect();
      return false;
    }
    g.boss.hp -= amount;
    g.boss.flash = 0.12;
    burst(g, x, y, "#ffd32a", 8, 180);
    sound.bossHit();
    if (g.boss.hp <= 0) {
      g.boss.hp = 0;
      g.result = "win";
      g.shake = 14;
      burst(g, g.boss.x, g.boss.y, stage.color, 70, 380);
      burst(g, g.boss.x, g.boss.y, "#ffffff", 40, 260);
      sound.explosion();
      sound.stopBgm();
      window.setTimeout(() => sound.win(), 350);
      if (!clearSentRef.current) {
        clearSentRef.current = true;
        propsRef.current.onClear(stage.n);
      }
    }
    return true;
  }, [burst, stage]);

  const damagePlayer = useCallback((g: Engine) => {
    if (g.result || g.player.inv > 0) return;
    g.player.hp -= 1;
    g.player.inv = 1.2; // improvement: post-hit invincibility (original drained HP every frame)
    g.shake = Math.max(g.shake, 8);
    burst(g, g.player.x, g.player.y, "#ff4757", 18, 260);
    sound.playerHit();
    if (g.player.hp <= 0) {
      g.player.hp = 0;
      g.result = "lose";
      burst(g, g.player.x, g.player.y, "#8fa3c8", 60, 340);
      sound.explosion();
      sound.stopBgm();
      window.setTimeout(() => sound.lose(), 350);
    }
  }, [burst]);

  const useItem = useCallback(() => {
    const g = engineRef.current;
    if (!g || g.itemUsed || g.result || g.paused) return;
    g.itemUsed = true;
    const s = g.support;
    s.active = true;
    s.kind = item;
    s.tick = 0;
    sound.unlock();
    sound.itemUse();
    const face = g.player.face;
    s.face = face;
    if (item === "shiratama") {
      s.t = SHIRATAMA_DURATION; s.x = g.player.x + 60 * face; s.y = g.player.y;
      const a = face === 1 ? -0.6 + Math.random() * 0.4 : Math.PI + 0.6 - Math.random() * 0.4;
      s.vx = Math.cos(a) * SHIRATAMA_BASE_SPEED; s.vy = Math.sin(a) * SHIRATAMA_BASE_SPEED;
      say(g, "シラタマ発射！自分にも当たるので注意！");
    } else if (item === "maeken") {
      s.t = MAEKEN_DURATION; s.x = g.player.x; s.y = g.player.y;
      let cleared = 0;
      for (const b of g.eBullets) if (b.active) { b.active = false; cleared++; }
      for (const th of g.throws) if (th.active && th.launched) th.active = false;
      g.boss.stun = Math.max(g.boss.stun, MAEKEN_STUN);
      // the barrier also stops both lasers outright (charge or firing)
      g.boss.laserPhase = "idle";
      g.boss.laserLocked = false;
      g.boss.laserCd = Math.max(g.boss.laserCd, honmaLaserInterval(g.boss.hp));
      g.boss.triLaserPhase = "idle";
      g.boss.triLaserT = 0;
      g.boss.triLaserAngles = [];
      say(g, `マエケンのバリア！敵弾${cleared}発を消去！（${MAEKEN_DURATION}秒）`);
    } else if (item === "orca") {
      s.t = 15; s.x = g.player.x - 56 * face; s.y = g.player.y + 58;
      say(g, "オルカ参戦！射撃間隔0.1秒！");
    } else if (item === "masuda") {
      s.t = 8; s.x = g.player.x; s.y = g.player.y;
      say(g, "マスダの回復エリア！中に入って回復しよう");
    } else {
      // iwami: seeks milk tea if present, otherwise turns on the player
      const tea = g.drops.find((d) => d.active && d.kind === "milktea");
      s.t = IWAMI_DURATION; s.x = g.player.x + 40 * face; s.y = g.player.y - 40;
      s.punchesLeft = IWAMI_PUNCHES;
      s.mode = tea ? "seekTea" : "chasePlayer";
      say(g, tea ? "イワミ、ミルクティーに反応した！" : "イワミ「ミルクティーがない…」襲ってくる！", 3);
    }
    syncHud();
  }, [item, say, syncHud]);

  // ----- simulation step (fixed 1/60) -----
  const step = useCallback((g: Engine, dt: number) => {
    if (g.paused) return;
    g.t += dt;
    if (g.messageT > 0) g.messageT -= dt;
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 30);
    const p = g.player;
    const boss = g.boss;
    if (p.inv > 0) p.inv -= dt;
    if (boss.flash > 0) boss.flash -= dt;
    if (boss.stun > 0) boss.stun -= dt;

    // keyboard movement adjusts the follow target
    const kSpeed = 560;
    if (g.keys.has("arrowleft") || g.keys.has("a")) p.tx -= kSpeed * dt;
    if (g.keys.has("arrowright") || g.keys.has("d")) p.tx += kSpeed * dt;
    if (g.keys.has("arrowup") || g.keys.has("w")) p.ty -= kSpeed * dt;
    if (g.keys.has("arrowdown") || g.keys.has("s")) p.ty += kSpeed * dt;
    p.tx = clamp(p.tx, 30, W - 30);
    p.ty = clamp(p.ty, 40, H - 36);

    if (!g.result) {
      // smooth follow with a speed cap (no teleporting through bullet patterns)
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const maxStep = 860 * dt;
      if (d > 0.5) {
        const stepLen = Math.min(d, maxStep);
        const ease = clamp(d / 140, 0.25, 1);
        p.x += (dx / d) * stepLen * ease + dx * Math.min(1, dt * 10) * 0.35;
        p.y += (dy / d) * stepLen * ease + dy * Math.min(1, dt * 10) * 0.35;
        // hard cap re-check
        const moved = Math.hypot(p.x - (p.tx - dx), p.y - (p.ty - dy));
        if (moved > maxStep * 1.6) {
          const sx = p.tx - dx;
          const sy = p.ty - dy;
          p.x = sx + ((p.x - sx) / moved) * maxStep * 1.6;
          p.y = sy + ((p.y - sy) / moved) * maxStep * 1.6;
        }
      }
      p.x = clamp(p.x, 30, W - 30);
      p.y = clamp(p.y, 40, H - 36);

      // fighting-game facing: always face the boss, with a deadband so
      // overlapping the boss does not flicker the sprite left/right
      if (boss.x > p.x + FACE_DEADBAND) p.face = 1;
      else if (boss.x < p.x - FACE_DEADBAND) p.face = -1;

      // firing toward the facing direction (hold to shoot; orca shortens
      // interval 0.3s -> 0.1s)
      const orcaActive = g.support.active && g.support.kind === "orca";
      p.fireCd -= dt;
      const firing = p.firing || g.keys.has("z");
      if (firing && p.fireCd <= 0) {
        p.fireCd = orcaActive ? 0.1 : 0.3;
        const b = g.pBullets.find((bb) => !bb.active);
        if (b) {
          b.active = true; b.converted = false;
          b.x = p.x + 84 * p.face; b.y = p.y - 4; b.vx = 360 * p.face; b.vy = 0; b.r = 6;
        }
        if (orcaActive) {
          const ob = g.pBullets.find((bb) => !bb.active);
          if (ob) {
            ob.active = true; ob.converted = false;
            ob.x = g.support.x + 44 * p.face; ob.y = g.support.y; ob.vx = 380 * p.face; ob.vy = 0; ob.r = 6;
          }
        }
        sound.shoot();
      }
    }

    // ----- boss behaviour -----
    if (!g.result && boss.hp > 0) {
      const enraged = boss.hp < 20;
      boss.fireCd -= dt;
      const canFire = boss.stun <= 0;
      // HONMA/Hayakawa face the player's side (sprite mirror), with a
      // deadband so crossing over the boss does not flicker the sprite.
      // Attack spawn/launch direction uses the raw sign separately.
      if (stage.n === 4 || (stage.n === 5 && boss.triLaserPhase === "idle")) {
        if (p.x > boss.x + BOSS_FACE_DEADBAND) boss.face = 1;
        else if (p.x < boss.x - BOSS_FACE_DEADBAND) boss.face = -1;
      }
      const aimed = (speed: number, spread = 0, count = 1) => {
        // muzzle on whichever side of the boss the player is on
        const muzzleX = boss.x + (p.x >= boss.x ? 60 : -60);
        for (let i = 0; i < count; i++) {
          const base = Math.atan2(p.y - boss.y, p.x - muzzleX);
          const off = count > 1 ? (i - (count - 1) / 2) * spread : (Math.random() - 0.5) * 0.24;
          const a = base + off;
          spawnEBullet(g, muzzleX, boss.y, Math.cos(a) * speed, Math.sin(a) * speed);
        }
      };
      switch (stage.n) {
        case 1: { // TOMOKI: sine period 3s; under 20 HP a multi-stage
          // rapid burst (3 stages, 5 under 10 HP), each stage re-aimed.
          boss.y = 300 + Math.sin((g.t / 3) * Math.PI * 2) * 150;
          const burstCfg = tomokiBurst(boss.hp);
          if (canFire && boss.burstLeft > 0) {
            boss.burstCd -= dt;
            if (boss.burstCd <= 0) {
              boss.burstLeft -= 1;
              boss.burstCd = burstCfg.gap;
              // keep a dodgeable gap even if a stun ate the cycle timer
              if (boss.burstLeft === 0) boss.fireCd = Math.max(boss.fireCd, 0.55);
              aimed(burstCfg.speed);
              sound.bossShoot();
            }
          } else if (canFire && boss.fireCd <= 0) {
            boss.fireCd = burstCfg.cycle;
            boss.burstLeft = burstCfg.stages - 1;
            boss.burstCd = burstCfg.gap;
            aimed(burstCfg.speed);
            if (burstCfg.stages > 1) sound.bossShoot();
          }
          break;
        }
        case 2: { // KUMA: rotating shield fires left; phases at 30/20 HP
          boss.y = 300 + Math.sin(g.t * 0.9) * 120;
          boss.shieldFlipCd -= dt;
          if (boss.shieldFlipCd <= 0) { boss.shieldFlipCd = 7; boss.shieldDir *= -1; }
          const rotSpeed = boss.hp < 20 ? 2.4 : boss.hp < 30 ? 1.9 : 1.4;
          boss.shieldAngle += rotSpeed * boss.shieldDir * dt;
          if (canFire && boss.fireCd <= 0) {
            // 3 shields take turns firing; total cadence only slightly faster
            // than the old single shield (0.9/0.65/0.45s -> 0.75/0.55/0.38s)
            boss.fireCd = boss.hp < 20 ? 0.38 : boss.hp < 30 ? 0.55 : 0.75;
            const shields = shieldPoints(g);
            const shooter = shields[boss.shieldShotIdx % shields.length] ?? shields[0];
            boss.shieldShotIdx += 1;
            const a = Math.PI + (Math.random() - 0.5) * 0.35;
            if (shooter) {
              // random pick per shot: normal bullet or homing bullet (50/50)
              if (Math.random() < KUMA_HOMING_CHANCE) {
                spawnHoming(g, shooter.x, shooter.y, a, KUMA_HOMING_SPEED, 4.2);
                sound.homingLaunch();
              } else {
                spawnEBullet(g, shooter.x, shooter.y, Math.cos(a) * 285, Math.sin(a) * 285);
              }
            }
            if (boss.hp < 20 && Math.random() < 0.4) aimed(300);
          }
          break;
        }
        case 3: { // MATSUMOTO: spins while roaming the whole field edge to
          // edge, firing aimed shots the whole time; periodically brakes,
          // telegraphs, and dashes at the player's locked position.
          // Stun (maeken) freezes movement and firing alike.
          if (canFire) {
            const bnd = MATSUMOTO_BOUNDS;
            // firing continues in every phase: roam, telegraph, and dash
            if (boss.fireCd <= 0) {
              boss.fireCd = matsumotoFireInterval(boss.hp);
              const base = Math.atan2(p.y - boss.y, p.x - boss.x);
              const count = enraged ? 3 : 1;
              const shotSpeed = enraged ? 330 : 305;
              for (let i = 0; i < count; i++) {
                const a = base + (count > 1 ? (i - (count - 1) / 2) * 0.2 : (Math.random() - 0.5) * 0.16);
                spawnEBullet(
                  g,
                  boss.x + Math.cos(a) * 58,
                  boss.y + Math.sin(a) * 58,
                  Math.cos(a) * shotSpeed,
                  Math.sin(a) * shotSpeed,
                );
              }
              if (enraged) sound.bossShoot();
            }
            if (boss.dashPhase === "telegraph") {
              boss.dashT += dt;
              const brake = Math.max(0, 1 - dt * 6);
              boss.velX *= brake;
              boss.velY *= brake;
              boss.x = clamp(boss.x + boss.velX * dt, bnd.minX, bnd.maxX);
              boss.y = clamp(boss.y + boss.velY * dt, bnd.minY, bnd.maxY);
              if (boss.dashT >= MATSUMOTO_DASH_TELEGRAPH) {
                boss.dashPhase = "dashing";
                boss.dashT = 0;
                sound.bossShoot();
                say(g, "MATSUMOTO突進！", 1.0);
              }
            } else if (boss.dashPhase === "dashing") {
              boss.dashT += dt;
              const dx = boss.dashX - boss.x;
              const dy = boss.dashY - boss.y;
              const d = Math.hypot(dx, dy);
              if (d > 1) {
                boss.velX = (dx / d) * MATSUMOTO_DASH_SPEED;
                boss.velY = (dy / d) * MATSUMOTO_DASH_SPEED;
              }
              boss.x = clamp(boss.x + boss.velX * dt, bnd.minX, bnd.maxX);
              boss.y = clamp(boss.y + boss.velY * dt, bnd.minY, bnd.maxY);
              if (Math.random() < 0.9) {
                burst(g, boss.x - boss.velX * 0.07, boss.y - boss.velY * 0.07 + (Math.random() - 0.5) * 70, "#a55eea", 2, 90);
              }
              if (d < 30 || boss.dashT > 1.6) {
                boss.dashPhase = "none";
                boss.dashCd = enraged ? 4 + Math.random() * 2.5 : 5 + Math.random() * 3;
                boss.velX *= 0.45; // keep some momentum into the roam
                boss.velY *= 0.45;
                g.shake = Math.max(g.shake, 4);
                pickRoamTarget(boss);
              }
            } else {
              boss.dashCd -= dt;
              if (boss.dashCd <= 0) {
                boss.dashPhase = "telegraph";
                boss.dashT = 0;
                boss.dashX = clamp(p.x, bnd.minX, bnd.maxX); // lock onto player
                boss.dashY = clamp(p.y, bnd.minY, bnd.maxY);
                sound.armorWarn();
                say(g, "MATSUMOTOが狙いを定めている…突進が来る！", 1.3);
              } else {
                // steer toward the waypoint; velocity easing makes big arcs
                const dx = boss.roamX - boss.x;
                const dy = boss.roamY - boss.y;
                const d = Math.hypot(dx, dy);
                if (d < 46) {
                  pickRoamTarget(boss);
                } else {
                  const speed = matsumotoSpeed(boss.hp);
                  const k = Math.min(1, dt * 2.4);
                  boss.velX += ((dx / d) * speed - boss.velX) * k;
                  boss.velY += ((dy / d) * speed - boss.velY) * k;
                }
                boss.x += boss.velX * dt;
                boss.y += boss.velY * dt;
                // bounce off the field bounds so he never leaves the screen
                if (boss.x < bnd.minX) { boss.x = bnd.minX; boss.velX = Math.abs(boss.velX) * 0.75; }
                if (boss.x > bnd.maxX) { boss.x = bnd.maxX; boss.velX = -Math.abs(boss.velX) * 0.75; }
                if (boss.y < bnd.minY) { boss.y = bnd.minY; boss.velY = Math.abs(boss.velY) * 0.75; }
                if (boss.y > bnd.maxY) { boss.y = bnd.maxY; boss.velY = -Math.abs(boss.velY) * 0.75; }
                if (Math.random() < 0.35) {
                  burst(g, boss.x - boss.velX * 0.09, boss.y - boss.velY * 0.09, "rgba(165,94,234,0.8)", 1, 30);
                }
              }
            }
          }
          break;
        }
        case 4: { // HONMA: slow elliptical drift (x 200..780 over 14s,
          // y sine as before) + magic-circle throw bullets, spawn
          // interval by HP (3.2/2.6/1.9s). The magic circle appears on
          // the player's side of HONMA and the tama flies that way:
          // side = sign(player.x - boss.x). Plus the laser: charge
          // 0.9s tracking the player, lock 0.2s before firing, beam
          // 0.7s. Drift pauses while the laser is charging/firing so
          // the beam stays attached and does not sweep; the whole
          // laser cycle pauses while stunned (maeken).
          if (boss.laserPhase === "idle") boss.driftT += dt;
          boss.x = honmaX(boss.driftT);
          boss.y = 300 + Math.sin(boss.driftT * 0.7) * 90;
          if (canFire && boss.fireCd <= 0) {
            boss.fireCd = honmaMagicInterval(boss.hp);
            const th = g.throws.find((t) => !t.active);
            if (th) {
              const side = p.x >= boss.x ? 1 : -1;
              th.active = true; th.launched = false; th.age = 0; th.splitCd = 0.4;
              th.hp = THROW_HP; th.flash = 0;
              th.x = clamp(boss.x + side * 110 + (Math.random() - 0.5) * 60, 70, W - 70);
              th.y = clamp(boss.y + (Math.random() - 0.5) * 260, 70, H - 70);
              const a = (side > 0 ? 0 : Math.PI) + (Math.random() - 0.5) * 1.5;
              th.vx = Math.cos(a) * 175; th.vy = Math.sin(a) * 175;
              th.rot45 = Math.random() < 0.5;
            }
          }
          if (canFire) {
            if (boss.laserPhase === "idle") {
              boss.laserCd -= dt;
              if (boss.laserCd <= 0) {
                boss.laserPhase = "charge";
                boss.laserT = 0;
                boss.laserLocked = false;
                const o = laserOrigin(g);
                boss.laserAngle = Math.atan2(p.y - o.y, p.x - o.x);
                sound.laserCharge();
                say(g, "HONMAがレーザーをチャージしている！照準線から逃げろ！", 1.6);
              }
            } else if (boss.laserPhase === "charge") {
              boss.laserT += dt;
              if (boss.laserT < HONMA_LASER_CHARGE - HONMA_LASER_LOCK_BEFORE) {
                // aim tracks the player until the lock moment
                const o = laserOrigin(g);
                boss.laserAngle = Math.atan2(p.y - o.y, p.x - o.x);
              } else if (!boss.laserLocked) {
                boss.laserLocked = true; // direction frozen: dodge now
                sound.armorWarn();
              }
              if (boss.laserT >= HONMA_LASER_CHARGE) {
                boss.laserPhase = "fire";
                boss.laserT = 0;
                sound.laserFire();
                g.shake = Math.max(g.shake, 5);
                say(g, "HONMAレーザー発射！", 1.0);
              }
            } else { // fire
              boss.laserT += dt;
              const o = laserOrigin(g);
              const e = laserEnd(g);
              // sparks along the beam
              for (let i = 0; i < 3; i++) {
                const d = Math.random() * 900;
                burst(
                  g,
                  o.x + Math.cos(boss.laserAngle) * d,
                  o.y + Math.sin(boss.laserAngle) * d,
                  "#22d3ee", 1, 70,
                );
              }
              if (
                !g.result &&
                distToSegment(p.x, p.y, o.x, o.y, e.x, e.y) <= HONMA_LASER_WIDTH / 2 + 14
              ) {
                damagePlayer(g); // 1 damage; 1.2s invincibility caps repeats
              }
              if (boss.laserT >= HONMA_LASER_DURATION) {
                boss.laserPhase = "idle";
                boss.laserT = 0;
                boss.laserLocked = false;
                boss.laserCd = honmaLaserInterval(boss.hp);
              }
            }
          }
          break;
        }
        default: { // Dr.Hayakawa: armor shutter rises/falls (Tama-style);
          // on each reveal he randomly picks spread / homing /
          // magic-circle / triple laser. Vertical drift pauses while
          // the triple laser is charging/firing so the fixed beams
          // stay attached to the muzzle and do not sweep.
          if (boss.triLaserPhase === "idle") {
            boss.turnCd -= dt;
            const moveSpeed = boss.armorPhase === "exposed" ? 95 : 170;
            boss.y += boss.dirY * moveSpeed * dt;
            if (boss.y < 140) { boss.y = 140; boss.dirY = 1; }
            if (boss.y > 460) { boss.y = 460; boss.dirY = -1; }
            if (boss.turnCd <= 0) {
              boss.turnCd = 1.4 + Math.random() * 1.8;
              if (Math.random() < 0.65) boss.dirY *= -1;
            }
          }
          if (canFire) {
            // Triple laser state machine (paused while stunned; maeken
            // cancels it in useItem). Runs independently of the armor
            // phase, so a beam already out finishes even if the shutter
            // starts closing.
            if (boss.triLaserPhase === "charge") {
              boss.triLaserT += dt;
              if (boss.triLaserT >= HAYAKAWA_LASER_CHARGE) {
                boss.triLaserPhase = "fire";
                boss.triLaserT = 0;
                sound.laserFire();
                g.shake = Math.max(g.shake, 6);
                say(g, "Dr.Hayakawa三連レーザー発射！", 1.0);
              }
            } else if (boss.triLaserPhase === "fire") {
              boss.triLaserT += dt;
              for (const a of boss.triLaserAngles) {
                // magenta sparks along each beam
                for (let i = 0; i < 2; i++) {
                  const d = Math.random() * 900;
                  burst(
                    g,
                    boss.triLaserOx + Math.cos(a) * d,
                    boss.triLaserOy + Math.sin(a) * d,
                    "#e879f9", 1, 70,
                  );
                }
                if (
                  !g.result &&
                  distToSegment(
                    p.x, p.y,
                    boss.triLaserOx, boss.triLaserOy,
                    boss.triLaserOx + Math.cos(a) * 1400,
                    boss.triLaserOy + Math.sin(a) * 1400,
                  ) <= HAYAKAWA_LASER_WIDTH / 2 + 14
                ) {
                  damagePlayer(g); // 1 damage; invincibility caps repeats
                  break;
                }
              }
              if (boss.triLaserT >= HAYAKAWA_LASER_DURATION) {
                boss.triLaserPhase = "idle";
                boss.triLaserT = 0;
                boss.triLaserAngles = [];
              }
            }
            const tm = armorTiming(boss.hp);
            const lowHp = boss.hp < 40;
            boss.armorT += dt;
            if (boss.armorPhase === "hidden") {
              boss.armorOpen = 0;
              // slide to the next anchor (left/centre/right) while the
              // armor is closed, arriving before the shutter opens.
              // Progress is tied to armorT, so a stun pauses the slide
              // together with the armor cycle.
              const slideP = smoothstep(boss.armorT / tm.hidden);
              boss.x = boss.slideFromX + (boss.slideToX - boss.slideFromX) * slideP;
              if (boss.armorT >= tm.hidden) {
                boss.x = boss.slideToX;
                boss.armorPhase = "opening";
                boss.armorT = 0;
                // weighted pick: repeating the previous attack is unlikely;
                // magic carries double weight (frequency swap with HONMA),
                // the triple laser weighs the same as spread/homing
                const kinds: AttackKind[] = ["spread", "homing", "magic", "laser"];
                const weights = kinds.map(
                  (k) =>
                    (k === boss.lastAttack ? 0.35 : 1) *
                    (k === "magic" ? HAYAKAWA_MAGIC_WEIGHT
                      : k === "laser" ? HAYAKAWA_LASER_WEIGHT : 1),
                );
                let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
                let picked: AttackKind = "spread";
                for (let i = 0; i < kinds.length; i++) {
                  roll -= weights[i] ?? 1;
                  if (roll <= 0) { picked = kinds[i] ?? "spread"; break; }
                }
                boss.attackKind = picked;
                boss.lastAttack = picked;
                sound.armorWarn();
                say(g, `装甲が開く…${ATTACK_LABEL[picked]}の予兆！`, 1.6);
              }
            } else if (boss.armorPhase === "opening") {
              const t = clamp(boss.armorT / tm.opening, 0, 1);
              boss.armorOpen = 1 - (1 - t) * (1 - t); // ease-out rise
              if (t >= 1) {
                boss.armorOpen = 1;
                boss.armorPhase = "exposed";
                boss.armorT = 0;
                boss.attackCd = 0.3;
                boss.attackShots =
                  boss.attackKind === "spread" ? (lowHp ? 4 : 3)
                  : boss.attackKind === "homing" ? HAYAKAWA_HOMING_SHOTS
                  : boss.attackKind === "laser" ? 1 // one triple volley
                  : (lowHp ? HAYAKAWA_MAGIC_SHOTS_LOW : HAYAKAWA_MAGIC_SHOTS);
                sound.armorClank();
                say(g, `Dr.Hayakawa出現！${boss.attackKind ? ATTACK_LABEL[boss.attackKind] : ""}！弱点（顔）を狙え！`, 2.0);
              }
            } else if (boss.armorPhase === "exposed") {
              boss.armorOpen = 1;
              boss.attackCd -= dt;
              if (boss.attackShots > 0 && boss.attackCd <= 0 && boss.attackKind) {
                boss.attackShots -= 1;
                // attacks leave from the player's side of the boss:
                // side = sign(player.x - boss.x). Spread/homing already
                // aim at the player; the muzzle and magic-circle spawn
                // follow the same side.
                const side = p.x >= boss.x ? 1 : -1;
                const fx = boss.x + side * 34;
                const fy = boss.y - 24;
                if (boss.attackKind === "spread") {
                  boss.attackCd = 0.55;
                  const base = Math.atan2(p.y - fy, p.x - fx);
                  const count = lowHp ? 11 : 9;
                  for (let i = 0; i < count; i++) {
                    const a = base + (i - (count - 1) / 2) * 0.13;
                    spawnEBullet(g, fx, fy, Math.cos(a) * 245, Math.sin(a) * 245);
                  }
                  sound.bossShoot();
                } else if (boss.attackKind === "homing") {
                  // 9 fast homing shots (285px/s, 320 at low HP), staggered
                  // so they fan out instead of stacking
                  boss.attackCd = lowHp ? HAYAKAWA_HOMING_INTERVAL_LOW : HAYAKAWA_HOMING_INTERVAL;
                  const a = Math.atan2(p.y - fy, p.x - fx) + (Math.random() - 0.5) * 0.9;
                  spawnHoming(g, fx, fy, a, lowHp ? HAYAKAWA_HOMING_SPEED_LOW : HAYAKAWA_HOMING_SPEED, 4.2);
                  sound.homingLaunch();
                } else if (boss.attackKind === "laser") {
                  // start the triple laser: muzzle on the player's side,
                  // 3 random directions in a +-50 degree fan centred on
                  // the player's direction, fixed from this moment
                  boss.triLaserPhase = "charge";
                  boss.triLaserT = 0;
                  boss.triLaserOx = boss.x + side * 46;
                  boss.triLaserOy = boss.y - 10;
                  const center = Math.atan2(p.y - boss.triLaserOy, p.x - boss.triLaserOx);
                  boss.triLaserAngles = pickHayakawaLaserAngles(center);
                  sound.laserCharge();
                  say(g, "Dr.Hayakawaが三連レーザーをチャージしている！照準線の隙間へ逃げろ！", 1.6);
                } else {
                  boss.attackCd = lowHp ? HAYAKAWA_MAGIC_INTERVAL_LOW : HAYAKAWA_MAGIC_INTERVAL;
                  const th = g.throws.find((t) => !t.active);
                  if (th) {
                    th.active = true; th.launched = false; th.age = 0; th.splitCd = 0.4;
                    th.hp = THROW_HP; th.flash = 0;
                    th.x = clamp(boss.x + side * 140 + (Math.random() - 0.5) * 50, 70, W - 70);
                    // cycle through five lanes so the many tama spread out
                    // instead of stacking on two heights
                    const lane = [-170, -85, 0, 85, 170][boss.attackShots % 5] ?? 0;
                    th.y = clamp(boss.y + lane, 80, H - 80);
                    const a = (side > 0 ? 0 : Math.PI) + (Math.random() - 0.5) * 1.5;
                    th.vx = Math.cos(a) * 175; th.vy = Math.sin(a) * 175;
                    th.rot45 = Math.random() < 0.5;
                  }
                  sound.bossShoot();
                }
              }
              if (boss.armorT >= tm.exposed) {
                boss.armorPhase = "closing";
                boss.armorT = 0;
                sound.armorWarn();
              }
            } else { // closing
              const t = clamp(boss.armorT / tm.closing, 0, 1);
              boss.armorOpen = 1 - t * t; // ease-in fall
              if (t >= 1) {
                boss.armorOpen = 0;
                boss.armorPhase = "hidden";
                boss.armorT = 0;
                boss.attackKind = null;
                sound.armorClank();
                // pick the next anchor for the closed-armor slide:
                // 20% stay, otherwise one of the other two anchors
                let next = boss.anchorIdx;
                if (Math.random() >= HAYAKAWA_STAY_CHANCE) {
                  const others = [0, 1, 2].filter((i) => i !== boss.anchorIdx);
                  next = others[Math.floor(Math.random() * others.length)] ?? boss.anchorIdx;
                }
                boss.anchorIdx = next;
                boss.slideFromX = boss.x;
                boss.slideToX = HAYAKAWA_ANCHORS[next] ?? boss.x;
                if (boss.slideToX !== boss.slideFromX) {
                  say(g, `Dr.Hayakawaが${HAYAKAWA_ANCHOR_LABELS[next] ?? ""}へ移動中…！`, 1.4);
                }
              }
            }
          }
          break;
        }
      }
    }

    // throw bullets (HONMA)
    for (const th of g.throws) {
      if (!th.active) continue;
      th.age += dt;
      if (th.flash > 0) th.flash -= dt;
      if (!th.launched) {
        if (th.age > 0.85) th.launched = true;
      } else {
        th.x += th.vx * dt;
        th.y += th.vy * dt;
        if (th.y < 40 || th.y > H - 40) th.vy *= -1;
        th.splitCd -= dt;
        if (th.splitCd <= 0 && !g.result) {
          th.splitCd = 0.75;
          const base = th.rot45 ? Math.PI / 4 : 0;
          th.rot45 = !th.rot45;
          for (let i = 0; i < 4; i++) {
            const a = base + (i * Math.PI) / 2;
            spawnEBullet(g, th.x, th.y, Math.cos(a) * 190, Math.sin(a) * 190);
          }
        }
      }
      if (th.x < -60 || th.x > W + 60 || th.age > 7) th.active = false;
      if (!g.result && th.launched && dist2(th.x, th.y, p.x, p.y) < (30 + 15) ** 2) damagePlayer(g);
    }

    // ----- support item -----
    const s = g.support;
    if (s.active) {
      s.t -= dt;
      if (s.t <= 0) s.active = false;
      else if (s.kind === "shiratama") {
        // gradually speeds up: 460 -> 920 (2x) over ~6s, then capped
        const elapsed = SHIRATAMA_DURATION - s.t;
        const targetSpeed = Math.min(
          SHIRATAMA_MAX_SPEED,
          SHIRATAMA_BASE_SPEED + ((SHIRATAMA_MAX_SPEED - SHIRATAMA_BASE_SPEED) / SHIRATAMA_ACCEL_SECS) * elapsed,
        );
        const curSpeed = Math.hypot(s.vx, s.vy) || 1;
        s.vx = (s.vx / curSpeed) * targetSpeed;
        s.vy = (s.vy / curSpeed) * targetSpeed;
        s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.x < 34) { s.x = 34; s.vx = Math.abs(s.vx); }
        if (s.x > W - 34) { s.x = W - 34; s.vx = -Math.abs(s.vx); }
        if (s.y < 44) { s.y = 44; s.vy = Math.abs(s.vy); }
        if (s.y > H - 40) { s.y = H - 40; s.vy = -Math.abs(s.vy); }
        s.tick -= dt;
        if (dist2(s.x, s.y, boss.x, boss.y) < (34 + 66) ** 2 && s.tick <= 0) {
          s.tick = 0.45;
          if (!damageBoss(g, 1, s.x, s.y)) say(g, "シラタマが装甲に弾かれた！", 1.2);
          s.vx = (s.x < boss.x ? -1 : 1) * Math.abs(s.vx) * (0.8 + Math.random() * 0.4);
        }
        // it hits the player too (post-hit invincibility still applies)
        if (!g.result && dist2(s.x, s.y, p.x, p.y) < (30 + 16) ** 2) {
          const hpBefore = p.hp;
          damagePlayer(g);
          if (p.hp < hpBefore) say(g, "シラタマが自分に命中！", 1.8);
          // bounce away so it does not sit on the player and re-hit instantly
          let nx = s.x - p.x;
          let ny = s.y - p.y;
          const nd = Math.hypot(nx, ny);
          if (nd < 1) { nx = -s.vx; ny = -s.vy; }
          const nl = Math.hypot(nx, ny) || 1;
          nx /= nl; ny /= nl;
          const dot = s.vx * nx + s.vy * ny;
          s.vx -= 2 * dot * nx;
          s.vy -= 2 * dot * ny;
          s.x = p.x + nx * 50;
          s.y = p.y + ny * 50;
        }
      } else if (s.kind === "maeken") {
        // barrier follows the player and erases enemy bullets that touch it
        s.x = p.x; s.y = p.y;
        for (const b of g.eBullets) {
          if (b.active && dist2(b.x, b.y, s.x, s.y) < MAEKEN_RADIUS ** 2) {
            b.active = false;
            burst(g, b.x, b.y, "#22d3ee", 4, 110);
          }
        }
        for (const th of g.throws) {
          if (th.active && th.launched && dist2(th.x, th.y, s.x, s.y) < (MAEKEN_RADIUS + 27) ** 2) {
            th.active = false;
            burst(g, th.x, th.y, "#22d3ee", 10, 160);
          }
        }
      } else if (s.kind === "orca") {
        s.face = p.face;
        const gx = p.x - 56 * p.face;
        const gy = p.y + 58;
        s.x += (gx - s.x) * Math.min(1, dt * 6);
        s.y += (gy - s.y) * Math.min(1, dt * 6);
      } else if (s.kind === "masuda") {
        s.tick -= dt;
        if (s.tick <= 0) {
          s.tick = 2;
          if (dist2(p.x, p.y, s.x, s.y) < 125 ** 2 && p.hp < PLAYER_MAX_HP && !g.result) {
            p.hp += 1;
            burst(g, p.x, p.y - 20, "#2ee66b", 12, 140);
            sound.heal();
            say(g, "マスダの回復！HP+1", 1.4);
          }
        }
      } else if (s.kind === "iwami") {
        const moveToward = (tx: number, ty: number, speed = 540) => {
          const dx = tx - s.x; const dy = ty - s.y;
          const d = Math.hypot(dx, dy) || 1;
          // fist points toward the target (small deadband vs flicker)
          if (dx > 6) s.face = 1;
          else if (dx < -6) s.face = -1;
          const stepLen = Math.min(d, speed * dt);
          s.x += (dx / d) * stepLen;
          s.y += (dy / d) * stepLen;
          return d;
        };
        // after each punch: step back, wait briefly, then punch again
        // (10 total, 0.35s apart for a rush)
        const afterPunch = (target: "boss" | "player") => {
          s.punchesLeft -= 1;
          if (s.punchesLeft <= 0 || g.result) {
            s.active = false;
            if (!g.result) say(g, `イワミ、${IWAMI_PUNCHES}回パンチして退場！`, 2.2);
          } else {
            s.mode = target === "boss" ? "recoverBoss" : "recoverPlayer";
            s.tick = IWAMI_RECOVER_SECS;
          }
        };
        if (s.mode === "seekTea") {
          const tea = g.drops.find((d) => d.active && d.kind === "milktea");
          if (!tea) { s.mode = "chasePlayer"; say(g, "ミルクティーが消えた！イワミが襲ってくる！", 2.6); }
          else if (moveToward(tea.x, tea.y) < 42) {
            tea.active = false;
            s.mode = "punchBoss";
            say(g, `ミルクティーを飲んだ！イワミ覚醒！${IWAMI_PUNCHES}回パンチ！`, 2.2);
            sound.heal();
          }
        } else if (s.mode === "punchBoss") {
          const weak = weakPoint(g);
          const armored = stage.n === 5 && boss.armorOpen < ARMOR_VULNERABLE_OPEN;
          // attack from the player's side of the boss, fist toward the
          // boss: boss on the left -> approach from the right, punch left
          const side = -p.face;
          const tx = clamp(
            armored ? boss.x + side * (ARMOR_PANEL_HALF_W + 26) : weak.x + side * 30,
            40, W - 40,
          );
          if (moveToward(tx, weak.y) < 52) {
            s.face = p.face;
            const hitX = armored ? boss.x + side * ARMOR_PANEL_HALF_W : weak.x;
            if (damageBoss(g, IWAMI_PUNCH_DAMAGE, hitX, weak.y)) {
              burst(g, hitX, weak.y, "#ffb84d", 26, 320);
              say(g, `イワミのパンチ！ボスの顔に${IWAMI_PUNCH_DAMAGE}ダメージ！（残り${s.punchesLeft - 1}回）`, 2.0);
            } else {
              burst(g, hitX, weak.y, "#ffe66d", 18, 260);
              say(g, `イワミのパンチが装甲に弾かれた！（残り${s.punchesLeft - 1}回）`, 2.0);
            }
            afterPunch("boss");
          }
        } else if (s.mode === "recoverBoss") {
          const stageY = clamp(boss.y + (s.punchesLeft % 2 === 0 ? -100 : 100), 70, H - 70);
          moveToward(clamp(boss.x - p.face * 220, 60, W - 60), stageY, 640);
          s.tick -= dt;
          if (s.tick <= 0) s.mode = "punchBoss";
        } else if (s.mode === "recoverPlayer") {
          const stageY = clamp(p.y + (s.punchesLeft % 2 === 0 ? -110 : 110), 70, H - 70);
          const sideP = s.x >= p.x ? 1 : -1;
          moveToward(clamp(p.x + sideP * 230, 60, W - 60), stageY, 640);
          s.tick -= dt;
          if (s.tick <= 0) s.mode = "chasePlayer";
        } else {
          if (moveToward(p.x, p.y) < 44 && !g.result) {
            const hpBefore = p.hp;
            damagePlayer(g);
            say(g, p.hp < hpBefore ? `イワミに殴られた！（残り${s.punchesLeft - 1}回）` : "イワミのパンチを無敵で回避！", 2.0);
            afterPunch("player");
          }
        }
      }
    }

    // ----- drops: coffee / milk tea every 5-15s -----
    if (!g.result) {
      g.dropTimer -= dt;
      if (g.dropTimer <= 0) {
        g.dropTimer = 5 + Math.random() * 10;
        const d = g.drops.find((dd) => !dd.active);
        if (d) {
          d.active = true;
          d.kind = Math.random() < 0.5 ? "coffee" : "milktea";
          d.x = 90 + Math.random() * (W - 320);
          d.y = -30;
          d.sway = Math.random() * Math.PI * 2;
        }
      }
    }
    for (const d of g.drops) {
      if (!d.active) continue;
      d.y += 95 * dt;
      d.sway += dt * 2;
      if (d.y > H + 40) { d.active = false; continue; }
      if (!g.result && dist2(d.x + Math.sin(d.sway) * 14, d.y, p.x, p.y) < 46 ** 2) {
        d.active = false;
        const heal = d.kind === "milktea" ? 2 : 1;
        if (p.hp < PLAYER_MAX_HP) {
          p.hp = Math.min(PLAYER_MAX_HP, p.hp + heal);
          say(g, d.kind === "milktea" ? "ミルクティー！HP+2" : "コーヒー！HP+1", 1.6);
          sound.heal();
          burst(g, p.x, p.y - 16, "#2ee66b", 14, 150);
        } else {
          say(g, "HP満タン！", 1.2);
        }
      }
    }

    // ----- player bullets -----
    const weak = weakPoint(g);
    const bodyHit = bodyHitPoint(g);
    const blockers = blockerPoints(g, stage.n);
    for (const b of g.pBullets) {
      if (!b.active) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x > W + 30 || b.x < -30 || b.y < -30 || b.y > H + 30) { b.active = false; continue; }
      if (g.result || boss.hp <= 0) continue;
      // Magic-circle tama are destructible: 3 player-bullet hits (orca
      // bullets included) break one before it can split. Checked before
      // the boss so a tama in front of the face absorbs the shot.
      let tamaHit = false;
      for (const th of g.throws) {
        if (!th.active) continue;
        const scale = th.launched ? 1 : Math.min(1, 0.35 + (th.age / 0.85) * 0.65);
        if (dist2(b.x, b.y, th.x, th.y) <= (THROW_R * scale + b.r) ** 2) {
          tamaHit = true;
          b.active = false;
          th.hp -= 1;
          th.flash = 0.18;
          if (th.hp <= 0) {
            th.active = false;
            burst(g, th.x, th.y, "#ff9f43", 30, 300);
            burst(g, th.x, th.y, "#ffe3b3", 16, 200);
            burst(g, th.x, th.y, "#22d3ee", 10, 160);
            sound.tamaBreak();
          } else {
            burst(g, b.x, b.y, "#ffe3b3", 8, 170);
            burst(g, th.x, th.y, "#ff9f43", 5, 120);
            sound.tamaHit();
          }
          break;
        }
      }
      if (tamaHit) continue;
      const faceExposed = stage.n !== 5 || boss.armorOpen >= ARMOR_VULNERABLE_OPEN;
      if (faceExposed && dist2(b.x, b.y, weak.x, weak.y) <= (weak.r + b.r) ** 2) {
        b.active = false;
        damageBoss(g, 1, b.x, b.y);
        continue;
      }
      // Weak-point priority: a shot whose path reaches the exposed weak
      // point (centre to edge) is not stopped early by the armor/body判定
      // that overlaps it. While the shutter is closed this does not apply,
      // so the armor still deflects every shot at the face.
      const weakLane =
        faceExposed && b.vx !== 0 && (weak.x - b.x) * Math.sign(b.vx) > 0 &&
        Math.abs(b.y + (b.vy * (weak.x - b.x)) / b.vx - weak.y) <= weak.r + b.r;
      if (
        !weakLane &&
        stage.n === 5 &&
        b.x > boss.x - ARMOR_HIT_HALF_W - b.r && b.x < boss.x + ARMOR_HIT_HALF_W + b.r &&
        b.y > boss.y + ARMOR_HIT_TOP - b.r && b.y < boss.y + armorHitBottomY(boss.armorOpen) + b.r
      ) {
        // armor shutter deflects the shot with sparks, no damage
        b.active = false;
        burst(g, b.x, b.y, "#ffe66d", 7, 190);
        burst(g, b.x, b.y, "#8fa3c8", 4, 120);
        sound.deflect();
        continue;
      }
      let blocked = false;
      for (const bp of blockers) {
        if (dist2(b.x, b.y, bp.x, bp.y) < (bp.r + b.r) ** 2) { blocked = true; break; }
      }
      if (!weakLane && !blocked && dist2(b.x, b.y, bodyHit.x, bodyHit.y) < (bodyHit.r + b.r) ** 2) blocked = true;
      if (blocked && !b.converted) {
        // shield/body converts the shot into a falling bullet (original
        // behaviour); it keeps the player bullet's yellow colour
        b.active = false;
        spawnEBullet(g, b.x, b.y, -(Math.sign(b.vx) || 1) * (40 + Math.random() * 60), 250 + Math.random() * 80, 7, true);
        burst(g, b.x, b.y, "#8fa3c8", 5, 120);
        sound.deflect();
      }
    }

    // ----- enemy bullets -----
    for (const b of g.eBullets) {
      if (!b.active) continue;
      if (b.homing) {
        b.life -= dt;
        if (b.life <= 0) {
          b.active = false;
          burst(g, b.x, b.y, "#e879f9", 8, 130);
          continue;
        }
        if (!g.result) {
          const speed = Math.hypot(b.vx, b.vy) || 195;
          const cur = Math.atan2(b.vy, b.vx);
          const want = Math.atan2(p.y - b.y, p.x - b.x);
          let diff = want - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const maxTurn = 1.9 * dt; // capped turn rate: dodgeable
          const next = cur + clamp(diff, -maxTurn, maxTurn);
          b.vx = Math.cos(next) * speed;
          b.vy = Math.sin(next) * speed;
        }
        if (Math.random() < 0.55) burst(g, b.x, b.y, "#e879f9", 1, 26);
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < -40 || b.x > W + 40 || b.y < -40 || b.y > H + 40) { b.active = false; continue; }
      if (!g.result && dist2(b.x, b.y, p.x, p.y) < (b.r + 14) ** 2) {
        b.active = false;
        damagePlayer(g);
      }
    }

    // boss body contact
    if (!g.result && boss.hp > 0 && dist2(p.x, p.y, boss.x, boss.y) < (64 + 16) ** 2) {
      damagePlayer(g);
    }

    for (const pt of g.particles) {
      if (!pt.active) continue;
      pt.life -= dt;
      if (pt.life <= 0) { pt.active = false; continue; }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.96; pt.vy *= 0.96;
    }
  }, [burst, damageBoss, damagePlayer, say, spawnEBullet, spawnHoming, stage]);

  function shieldRadius(g: Engine): number {
    return 118 + Math.sin(g.t * 0.8) * 34;
  }

  function weakPoint(g: Engine): { x: number; y: number; r: number } {
    const face = FACE_WEAK[stage.n] ?? { x: 0, y: -30, r: 31 };
    let ox = face.x;
    let oy = face.y;
    if (stage.n === 3) {
      // MATSUMOTO's graphic rotates; rotate the face offset with it so the
      // weak point never drifts off the face.
      const a = g.t * ((Math.PI * 2) / 1.25) * 0.5;
      ox = face.x * Math.cos(a) - face.y * Math.sin(a);
      oy = face.x * Math.sin(a) + face.y * Math.cos(a);
    }
    return { x: g.boss.x + ox, y: g.boss.y + oy, r: face.r };
  }

  // HONMA laser muzzle: on the player's side of the boss (face has a
  // deadband, so it does not jump when the player crosses over him).
  function laserOrigin(g: Engine): { x: number; y: number } {
    return { x: g.boss.x + g.boss.face * 46, y: g.boss.y - 10 };
  }

  function laserEnd(g: Engine): { x: number; y: number } {
    const o = laserOrigin(g);
    return {
      x: o.x + Math.cos(g.boss.laserAngle) * 1400, // past the screen edge
      y: o.y + Math.sin(g.boss.laserAngle) * 1400,
    };
  }

  function bodyHitPoint(g: Engine): { x: number; y: number; r: number } {
    let ox = BODY_HIT.x;
    let oy = BODY_HIT.y;
    if (stage.n === 3) {
      // MATSUMOTO's whole graphic rotates; rotate the body判定 offset with
      // it (same angle as the weak point) so it stays on the drawn body.
      const a = g.t * ((Math.PI * 2) / 1.25) * 0.5;
      ox = BODY_HIT.x * Math.cos(a) - BODY_HIT.y * Math.sin(a);
      oy = BODY_HIT.x * Math.sin(a) + BODY_HIT.y * Math.cos(a);
    }
    return { x: g.boss.x + ox, y: g.boss.y + oy, r: BODY_HIT.r };
  }

  function shieldPoints(g: Engine): { x: number; y: number; r: number; vr: number }[] {
    const r = shieldRadius(g);
    return Array.from({ length: KUMA_SHIELD_COUNT }, (_, i) => {
      const a = g.boss.shieldAngle + (i * Math.PI * 2) / KUMA_SHIELD_COUNT;
      return {
        x: g.boss.x + Math.cos(a) * r,
        y: g.boss.y + Math.sin(a) * r,
        r: KUMA_SHIELD_HIT_R,
        vr: KUMA_SHIELD_DRAW_R,
      };
    });
  }

  function blockerPoints(g: Engine, stageN: number): { x: number; y: number; r: number; vr: number }[] {
    if (stageN === 2) {
      return shieldPoints(g);
    }
    // Dr.Hayakawa has no orbiting blockers any more; the armor shutter is
    // the blocker (handled in the player-bullet collision).
    return [];
  }

  // ----- drawing -----
  const draw = useCallback((ctx: CanvasRenderingContext2D, g: Engine) => {
    const p = g.player;
    const boss = g.boss;
    ctx.save();
    if (g.shake > 0) ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake);

    // background: deep-space gradient + stars + distant grid
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#0b1026");
    grad.addColorStop(0.7, "#131a3d");
    grad.addColorStop(1, "#1b2450");
    ctx.fillStyle = grad;
    ctx.fillRect(-20, -20, W + 40, H + 40);
    for (const st of g.stars) {
      const x = (st.x - g.t * 14 * st.s) % W;
      ctx.globalAlpha = 0.45 + 0.4 * Math.sin(g.t * 2 + st.tw);
      ctx.fillStyle = "#dbe6ff";
      ctx.beginPath();
      ctx.arc(x < 0 ? x + W : x, st.y, st.s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "rgba(90,120,220,0.16)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 80) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y <= H; y += 80) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // masuda heal zone
    const s = g.support;
    if (s.active && s.kind === "masuda") {
      ctx.save();
      ctx.globalAlpha = 0.2 + 0.07 * Math.sin(g.t * 4);
      ctx.fillStyle = "#2ee66b";
      ctx.beginPath(); ctx.arc(s.x, s.y, 125, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = "#2ee66b"; ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.arc(s.x, s.y, 125, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      drawAngel(ctx, s.x, s.y - 118 + Math.sin(g.t * 3) * 6);
    }
    if (s.active && s.kind === "maeken") {
      const remain = clamp(s.t / MAEKEN_DURATION, 0, 1);
      const blink = s.t < 0.7 && Math.floor(g.t * 10) % 2 === 0;
      ctx.save();
      ctx.globalAlpha = blink ? 0.35 : 0.16;
      ctx.fillStyle = "#22d3ee";
      ctx.beginPath(); ctx.arc(s.x, s.y, MAEKEN_RADIUS, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      drawMagicCircle(ctx, s.x, s.y, MAEKEN_RADIUS, g.t * 2.4, "#22d3ee");
      drawMagicCircle(ctx, s.x, s.y, MAEKEN_RADIUS * 0.72, -g.t * 3.2, "#a55eea");
      // remaining-time gauge around the barrier
      ctx.save();
      ctx.strokeStyle = "#ffe66d";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(s.x, s.y, MAEKEN_RADIUS + 12, -Math.PI / 2, -Math.PI / 2 + remain * Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#ffe66d";
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`バリア ${s.t.toFixed(1)}秒`, s.x, s.y - MAEKEN_RADIUS - 22);
      ctx.restore();
    }

    // drops
    for (const d of g.drops) {
      if (!d.active) continue;
      const x = d.x + Math.sin(d.sway) * 14;
      drawDrop(ctx, x, d.y, d.kind);
    }

    // throw bullets + their magic circles (destructible: 3 player-bullet
    // hits; cracks + pips show remaining durability, white flash on hit)
    for (const th of g.throws) {
      if (!th.active) continue;
      const scale = th.launched ? 1 : 0.35 + (th.age / 0.85) * 0.65;
      if (!th.launched) drawMagicCircle(ctx, th.x, th.y, 52, g.t * 3, "#22d3ee");
      ctx.save();
      ctx.translate(th.x, th.y);
      ctx.rotate(g.t * 4);
      ctx.fillStyle = th.flash > 0 ? "#ffffff" : th.hp <= 1 ? "#e06a1f" : "#ff9f43";
      ctx.strokeStyle = "#7a3b00"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, THROW_R * scale, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#ffe3b3";
      ctx.beginPath(); ctx.arc(-8 * scale, -8 * scale, 8 * scale, 0, Math.PI * 2); ctx.fill();
      // cracks appear as durability falls (hp 2: one crack, hp 1: three)
      if (th.hp < THROW_HP) {
        ctx.strokeStyle = "#5c2d00"; ctx.lineWidth = 2.5; ctx.lineCap = "round";
        const cracks: [number, number][][] = [
          [[-4, -24], [3, -10], [-5, 2], [4, 14]],
          [[-22, -6], [-10, 1], [-16, 12]],
          [[20, -14], [11, -3], [18, 8], [9, 19]],
        ];
        const shown = th.hp <= 1 ? cracks : cracks.slice(0, 1);
        for (const line of shown) {
          ctx.beginPath();
          line.forEach(([cx, cy], i) => {
            if (i === 0) ctx.moveTo(cx * scale, cy * scale);
            else ctx.lineTo(cx * scale, cy * scale);
          });
          ctx.stroke();
        }
      }
      ctx.restore();
      // durability pips above the tama
      ctx.save();
      for (let i = 0; i < THROW_HP; i++) {
        const px = th.x + (i - (THROW_HP - 1) / 2) * 15;
        const py = th.y - THROW_R * scale - 14;
        ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2);
        if (i < th.hp) { ctx.fillStyle = "#ffe66d"; ctx.fill(); }
        ctx.strokeStyle = "rgba(255,230,109,0.9)"; ctx.lineWidth = 1.8; ctx.stroke();
      }
      ctx.restore();
    }

    // boss (hidden once defeated)
    if (boss.hp > 0) {
      // MATSUMOTO dash telegraph / speed lines
      if (stage.n === 3 && boss.dashPhase !== "none") {
        ctx.save();
        if (boss.dashPhase === "telegraph") {
          // dashed line from boss to the locked dash target + target ring
          ctx.strokeStyle = "rgba(255,71,87,0.65)";
          ctx.lineWidth = 3;
          ctx.setLineDash([14, 10]);
          ctx.beginPath();
          ctx.moveTo(boss.x, boss.y);
          ctx.lineTo(boss.dashX, boss.dashY);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.strokeStyle = "rgba(255,107,129,0.9)";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(boss.dashX, boss.dashY, 26 + Math.sin(g.t * 14) * 4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "#ff6b81";
          ctx.font = "bold 17px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("⚠ 突進が来る！", boss.x, boss.y - 108);
        } else if (boss.dashPhase === "dashing") {
          // speed lines trailing opposite the dash direction
          const sp = Math.hypot(boss.velX, boss.velY) || 1;
          const ux = boss.velX / sp;
          const uy = boss.velY / sp;
          ctx.strokeStyle = "rgba(165,94,234,0.75)";
          ctx.lineWidth = 4;
          ctx.lineCap = "round";
          for (let i = 0; i < 7; i++) {
            const off = -66 + i * 22 + Math.sin(g.t * 40 + i) * 4;
            const len = 70 + ((i * 37) % 60);
            const sx = boss.x - ux * 66 - uy * off;
            const sy = boss.y - uy * 66 + ux * off;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx - ux * len, sy - uy * len);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
      // Dr.Hayakawa closed-armor slide: afterimages + destination marker
      if (
        stage.n === 5 && boss.armorPhase === "hidden" &&
        Math.abs(boss.slideToX - boss.slideFromX) > 4
      ) {
        const tm = armorTiming(boss.hp);
        const prog = clamp(boss.armorT / tm.hidden, 0, 1);
        ctx.save();
        // destination: dashed vertical guide + ring + label
        ctx.strokeStyle = "rgba(255,211,42,0.55)";
        ctx.lineWidth = 2.5;
        ctx.setLineDash([10, 9]);
        ctx.beginPath();
        ctx.moveTo(boss.slideToX, boss.y - 118);
        ctx.lineTo(boss.slideToX, boss.y + 92);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = "rgba(255,230,109,0.9)";
        ctx.beginPath();
        ctx.arc(boss.slideToX, boss.y, 30 + Math.sin(g.t * 10) * 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#ffe66d";
        ctx.font = "bold 14px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(
          `移動先：${HAYAKAWA_ANCHOR_LABELS[boss.anchorIdx] ?? ""}`,
          boss.slideToX,
          boss.y + 118,
        );
        // afterimages at earlier slide positions
        for (let i = 3; i >= 1; i--) {
          const gp = smoothstep(prog - i * 0.09);
          const gx = boss.slideFromX + (boss.slideToX - boss.slideFromX) * gp;
          if (Math.abs(gx - boss.x) < 6) continue;
          ctx.globalAlpha = 0.10 + (3 - i) * 0.07;
          ctx.fillStyle = "#aebadd";
          roundRect(ctx, gx - ARMOR_PANEL_HALF_W, boss.y + ARMOR_PANEL_TOP, ARMOR_PANEL_HALF_W * 2, 150, 6);
          ctx.fill();
          ctx.strokeStyle = "#dbe6ff";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.restore();
      }
      drawBoss(ctx, g, stage);
      // weak point = the face itself: translucent golden glow + dashed ring
      // exactly on the face, so eyes/mouth stay visible underneath. The
      // glow breathes gently (1.8s sine): alpha, blur, ring and label all
      // swell and fade together. Hayakawa only shows it while exposed.
      const weak = weakPoint(g);
      const faceExposed = stage.n !== 5 || boss.armorOpen >= ARMOR_VULNERABLE_OPEN;
      if (faceExposed) {
        const blink = weakBlinkPhase(g.t); // 0..1
        const pulse = 1 + Math.sin((g.t / WEAK_BLINK_PERIOD) * Math.PI * 2) * 0.03;
        ctx.save();
        ctx.shadowColor = "#ffd32a";
        ctx.shadowBlur = 8 + blink * 16;
        ctx.globalAlpha = boss.flash > 0 ? 0.75 : 0.16 + blink * 0.3;
        ctx.fillStyle = boss.flash > 0 ? "#ffffff" : "#ffd32a";
        ctx.beginPath(); ctx.arc(weak.x, weak.y, weak.r * pulse, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
        // dashed ring marks the exact hitbox edge (= face outline)
        ctx.strokeStyle = `rgba(255,230,109,${0.5 + blink * 0.45})`;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.arc(weak.x, weak.y, weak.r, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.65 + blink * 0.35;
        ctx.fillStyle = "#fff7d6";
        ctx.font = "bold 13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("弱点", weak.x, weak.y - weak.r - 10);
        ctx.restore();
      }
      // HONMA laser: red dashed aim line while charging (brighter and
      // thicker once the direction locks), then the beam itself.
      if (stage.n === 4 && boss.laserPhase !== "idle") {
        const o = laserOrigin(g);
        const e = laserEnd(g);
        ctx.save();
        ctx.lineCap = "round";
        if (boss.laserPhase === "charge") {
          const chargeP = clamp(boss.laserT / HONMA_LASER_CHARGE, 0, 1);
          const flicker = 0.55 + 0.3 * Math.sin(g.t * (boss.laserLocked ? 40 : 18));
          ctx.strokeStyle = boss.laserLocked
            ? `rgba(255,71,87,${0.75 + flicker * 0.25})`
            : `rgba(255,71,87,${0.35 + flicker * 0.3})`;
          ctx.lineWidth = boss.laserLocked ? 3.5 : 2;
          ctx.setLineDash([12, 9]);
          ctx.beginPath();
          ctx.moveTo(o.x, o.y);
          ctx.lineTo(e.x, e.y);
          ctx.stroke();
          ctx.setLineDash([]);
          // charge orb grows at the muzzle
          const orbR = 6 + chargeP * 16;
          ctx.shadowColor = "#22d3ee";
          ctx.shadowBlur = 18;
          ctx.fillStyle = boss.laserLocked ? "#ffffff" : "#a5f3fc";
          ctx.beginPath(); ctx.arc(o.x, o.y, orbR, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = "rgba(34,211,238,0.9)";
          ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(o.x, o.y, orbR + 6 + Math.sin(g.t * 20) * 2, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = "#ff6b81";
          ctx.font = "bold 16px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(
            boss.laserLocked ? "⚠ レーザー発射！" : "⚠ レーザーチャージ中…",
            boss.x, boss.y - 108,
          );
        } else { // fire: layered beam, white core + cyan body + soft glow
          const fade = clamp(1 - boss.laserT / HONMA_LASER_DURATION, 0, 1);
          const wobble = 1 + Math.sin(g.t * 55) * 0.08;
          const beam = (width: number, style: string) => {
            ctx.strokeStyle = style;
            ctx.lineWidth = width * wobble;
            ctx.beginPath();
            ctx.moveTo(o.x, o.y);
            ctx.lineTo(e.x, e.y);
            ctx.stroke();
          };
          ctx.shadowColor = "#22d3ee";
          ctx.shadowBlur = 26;
          beam(HONMA_LASER_WIDTH + 16, `rgba(34,211,238,${0.28 * fade + 0.1})`);
          beam(HONMA_LASER_WIDTH, `rgba(34,211,238,${0.75 * fade + 0.2})`);
          ctx.shadowBlur = 0;
          beam(11, `rgba(255,255,255,${0.85 * fade + 0.15})`);
          // muzzle flare
          ctx.fillStyle = "#ffffff";
          ctx.shadowColor = "#22d3ee";
          ctx.shadowBlur = 30;
          ctx.beginPath(); ctx.arc(o.x, o.y, 20 * wobble, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
        }
        ctx.restore();
      }
      // Dr.Hayakawa triple laser: 3 translucent dashed aim lines while
      // charging (directions fixed, brighter near firing), then three
      // magenta beams at once — distinct from HONMA's cyan.
      if (stage.n === 5 && boss.triLaserPhase !== "idle") {
        const o = { x: boss.triLaserOx, y: boss.triLaserOy };
        const ends = boss.triLaserAngles.map((a) => ({
          x: o.x + Math.cos(a) * 1400,
          y: o.y + Math.sin(a) * 1400,
        }));
        ctx.save();
        ctx.lineCap = "round";
        if (boss.triLaserPhase === "charge") {
          const chargeP = clamp(boss.triLaserT / HAYAKAWA_LASER_CHARGE, 0, 1);
          const imminent = chargeP > 0.75;
          const flicker = 0.55 + 0.3 * Math.sin(g.t * (imminent ? 40 : 18));
          ctx.strokeStyle = imminent
            ? `rgba(240,171,252,${0.75 + flicker * 0.25})`
            : `rgba(232,121,249,${0.35 + flicker * 0.3})`;
          ctx.lineWidth = imminent ? 3.5 : 2;
          ctx.setLineDash([12, 9]);
          for (const e of ends) {
            ctx.beginPath();
            ctx.moveTo(o.x, o.y);
            ctx.lineTo(e.x, e.y);
            ctx.stroke();
          }
          ctx.setLineDash([]);
          // charge orb grows at the muzzle
          const orbR = 6 + chargeP * 15;
          ctx.shadowColor = "#e879f9";
          ctx.shadowBlur = 18;
          ctx.fillStyle = imminent ? "#ffffff" : "#f5d0fe";
          ctx.beginPath(); ctx.arc(o.x, o.y, orbR, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = "rgba(232,121,249,0.9)";
          ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(o.x, o.y, orbR + 6 + Math.sin(g.t * 20) * 2, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = "#f0abfc";
          ctx.font = "bold 16px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(
            imminent ? "⚠ 三連レーザー発射！" : "⚠ 三連レーザーチャージ中…",
            boss.x, boss.y - 108,
          );
        } else { // fire: three layered beams, white cores + magenta glow
          const fade = clamp(1 - boss.triLaserT / HAYAKAWA_LASER_DURATION, 0, 1);
          const wobble = 1 + Math.sin(g.t * 55) * 0.08;
          const beam = (e: { x: number; y: number }, width: number, style: string) => {
            ctx.strokeStyle = style;
            ctx.lineWidth = width * wobble;
            ctx.beginPath();
            ctx.moveTo(o.x, o.y);
            ctx.lineTo(e.x, e.y);
            ctx.stroke();
          };
          ctx.shadowColor = "#e879f9";
          ctx.shadowBlur = 24;
          for (const e of ends) {
            beam(e, HAYAKAWA_LASER_WIDTH + 14, `rgba(217,70,239,${0.28 * fade + 0.1})`);
            beam(e, HAYAKAWA_LASER_WIDTH, `rgba(232,121,249,${0.75 * fade + 0.2})`);
          }
          ctx.shadowBlur = 0;
          for (const e of ends) {
            beam(e, 8, `rgba(255,255,255,${0.85 * fade + 0.15})`);
          }
          // muzzle flare
          ctx.fillStyle = "#ffffff";
          ctx.shadowColor = "#e879f9";
          ctx.shadowBlur = 30;
          ctx.beginPath(); ctx.arc(o.x, o.y, 18 * wobble, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
        }
        ctx.restore();
      }
      // Dr.Hayakawa armor telegraphs
      if (stage.n === 5) {
        const tm = armorTiming(boss.hp);
        ctx.save();
        ctx.font = "bold 15px sans-serif";
        ctx.textAlign = "center";
        if (boss.armorPhase === "opening" && boss.attackKind) {
          ctx.fillStyle = "#ffe66d";
          ctx.fillText(`⚠ ${ATTACK_LABEL[boss.attackKind]}が来る！`, boss.x, boss.y - 128);
        } else if (boss.armorPhase === "hidden" && boss.armorT > tm.hidden - 0.45) {
          ctx.fillStyle = "#ffe66d";
          ctx.fillText("⚠ 装甲が開く…", boss.x, boss.y - 128);
        } else if (boss.armorPhase === "exposed" && boss.armorT > tm.exposed - 0.55) {
          ctx.fillStyle = "#ff9f43";
          ctx.fillText("装甲が閉まる！", boss.x, boss.y - 128);
        } else if (boss.armorPhase === "hidden" && Math.abs(boss.slideToX - boss.slideFromX) > 4) {
          ctx.fillStyle = "#ffe66d";
          ctx.font = "bold 14px sans-serif";
          const dir = boss.slideToX > boss.x ? "▶" : "◀";
          ctx.fillText(
            `${dir} ${HAYAKAWA_ANCHOR_LABELS[boss.anchorIdx] ?? ""}へ移動中…`,
            boss.x,
            boss.y - 128,
          );
        } else if (boss.armorPhase === "hidden") {
          ctx.fillStyle = "rgba(219,230,255,0.75)";
          ctx.font = "bold 13px sans-serif";
          ctx.fillText("装甲閉鎖中…", boss.x, boss.y - 128);
        }
        ctx.restore();
      }
      // blockers (KUMA shield / Hayakawa units)
      for (const bp of blockerPoints(g, stage.n)) {
        ctx.save();
        ctx.translate(bp.x, bp.y);
        ctx.rotate(g.t * 2.5);
        ctx.fillStyle = "#5b7fb8";
        ctx.strokeStyle = "#22304f"; ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const px = Math.cos(a) * bp.vr;
          const py = Math.sin(a) * bp.vr;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#ff4757";
        ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }

    // support actors
    if (s.active && s.kind === "shiratama") drawShiratama(ctx, s.x, s.y, g.t);
    if (s.active && s.kind === "orca") drawOrca(ctx, s.x, s.y, g.t, s.face);
    if (s.active && s.kind === "iwami") drawIwami(ctx, s.x, s.y, g.t, s.mode, s.punchesLeft, s.face);

    // player (blink while invincible)
    if (!(g.result === "lose") && !(p.inv > 0 && Math.floor(g.t * 14) % 2 === 0)) {
      drawPlayer(ctx, p.x, p.y, g.t, p.firing || g.keys.has("z"), p.face);
    }
    if (p.inv > 0 && !g.result) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = "#7dd3fc"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, 40, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    // bullets
    for (const b of g.pBullets) {
      if (!b.active) continue;
      ctx.save();
      ctx.shadowColor = PLAYER_BULLET_GLOW; ctx.shadowBlur = 10;
      ctx.fillStyle = PLAYER_BULLET_FILL;
      ctx.beginPath(); ctx.ellipse(b.x, b.y, 11, 5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = PLAYER_BULLET_CORE;
      ctx.beginPath(); ctx.arc(b.x + (Math.sign(b.vx) || 1) * 5, b.y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    for (const b of g.eBullets) {
      if (!b.active) continue;
      ctx.save();
      if (b.homing) {
        // homing shot: magenta diamond with a spinning ring + white core
        ctx.translate(b.x, b.y);
        ctx.shadowColor = "#e879f9"; ctx.shadowBlur = 14;
        ctx.rotate(Math.atan2(b.vy, b.vx));
        ctx.fillStyle = "#d946ef";
        ctx.beginPath();
        ctx.moveTo(14, 0); ctx.lineTo(0, -9); ctx.lineTo(-14, 0); ctx.lineTo(0, 9);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#701a75"; ctx.lineWidth = 2; ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(2, 0, 3.6, 0, Math.PI * 2); ctx.fill();
        ctx.rotate(-Math.atan2(b.vy, b.vx) + g.t * 7);
        ctx.strokeStyle = "rgba(240,171,252,0.85)";
        ctx.setLineDash([5, 5]);
        ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.stroke();
      } else if (b.converted) {
        // deflected player shot falling: same yellow capsule as the
        // player's own bullets, oriented along its fall direction
        ctx.translate(b.x, b.y);
        ctx.rotate(Math.atan2(b.vy, b.vx));
        ctx.shadowColor = PLAYER_BULLET_GLOW; ctx.shadowBlur = 10;
        ctx.fillStyle = PLAYER_BULLET_FILL;
        ctx.beginPath(); ctx.ellipse(0, 0, 11, 5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = PLAYER_BULLET_CORE;
        ctx.beginPath(); ctx.arc(5, 0, 3, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.shadowColor = "#ff4757"; ctx.shadowBlur = 10;
        ctx.fillStyle = "#ff6b81";
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ffe3e8";
        ctx.beginPath(); ctx.arc(b.x - 2, b.y - 2, b.r * 0.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    for (const pt of g.particles) {
      if (!pt.active) continue;
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }, [stage]);

  // ----- main loop with fixed timestep -----
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const g = engineRef.current;
    if (!canvas || !wrap || !g) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    sound.unlock();
    sound.startBgm(stage.n === 5);

    const fit = () => {
      const rect = wrap.getBoundingClientRect();
      const scale = Math.min(rect.width / W, rect.height / H);
      const cw = Math.floor(W * scale);
      const ch = Math.floor(H * scale);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.style.width = `${cw}px`;
      canvas.style.height = `${ch}px`;
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const FIXED = 1 / 60;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      let frameDt = (now - last) / 1000;
      last = now;
      frameDt = Math.min(frameDt, 0.1); // clamp: same speed on any device
      acc += frameDt;
      let steps = 0;
      while (acc >= FIXED && steps < 4) {
        step(g, FIXED);
        acc -= FIXED;
        steps++;
      }
      if (steps === 4) acc = 0;
      const scaleX = canvas.width / W;
      const scaleY = canvas.height / H;
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      draw(ctx, g);
      syncHud();
    };
    raf = requestAnimationFrame(frame);

    // verification hook (state snapshot + forced events for automated checks)
    const w = window as unknown as { __myunityGame?: unknown };
    w.__myunityGame = {
      snapshot: () => ({
        playerHp: g.player.hp, bossHp: g.boss.hp, result: g.result,
        itemUsed: g.itemUsed, paused: g.paused,
        player: { x: Math.round(g.player.x), y: Math.round(g.player.y) },
        playerFace: g.player.face,
        supportFace: g.support.face,
        pBulletVx: g.pBullets.filter((b) => b.active).map((b) => Math.round(b.vx)),
        iwami: { punches: IWAMI_PUNCHES, damage: IWAMI_PUNCH_DAMAGE, recover: IWAMI_RECOVER_SECS },
        boss: { x: Math.round(g.boss.x), y: Math.round(g.boss.y) },
        pBullets: g.pBullets.filter((b) => b.active).length,
        eBullets: g.eBullets.filter((b) => b.active).length,
        drops: g.drops.filter((d) => d.active).map((d) => d.kind),
        supportActive: g.support.active,
        supportKind: g.support.kind,
        supportT: Math.round(g.support.t * 100) / 100,
        supportMode: g.support.mode,
        punchesLeft: g.support.punchesLeft,
        supportSpeed: Math.round(Math.hypot(g.support.vx, g.support.vy)),
        supportPos: { x: Math.round(g.support.x), y: Math.round(g.support.y) },
        weakR: weakPoint(g).r,
        weak: { x: Math.round(weakPoint(g).x), y: Math.round(weakPoint(g).y), r: weakPoint(g).r },
        armorPhase: g.boss.armorPhase,
        armorOpen: Math.round(g.boss.armorOpen * 100) / 100,
        armorHit: stage.n === 5
          ? {
              w: ARMOR_HIT_HALF_W * 2,
              h: Math.round(armorHitBottomY(g.boss.armorOpen) - ARMOR_HIT_TOP),
              bottom: Math.round(armorHitBottomY(g.boss.armorOpen)),
            }
          : null,
        attackKind: g.boss.attackKind,
        lastAttack: g.boss.lastAttack,
        attackShots: g.boss.attackShots,
        magicTuning: {
          honmaInterval: honmaMagicInterval(g.boss.hp),
          hayakawaWeight: HAYAKAWA_MAGIC_WEIGHT,
          hayakawaShots: g.boss.hp < 40 ? HAYAKAWA_MAGIC_SHOTS_LOW : HAYAKAWA_MAGIC_SHOTS,
          hayakawaInterval: g.boss.hp < 40 ? HAYAKAWA_MAGIC_INTERVAL_LOW : HAYAKAWA_MAGIC_INTERVAL,
        },
        homingBullets: g.eBullets.filter((b) => b.active && b.homing).length,
        homingSpeeds: g.eBullets
          .filter((b) => b.active && b.homing)
          .map((b) => Math.round(Math.hypot(b.vx, b.vy))),
        throwBullets: g.throws.filter((t) => t.active).length,
        throwHp: g.throws.filter((t) => t.active).map((t) => t.hp),
        throwDetails: g.throws
          .filter((t) => t.active)
          .map((t) => ({
            x: Math.round(t.x), y: Math.round(t.y),
            vx: Math.round(t.vx), vy: Math.round(t.vy), launched: t.launched,
          })),
        eBulletVx: g.eBullets.filter((b) => b.active).map((b) => Math.round(b.vx)),
        bossFace: g.boss.face,
        attackSide: g.player.x >= g.boss.x ? 1 : -1,
        hayakawaMove: {
          anchors: HAYAKAWA_ANCHORS,
          anchorIdx: g.boss.anchorIdx,
          anchorLabel: HAYAKAWA_ANCHOR_LABELS[g.boss.anchorIdx] ?? null,
          slideFromX: Math.round(g.boss.slideFromX),
          slideToX: Math.round(g.boss.slideToX),
          sliding:
            g.boss.armorPhase === "hidden" &&
            Math.abs(g.boss.slideToX - g.boss.slideFromX) > 4,
          stayChance: HAYAKAWA_STAY_CHANCE,
        },
        honmaMove: {
          minX: HONMA_CENTER_X - HONMA_X_AMP,
          maxX: HONMA_CENTER_X + HONMA_X_AMP,
          period: HONMA_X_PERIOD,
        },
        tomokiBurst: tomokiBurst(g.boss.hp),
        burstLeft: g.boss.burstLeft,
        kumaHomingChance: KUMA_HOMING_CHANCE,
        dashPhase: g.boss.dashPhase,
        dashCd: Math.round(g.boss.dashCd * 100) / 100,
        roamTarget: { x: Math.round(g.boss.roamX), y: Math.round(g.boss.roamY) },
        bossVel: { x: Math.round(g.boss.velX), y: Math.round(g.boss.velY) },
        matsumoto: {
          bounds: MATSUMOTO_BOUNDS,
          speed: matsumotoSpeed(g.boss.hp),
          fireInterval: matsumotoFireInterval(g.boss.hp),
          dashSpeed: MATSUMOTO_DASH_SPEED,
        },
        hayakawaHomingShots: HAYAKAWA_HOMING_SHOTS,
        hayakawaHomingSpeed: g.boss.hp < 40 ? HAYAKAWA_HOMING_SPEED_LOW : HAYAKAWA_HOMING_SPEED,
        shieldCount: blockerPoints(g, stage.n).length,
        shieldHitR: blockerPoints(g, stage.n)[0]?.r ?? null,
        bodyHit: {
          x: Math.round(bodyHitPoint(g).x),
          y: Math.round(bodyHitPoint(g).y),
          r: bodyHitPoint(g).r,
        },
        bossStun: Math.round(g.boss.stun * 100) / 100,
        weakBlink: {
          period: WEAK_BLINK_PERIOD,
          phase: Math.round(weakBlinkPhase(g.t) * 1000) / 1000,
          faceExposed: stage.n !== 5 || g.boss.armorOpen >= ARMOR_VULNERABLE_OPEN,
        },
        convertedBullets: g.eBullets.filter((b) => b.active && b.converted).length,
        fallingBulletColor: PLAYER_BULLET_FILL,
        playerBulletColor: PLAYER_BULLET_FILL,
        laser: {
          phase: g.boss.laserPhase,
          cd: Math.round(g.boss.laserCd * 100) / 100,
          t: Math.round(g.boss.laserT * 100) / 100,
          locked: g.boss.laserLocked,
          angleDeg: Math.round(((g.boss.laserAngle * 180) / Math.PI) * 10) / 10,
          origin: { x: Math.round(laserOrigin(g).x), y: Math.round(laserOrigin(g).y) },
          end: { x: Math.round(laserEnd(g).x), y: Math.round(laserEnd(g).y) },
          interval: honmaLaserInterval(g.boss.hp),
          charge: HONMA_LASER_CHARGE,
          lockBefore: HONMA_LASER_LOCK_BEFORE,
          duration: HONMA_LASER_DURATION,
          width: HONMA_LASER_WIDTH,
        },
        hayakawaLaser: {
          phase: g.boss.triLaserPhase,
          t: Math.round(g.boss.triLaserT * 100) / 100,
          count: HAYAKAWA_LASER_COUNT,
          anglesDeg: g.boss.triLaserAngles.map(
            (a) => Math.round(((a * 180) / Math.PI) * 10) / 10,
          ),
          origin: { x: Math.round(g.boss.triLaserOx), y: Math.round(g.boss.triLaserOy) },
          ends: g.boss.triLaserAngles.map((a) => ({
            x: Math.round(g.boss.triLaserOx + Math.cos(a) * 1400),
            y: Math.round(g.boss.triLaserOy + Math.sin(a) * 1400),
          })),
          charge: HAYAKAWA_LASER_CHARGE,
          duration: HAYAKAWA_LASER_DURATION,
          width: HAYAKAWA_LASER_WIDTH,
          fanDeg: HAYAKAWA_LASER_FAN_DEG,
          minGapDeg: HAYAKAWA_LASER_MIN_GAP_DEG,
          weight: HAYAKAWA_LASER_WEIGHT,
          magicWeight: HAYAKAWA_MAGIC_WEIGHT,
        },
      }),
      damageBoss: (n: number) => {
        const w = weakPoint(g);
        return damageBoss(g, n, w.x, w.y);
      },
      setArmor: (phase: "hidden" | "opening" | "exposed" | "closing") => {
        g.boss.armorPhase = phase;
        g.boss.armorT = 0;
        g.boss.armorOpen = phase === "exposed" ? 1 : phase === "hidden" ? 0 : g.boss.armorOpen;
        if (phase === "hidden") { g.boss.slideFromX = g.boss.x; g.boss.slideToX = g.boss.x; }
      },
      forceAttack: (kind: AttackKind) => {
        g.boss.armorPhase = "exposed";
        g.boss.armorOpen = 1;
        g.boss.armorT = 0;
        g.boss.attackKind = kind;
        g.boss.lastAttack = kind;
        g.boss.attackCd = 0;
        g.boss.triLaserPhase = "idle";
        g.boss.triLaserT = 0;
        g.boss.triLaserAngles = [];
        g.boss.attackShots = kind === "magic"
          ? (g.boss.hp < 40 ? HAYAKAWA_MAGIC_SHOTS_LOW : HAYAKAWA_MAGIC_SHOTS)
          : kind === "homing" ? HAYAKAWA_HOMING_SHOTS
          : kind === "laser" ? 1 : 3;
      },
      damagePlayer: () => { g.player.inv = 0; damagePlayer(g); },
      useItem: () => useItem(),
      spawnDrop: (kind: "coffee" | "milktea") => {
        const d = g.drops.find((dd) => !dd.active);
        if (d) { d.active = true; d.kind = kind; d.x = g.player.x; d.y = g.player.y - 160; d.sway = 0; }
      },
      setPlayerTarget: (x: number, y: number) => { g.player.tx = x; g.player.ty = y; },
      setFiring: (on: boolean) => { g.player.firing = on; },
      spawnPlayerBullet: (x: number, y: number, vx = 360, vy = 0) => {
        const b = g.pBullets.find((bb) => !bb.active);
        if (b) { b.active = true; b.converted = false; b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.r = 6; }
      },
      placeSupport: (x: number, y: number) => { g.support.x = x; g.support.y = y; },
      placeBoss: (x: number, y: number) => {
        g.boss.x = x; g.boss.y = y; g.boss.roamX = x; g.boss.roamY = y;
        g.boss.velX = 0; g.boss.velY = 0;
        g.boss.slideFromX = x; g.boss.slideToX = x;
      },
      placePlayer: (x: number, y: number) => {
        g.player.x = x; g.player.y = y; g.player.tx = x; g.player.ty = y;
      },
      forceDash: () => { g.boss.dashCd = 0; },
      forceLaser: () => { if (g.boss.laserPhase === "idle") g.boss.laserCd = 0; },
      spawnThrow: (x = 500, y = 300) => {
        const th = g.throws.find((t) => !t.active);
        if (th) {
          th.active = true; th.launched = true; th.age = 1; th.splitCd = 99;
          th.hp = THROW_HP; th.flash = 0;
          th.x = x; th.y = y; th.vx = -30; th.vy = 0; th.rot45 = false;
        }
      },
    };

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      sound.stopBgm();
      delete w.__myunityGame;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.n]);

  // ----- input -----
  const toLogical = (e: React.PointerEvent): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const g = engineRef.current;
    const pos = toLogical(e);
    if (!g || !pos) return;
    e.preventDefault();
    sound.unlock();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    // touch: follow a point above the finger so the player stays visible
    const offsetY = e.pointerType === "mouse" ? 0 : 84;
    g.player.tx = clamp(pos.x, 30, W - 30);
    g.player.ty = clamp(pos.y - offsetY, 40, H - 36);
    g.player.firing = true;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = engineRef.current;
    const pos = toLogical(e);
    if (!g || !pos) return;
    if (e.pointerType === "mouse") {
      g.player.tx = clamp(pos.x, 30, W - 30);
      g.player.ty = clamp(pos.y, 40, H - 36);
    } else if (g.player.firing) {
      g.player.tx = clamp(pos.x, 30, W - 30);
      g.player.ty = clamp(pos.y - 84, 40, H - 36);
    }
  };

  const endPointer = () => {
    const g = engineRef.current;
    if (g) g.player.firing = false;
  };

  const togglePause = useCallback(() => {
    const g = engineRef.current;
    if (!g || g.result) return;
    g.paused = !g.paused;
    if (g.paused) sound.stopBgm();
    else { sound.unlock(); sound.startBgm(stage.n === 5); }
    syncHud();
  }, [stage.n, syncHud]);

  useEffect(() => {
    const g = engineRef.current;
    if (!g) return;
    const down = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === " ") {
        e.preventDefault();
        useItem();
        return;
      }
      if (key === "escape" || key === "p") { togglePause(); return; }
      if (["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) e.preventDefault();
      g.keys.add(key);
    };
    const up = (e: KeyboardEvent) => g.keys.delete(e.key.toLowerCase());
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [togglePause, useItem]);

  const bossLabel = stage.n === 5 ? "Dr.HAYAKAWA HP" : "エビデンスHP";

  return (
    <div className="flex h-full flex-col bg-[#0b1026] text-[#f4f6ff]">
      {/* HUD */}
      <div className="grid grid-cols-4 items-center gap-x-3 gap-y-1 px-3 pb-1 pt-[env(safe-area-inset-top)] sm:px-4">
        <div className="order-4 col-span-2 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <span className="whitespace-nowrap text-[11px] font-bold sm:text-sm">セバスチャン</span>
            <span className="whitespace-nowrap text-[11px] tabular-nums text-[#8fa3c8] sm:text-xs">{hud.playerHp}/{PLAYER_MAX_HP}</span>
          </div>
          <div className="mt-0.5 h-3 overflow-hidden rounded-full bg-[#232c55]" role="img" aria-label={`セバスチャンHP ${hud.playerHp}`}>
            <div
              className="h-full rounded-full bg-[#2ee66b] transition-[width] duration-200"
              style={{ width: `${(hud.playerHp / PLAYER_MAX_HP) * 100}%` }}
            />
          </div>
          <div className="mt-0.5 hidden text-[11px] leading-none text-[#ff6b81] sm:block" aria-hidden="true">
            {"♥".repeat(hud.playerHp)}{"♡".repeat(PLAYER_MAX_HP - hud.playerHp)}
          </div>
        </div>
        <div className="order-1 col-span-2 min-w-0">
          <div className="text-[10px] font-bold tracking-widest text-[#8fa3c8]">{stage.label}</div>
          <div className="whitespace-nowrap text-[11px] font-black sm:text-sm">{stage.title} {stage.bossName}</div>
        </div>
        <div className="order-5 col-span-2 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <span className="whitespace-nowrap text-[11px] font-bold sm:text-sm">{bossLabel}</span>
            <span className="whitespace-nowrap text-[11px] tabular-nums text-[#8fa3c8] sm:text-xs">{hud.bossHp}/{stage.hp}</span>
          </div>
          <div className="mt-0.5 h-3 overflow-hidden rounded-full bg-[#232c55]" role="img" aria-label={`${bossLabel} ${hud.bossHp}`}>
            <div
              className="h-full rounded-full bg-[#ff4757] transition-[width] duration-200"
              style={{ width: `${(hud.bossHp / stage.hp) * 100}%` }}
            />
          </div>
          <div className="mt-0.5 hidden text-[11px] leading-none text-[#8fa3c8] sm:block">弱点を狙え！</div>
        </div>
        <button
          type="button"
          onClick={props.onToggleMute}
          aria-label={props.muted ? "音を出す" : "音を消す"}
          className="order-2 shrink-0 justify-self-end rounded-lg bg-[#1b2450] px-2.5 py-2 text-base"
        >
          {props.muted ? "🔇" : "🔊"}
        </button>
        <button
          type="button"
          onClick={togglePause}
          aria-label={hud.paused ? "再開" : "一時停止"}
          className="order-3 shrink-0 justify-self-end rounded-lg bg-[#1b2450] px-2.5 py-2 text-base"
        >
          {hud.paused ? "▶" : "⏸"}
        </button>
      </div>

      {/* play field */}
      <div
        ref={wrapRef}
        className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden"
        style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerLeave={endPointer}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvasRef} aria-label="バトル画面" className="block rounded-lg shadow-[0_0_40px_rgba(34,211,238,0.15)]" />
        <div className="pointer-events-none absolute left-1/2 top-2 hidden -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-xs text-[#dbe6ff] portrait:block">
          横画面がおすすめです
        </div>
        {hud.message && !hud.result && (
          <div className="pointer-events-none absolute left-1/2 top-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/65 px-4 py-1.5 text-sm font-bold text-[#ffe66d]">
            {hud.message}
          </div>
        )}

        {/* item button */}
        <button
          type="button"
          disabled={hud.itemUsed || !!hud.result}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); useItem(); }}
          aria-label={`アイテム ${itemName(item)} を使う`}
          className="absolute bottom-3 right-3 flex h-20 w-20 flex-col items-center justify-center rounded-full border-2 border-[#ffd32a] bg-[#3a2f05]/90 text-[#ffe66d] shadow-lg disabled:border-[#3a4166] disabled:bg-[#151c3a]/80 disabled:text-[#5b6a94]"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
          <span className="text-[10px] font-bold">アイテム</span>
          <span className="text-sm font-black leading-tight">{itemName(item)}</span>
          <span className="text-[10px]">{hud.itemUsed ? "使用済み" : "タップで使用"}</span>
        </button>

        {/* pause overlay */}
        {hud.paused && !hud.result && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60" onPointerDown={(e) => e.stopPropagation()}>
            <div className="w-64 rounded-2xl bg-[#151c3a] p-5 text-center shadow-xl">
              <div className="text-xl font-black">一時停止中</div>
              <div className="mt-4 flex flex-col gap-2">
                <button type="button" onClick={togglePause} className="rounded-xl bg-[#2ee66b] px-4 py-3 font-bold text-[#04240f]">再開する</button>
                <button type="button" onClick={props.onRetry} className="rounded-xl bg-[#232c55] px-4 py-3 font-bold">最初からやり直す</button>
                <button type="button" onClick={props.onExit} className="rounded-xl bg-[#232c55] px-4 py-3 font-bold">ステージ選択へ戻る</button>
              </div>
            </div>
          </div>
        )}

        {/* result overlay */}
        {hud.result && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/55" onPointerDown={(e) => e.stopPropagation()}>
            <div className="w-72 rounded-2xl bg-[#151c3a]/95 p-6 text-center shadow-xl">
              <div
                className="text-6xl font-black"
                style={{ color: hud.result === "win" ? "#2ee66b" : "#ff4757" }}
                role="status"
              >
                {hud.result === "win" ? "勝ち" : "負け"}
              </div>
              <p className="mt-2 text-sm text-[#8fa3c8]">
                {hud.result === "win"
                  ? stage.n === 5
                    ? "Dr.Hayakawaを倒した！完全制覇おめでとう！"
                    : `${stage.bossName}を倒した！次のステージが開放された。`
                  : "セバスチャンは倒れてしまった…"}
              </p>
              <div className="mt-5 flex flex-col gap-2">
                {hud.result === "win" && props.onNext && (
                  <button type="button" onClick={props.onNext} className="rounded-xl bg-[#2ee66b] px-4 py-3 font-bold text-[#04240f]">
                    次のステージへ
                  </button>
                )}
                <button type="button" onClick={props.onRetry} className="rounded-xl bg-[#232c55] px-4 py-3 font-bold">
                  もう一度挑戦
                </button>
                <button type="button" onClick={props.onExit} className="rounded-xl bg-[#232c55] px-4 py-3 font-bold">
                  ステージ選択へ戻る
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="px-3 pb-[env(safe-area-inset-bottom)] pt-1 text-center text-[11px] text-[#8fa3c8] sm:text-xs">
        スマホ: 指でなぞって移動（セバスチャンは指の少し上）・触れている間連射 ／ PC: マウス追従・クリック連射・スペースでアイテム
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Canvas sprite drawing (original assets are not embedded)
// ---------------------------------------------------------------------------

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawPlayer(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, firing: boolean, face: 1 | -1 = 1) {
  const bob = Math.sin(t * 5) * 3;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(face, 1); // mirror the whole sprite when facing left
  // cape
  ctx.fillStyle = "#2456c8";
  ctx.beginPath();
  ctx.moveTo(-14, -18);
  ctx.quadraticCurveTo(-52, 0 + Math.sin(t * 7) * 6, -40, 34);
  ctx.quadraticCurveTo(-16, 26, -8, 18);
  ctx.closePath(); ctx.fill();
  // body (suit)
  ctx.fillStyle = "#2b3a67";
  roundRect(ctx, -16, -14, 34, 46, 10); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = "#f4f6ff";
  ctx.beginPath(); ctx.moveTo(-2, -14); ctx.lineTo(10, -14); ctx.lineTo(4, 8); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#c0392b";
  ctx.beginPath(); ctx.moveTo(2, -12); ctx.lineTo(7, -12); ctx.lineTo(5, 12); ctx.lineTo(3, 12); ctx.closePath(); ctx.fill();
  // head
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(2, -32, 17, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2; ctx.stroke();
  // hair
  ctx.fillStyle = "#3b2a1a";
  ctx.beginPath(); ctx.arc(0, -38, 16, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  // eye (determined)
  ctx.fillStyle = "#1c1c1e";
  ctx.beginPath(); ctx.arc(10, -31, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(5, -38); ctx.lineTo(14, -35); ctx.stroke();
  ctx.beginPath(); ctx.arc(11, -22, 4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  // arm + gun pointing right
  ctx.strokeStyle = "#2b3a67"; ctx.lineWidth = 9; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(12, -4); ctx.lineTo(38, -6); ctx.stroke();
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(40, -6, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#39415e";
  roundRect(ctx, 38, -13, 44, 13, 4); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#ffd32a";
  ctx.fillRect(78, -10, 7, 7);
  if (firing) {
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = "#ffe66d";
    ctx.beginPath();
    ctx.moveTo(86, -7);
    ctx.lineTo(104 + Math.random() * 10, -3);
    ctx.lineTo(86, 1);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // legs
  ctx.strokeStyle = "#1d2748"; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(-4, 30); ctx.lineTo(-10, 48); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, 30); ctx.lineTo(16, 48); ctx.stroke();
  ctx.restore();
}

function drawBoss(ctx: CanvasRenderingContext2D, g: Engine, stage: StageDef) {
  const boss = g.boss;
  const flash = boss.flash > 0;
  ctx.save();
  const chargingShake = stage.n === 3 && boss.dashPhase === "telegraph";
  ctx.translate(
    boss.x + (chargingShake ? (Math.random() - 0.5) * 9 : 0),
    boss.y + (chargingShake ? (Math.random() - 0.5) * 9 : 0),
  );
  if (stage.n === 3) ctx.rotate(g.t * ((Math.PI * 2) / 1.25) * 0.5);
  // HONMA/Hayakawa mirror toward the player's side (face = sign of
  // player.x - boss.x, deadbanded in the step). Text is counter-flipped
  // so labels never render mirrored.
  const bossFace = stage.n === 4 || stage.n === 5 ? boss.face : 1;
  if (bossFace === -1) ctx.scale(-1, 1);
  const labelText = (text: string, x: number, y: number) => {
    ctx.save();
    if (bossFace === -1) ctx.scale(-1, 1);
    ctx.fillText(text, bossFace * x, y);
    ctx.restore();
  };
  const body = (color: string) => {
    ctx.fillStyle = flash ? "#ffffff" : color;
    ctx.beginPath(); ctx.ellipse(0, 0, 62, 70, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 3.5; ctx.stroke();
  };
  const eyes = (angry = true) => {
    ctx.fillStyle = "#1c1c1e";
    ctx.beginPath(); ctx.arc(-16, -34, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(14, -34, 5, 0, Math.PI * 2); ctx.fill();
    if (angry) {
      ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 4; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-26, -48); ctx.lineTo(-8, -42); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(24, -48); ctx.lineTo(6, -42); ctx.stroke();
    }
  };
  const mouth = () => {
    ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 3.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(-2, -8, 12, 1.15 * Math.PI, 1.85 * Math.PI); ctx.stroke();
  };

  if (stage.n === 1) {
    // TOMOKI: red fighter with hachimaki headband
    body("#c0392b");
    ctx.fillStyle = "#ffd9b3";
    ctx.beginPath(); ctx.arc(0, -30, 34, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#f4f6ff";
    ctx.fillRect(-36, -58, 72, 15);
    ctx.strokeStyle = "#b8c2dd"; ctx.strokeRect(-36, -58, 72, 15);
    ctx.fillStyle = "#ff4757";
    ctx.beginPath(); ctx.arc(0, -50, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#f4f6ff"; ctx.lineWidth = 7; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(34, -52); ctx.quadraticCurveTo(58, -44 + Math.sin(g.t * 6) * 5, 66, -26); ctx.stroke();
    eyes(); mouth();
    ctx.fillStyle = "#7b241c";
    roundRect(ctx, -34, 22, 68, 16, 6); ctx.fill();
    ctx.fillStyle = "#ffd32a";
    ctx.font = "bold 15px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("TOMOKI", 0, 58);
  } else if (stage.n === 2) {
    // KUMA: bear
    ctx.fillStyle = flash ? "#fff" : "#8a5a33";
    ctx.beginPath(); ctx.arc(-40, -58, 18, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(40, -58, 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#d9a066";
    ctx.beginPath(); ctx.arc(-40, -58, 9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(40, -58, 9, 0, Math.PI * 2); ctx.fill();
    body("#a06a38");
    ctx.fillStyle = "#e8c39a";
    ctx.beginPath(); ctx.ellipse(0, 26, 34, 40, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-2, -18, 24, 17, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#3b2a1a";
    ctx.beginPath(); ctx.ellipse(-2, -26, 9, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    eyes();
    ctx.strokeStyle = "#3b2a1a"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-2, -20); ctx.lineTo(-2, -10); ctx.stroke();
    ctx.beginPath(); ctx.arc(-10, -12, 8, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(6, -12, 8, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    // claws
    ctx.strokeStyle = "#f4f6ff"; ctx.lineWidth = 4; ctx.lineCap = "round";
    for (const sx of [-58, 58]) {
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.moveTo(sx, 18 + i * 12); ctx.lineTo(sx + (sx < 0 ? -16 : 16), 24 + i * 12); ctx.stroke();
      }
    }
  } else if (stage.n === 3) {
    // MATSUMOTO: spinning purple with glasses
    body("#6c3483");
    ctx.fillStyle = "#ffd9b3";
    ctx.beginPath(); ctx.arc(0, -28, 33, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#1c1c1e";
    ctx.beginPath(); ctx.arc(0, -48, 30, Math.PI, Math.PI * 2); ctx.fill();
    eyes(false); mouth();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-16, -34, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(14, -34, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-4, -34); ctx.lineTo(2, -34); ctx.stroke();
    ctx.fillStyle = "#a55eea";
    ctx.font = "bold 14px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("MATSUMOTO", 0, 58);
    ctx.strokeStyle = "rgba(165,94,234,0.55)"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, 84, g.t * 3, g.t * 3 + 1.6); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 84, g.t * 3 + Math.PI, g.t * 3 + Math.PI + 1.6); ctx.stroke();
  } else if (stage.n === 4) {
    // HONMA: strategist wizard
    drawMagicCircle(ctx, 0, 6, 92, g.t * 1.2, "rgba(34,211,238,0.8)");
    body("#14586b");
    ctx.fillStyle = "#ffd9b3";
    ctx.beginPath(); ctx.arc(0, -26, 32, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    // wizard hat
    ctx.fillStyle = "#1b2a6b";
    ctx.beginPath();
    ctx.moveTo(-40, -48); ctx.lineTo(6, -118); ctx.lineTo(38, -48);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#ffd32a";
    ctx.font = "16px sans-serif"; ctx.textAlign = "center";
    labelText("★", 2, -72);
    ctx.fillStyle = "#22d3ee";
    ctx.fillRect(-42, -52, 84, 9);
    eyes(); mouth();
    ctx.fillStyle = "#22d3ee";
    ctx.font = "bold 15px sans-serif";
    labelText("HONMA", 0, 58);
  } else {
    // Dr.Hayakawa: white coat, stethoscope
    body("#e8ecf7");
    ctx.fillStyle = "#ffd9b3";
    ctx.beginPath(); ctx.arc(0, -30, 33, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#5b5b66";
    ctx.beginPath(); ctx.arc(0, -46, 31, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    eyes(); mouth();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-16, -34, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(14, -34, 12, 0, Math.PI * 2); ctx.stroke();
    // coat lapels + red cross
    ctx.strokeStyle = "#b8c2dd"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-6, 2); ctx.lineTo(-6, 66); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(10, 2); ctx.lineTo(10, 66); ctx.stroke();
    ctx.fillStyle = "#ff4757";
    ctx.fillRect(24, 18, 18, 6);
    ctx.fillRect(30, 12, 6, 18);
    // stethoscope
    ctx.strokeStyle = "#39415e"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(-18, 16, 18, 0.2 * Math.PI, 1.25 * Math.PI); ctx.stroke();
    ctx.fillStyle = "#8fa3c8";
    ctx.beginPath(); ctx.arc(-30, 34, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#39415e";
    ctx.font = "bold 13px sans-serif"; ctx.textAlign = "center";
    labelText("Dr.Hayakawa", 0, 62);
    drawArmorShutter(ctx, g, bossFace);
  }
  ctx.restore();
}

// Armored shutter housing for Dr.Hayakawa: the slatted panel slides up to
// reveal his face and down to hide it (like Tama in the Sazae-san ending).
function drawArmorShutter(ctx: CanvasRenderingContext2D, g: Engine, face: 1 | -1 = 1) {
  const boss = g.boss;
  const tm = armorTiming(boss.hp);
  const telegraph =
    (boss.armorPhase === "hidden" && boss.armorT > tm.hidden - 0.45) ||
    (boss.armorPhase === "exposed" && boss.armorT > tm.exposed - 0.55);
  const shakeX = telegraph ? (Math.random() - 0.5) * 3.5 : 0;
  ctx.save();
  ctx.translate(shakeX, 0);
  // side rails
  for (const sx of [-ARMOR_PANEL_HALF_W - 9, ARMOR_PANEL_HALF_W]) {
    ctx.fillStyle = "#39415e";
    roundRect(ctx, sx, ARMOR_PANEL_TOP - 8, 9, 178, 3); ctx.fill();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#8fa3c8";
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.arc(sx + 4.5, ARMOR_PANEL_TOP + 14 + i * 38, 2.4, 0, Math.PI * 2); ctx.fill();
    }
  }
  // top beam + warning lamp
  ctx.fillStyle = "#2b3350";
  roundRect(ctx, -ARMOR_PANEL_HALF_W - 13, ARMOR_PANEL_TOP - 18, (ARMOR_PANEL_HALF_W + 13) * 2, 20, 5); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5; ctx.stroke();
  const lamp =
    boss.armorPhase === "exposed" ? "#2ee66b"
    : telegraph || boss.armorPhase === "opening" || boss.armorPhase === "closing"
      ? (Math.floor(g.t * 8) % 2 === 0 ? "#ffd32a" : "#8a6d1f")
      : "#ff4757";
  ctx.save();
  ctx.shadowColor = lamp; ctx.shadowBlur = 12;
  ctx.fillStyle = lamp;
  ctx.beginPath(); ctx.arc(0, ARMOR_PANEL_TOP - 8, 6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#dbe6ff";
  ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center";
  // counter-flip so the labels stay readable when the boss mirrors
  ctx.save();
  if (face === -1) ctx.scale(-1, 1);
  ctx.fillText("装甲", face * (-ARMOR_PANEL_HALF_W + 24), ARMOR_PANEL_TOP - 4);
  ctx.fillText("装甲", face * (ARMOR_PANEL_HALF_W - 24), ARMOR_PANEL_TOP - 4);
  ctx.restore();
  // slatted panel: top fixed, bottom edge rises/falls with armorOpen
  const bottom = armorBottomY(boss.armorOpen);
  const height = Math.max(10, bottom - ARMOR_PANEL_TOP);
  const grad = ctx.createLinearGradient(-ARMOR_PANEL_HALF_W, 0, ARMOR_PANEL_HALF_W, 0);
  grad.addColorStop(0, "#5b6a94");
  grad.addColorStop(0.5, "#aebadd");
  grad.addColorStop(1, "#5b6a94");
  ctx.fillStyle = grad;
  roundRect(ctx, -ARMOR_PANEL_HALF_W, ARMOR_PANEL_TOP, ARMOR_PANEL_HALF_W * 2, height, 6); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 3; ctx.stroke();
  // slats compress as the shutter rolls up
  ctx.strokeStyle = "rgba(16,23,54,0.45)";
  ctx.lineWidth = 2;
  const slats = 7;
  for (let i = 1; i < slats; i++) {
    const y = ARMOR_PANEL_TOP + (height * i) / slats;
    ctx.beginPath(); ctx.moveTo(-ARMOR_PANEL_HALF_W + 5, y); ctx.lineTo(ARMOR_PANEL_HALF_W - 5, y); ctx.stroke();
  }
  // rivets
  ctx.fillStyle = "#39415e";
  for (const rx of [-ARMOR_PANEL_HALF_W + 12, ARMOR_PANEL_HALF_W - 12]) {
    for (let i = 0; i < 4; i++) {
      const y = ARMOR_PANEL_TOP + 12 + ((height - 24) * i) / 3;
      ctx.beginPath(); ctx.arc(rx, y, 3, 0, Math.PI * 2); ctx.fill();
    }
  }
  // emblem on the closed panel
  if (height > 74) {
    ctx.fillStyle = "#ff4757";
    const cy = ARMOR_PANEL_TOP + height / 2;
    ctx.fillRect(-7, cy - 22, 14, 44);
    ctx.fillRect(-22, cy - 7, 44, 14);
    ctx.strokeStyle = "#7b241c"; ctx.lineWidth = 2;
    ctx.strokeRect(-7, cy - 22, 14, 44);
    ctx.strokeRect(-22, cy - 7, 44, 14);
  }
  // hazard-striped bottom bar (the moving edge)
  ctx.save();
  ctx.beginPath();
  ctx.rect(-ARMOR_PANEL_HALF_W, bottom - 13, ARMOR_PANEL_HALF_W * 2, 13);
  ctx.clip();
  ctx.fillStyle = "#ffd32a";
  ctx.fillRect(-ARMOR_PANEL_HALF_W, bottom - 13, ARMOR_PANEL_HALF_W * 2, 13);
  ctx.fillStyle = "#1c1c1e";
  for (let x = -ARMOR_PANEL_HALF_W - 16; x < ARMOR_PANEL_HALF_W + 16; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, bottom);
    ctx.lineTo(x + 12, bottom - 13);
    ctx.lineTo(x + 24, bottom - 13);
    ctx.lineTo(x + 12, bottom);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5;
  ctx.strokeRect(-ARMOR_PANEL_HALF_W, bottom - 13, ARMOR_PANEL_HALF_W * 2, 13);
  ctx.restore();
}

function drawMagicCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i <= 5; i++) {
    const a = (i * 4 * Math.PI) / 5 - Math.PI / 2;
    const px = Math.cos(a) * r * 0.78;
    const py = Math.sin(a) * r * 0.78;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

function drawDrop(ctx: CanvasRenderingContext2D, x: number, y: number, kind: "coffee" | "milktea") {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = "#2ee66b"; ctx.shadowBlur = 12;
  if (kind === "coffee") {
    ctx.fillStyle = "#f4f6ff";
    roundRect(ctx, -15, -14, 30, 34, 4); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#6f4e37";
    ctx.fillRect(-15, -6, 30, 12);
    ctx.strokeStyle = "#f4f6ff"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(19, 2, 8, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 2.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-6, -20); ctx.quadraticCurveTo(-10, -28, -5, -34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, -20); ctx.quadraticCurveTo(1, -28, 6, -34); ctx.stroke();
  } else {
    ctx.fillStyle = "#f7d9b0";
    ctx.beginPath();
    ctx.moveTo(-15, -16); ctx.lineTo(15, -16); ctx.lineTo(11, 22); ctx.lineTo(-11, 22);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#b07a3f"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#3b2a1a";
    for (const [px, py] of [[-7, 14], [2, 17], [8, 11], [-2, 8]] as const) {
      ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = "#ff6b81"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(4, -16); ctx.lineTo(14, -36); ctx.stroke();
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#d9ffe4";
  ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
  ctx.fillText(kind === "coffee" ? "コーヒー" : "ミルクティー", 0, 38);
  ctx.restore();
}

function drawShiratama(ctx: CanvasRenderingContext2D, x: number, y: number, t: number) {
  ctx.save();
  ctx.translate(x, y);
  const squash = 1 + Math.sin(t * 16) * 0.08;
  ctx.scale(squash, 2 - squash > 1.15 ? 0.92 : 1 / squash);
  ctx.shadowColor = "#ffffff"; ctx.shadowBlur = 16;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#c9d2e8"; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = "#1c1c1e";
  ctx.beginPath(); ctx.arc(-9, -4, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(10, -4, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 4, 8, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
  ctx.fillStyle = "rgba(255,107,129,0.55)";
  ctx.beginPath(); ctx.arc(-17, 5, 6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(18, 5, 6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawOrca(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, face: 1 | -1 = 1) {
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 4) * 4);
  ctx.scale(face, 1); // head/gun toward the player's facing direction
  ctx.rotate(Math.sin(t * 4) * 0.06);
  // body
  ctx.fillStyle = "#14181f";
  ctx.beginPath(); ctx.ellipse(0, 0, 46, 24, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#000"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.ellipse(8, 10, 34, 14, 0, 0, Math.PI); ctx.fill();
  ctx.beginPath(); ctx.ellipse(16, -8, 12, 6, -0.3, 0, Math.PI * 2); ctx.fill();
  // dorsal fin + tail
  ctx.fillStyle = "#14181f";
  ctx.beginPath(); ctx.moveTo(-8, -20); ctx.lineTo(2, -42); ctx.lineTo(12, -20); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-42, 0); ctx.lineTo(-66, -18 + Math.sin(t * 8) * 5); ctx.lineTo(-60, 2);
  ctx.lineTo(-66, 20 - Math.sin(t * 8) * 5); ctx.closePath(); ctx.fill();
  // flipper + eye + gun
  ctx.beginPath(); ctx.ellipse(6, 20, 16, 7, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(32, -4, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#39415e";
  roundRect(ctx, 30, 8, 30, 9, 3); ctx.fill();
  ctx.restore();
}

function drawAngel(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.beginPath(); ctx.ellipse(-24, 2, 22, 10, -0.55, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(24, 2, 22, 10, 0.55, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fdf6d8";
  ctx.beginPath();
  ctx.moveTo(-13, -2); ctx.lineTo(13, -2); ctx.lineTo(18, 34); ctx.lineTo(-18, 34);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#d9c27a"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(0, -16, 14, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#ffd32a"; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.ellipse(0, -34, 12, 4.5, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "#1c1c1e";
  ctx.beginPath(); ctx.arc(-5, -16, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(5, -16, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, -11, 5, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
  ctx.fillStyle = "#8a6d1f";
  ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
  ctx.fillText("マスダ", 0, 50);
  ctx.restore();
}

function drawIwami(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, mode: string, punchesLeft = 0, face: 1 | -1 = 1) {
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 9) * 3);
  ctx.save();
  ctx.scale(face, 1); // fist toward the target
  const hostile = mode === "chasePlayer" || mode === "recoverPlayer";
  // body
  ctx.fillStyle = hostile ? "#8e2f2f" : "#2f6e4f";
  roundRect(ctx, -15, -8, 32, 42, 9); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(1, -24, 16, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#222";
  ctx.beginPath(); ctx.arc(0, -31, 15, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#1c1c1e";
  ctx.beginPath(); ctx.arc(-5, -23, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(8, -23, 2.6, 0, Math.PI * 2); ctx.fill();
  if (hostile) {
    ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-10, -30); ctx.lineTo(-1, -27); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13, -30); ctx.lineTo(4, -27); ctx.stroke();
  }
  // big fist forward
  ctx.strokeStyle = hostile ? "#8e2f2f" : "#2f6e4f"; ctx.lineWidth = 10; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(14, 2); ctx.lineTo(36, 0); ctx.stroke();
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(46, 0, 14, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(38, -8); ctx.lineTo(38, 8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(46, -11); ctx.lineTo(46, 11); ctx.stroke();
  ctx.restore(); // un-flip so the label text is not mirrored
  if (punchesLeft > 0) {
    ctx.fillStyle = "#ffe66d";
    ctx.font = "bold 15px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`パンチ残り${punchesLeft}回`, 0, -52);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Menus + app shell
// ---------------------------------------------------------------------------

function HelpOverlay(props: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/65 p-0 sm:items-center sm:p-6" role="dialog" aria-label="操作説明">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[#151c3a] p-5 text-[#f4f6ff] shadow-xl sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black">操作説明</h2>
          <button type="button" onClick={props.onClose} aria-label="閉じる" className="rounded-lg bg-[#232c55] px-3 py-1.5 font-bold">✕</button>
        </div>
        <div className="mt-3 space-y-4 text-sm leading-relaxed text-[#c7d2f2]">
          <section>
            <h3 className="font-bold text-[#ffe66d]">📱 スマートフォン</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>画面を指でなぞると、セバスチャンが追従します。指で隠れないよう、セバスチャンは<strong>指の少し上</strong>に表示されます。</li>
              <li>指で触れている間、弾を連射します。離すと止まります。</li>
              <li>右下の大きな「アイテム」ボタンで、装備した支援アイテムを1回だけ使えます。</li>
              <li>横画面がおすすめです（縦画面でも遊べます）。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-bold text-[#ffe66d]">🖱 PC</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>マウスカーソルにセバスチャンが追従します。</li>
              <li>左クリックを押している間、0.3秒間隔で連射します。</li>
              <li>スペースキーでアイテム使用、Esc / P で一時停止。</li>
              <li>矢印キー・WASDでも移動、Z長押しでも連射できます。</li>
            </ul>
          </section>
          <section>
            <h3 className="font-bold text-[#ffe66d]">🎯 ルール</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>ボスの<strong>顔が弱点</strong>です。黄色くゆるやかに点滅する顔に弾を当てるとエビデンスHPが減ります。体やシールドに当たった弾は、黄色いまま落下弾に変わってしまうので注意（落下弾に触れるとダメージ）。</li>
              <li>最終戦Dr.Hayakawaは<strong>装甲シャッター</strong>が上下し、顔が現れた時だけダメージが通ります。装甲が閉まっている間に<strong>右・中央・左へランダムに移動</strong>するので、残像と「移動先」マーカーを見て位置を把握しましょう。現れるたびに散弾・自機追尾弾（紫のダイヤ）・魔法陣のタマ・三連レーザーの4種からランダムで攻撃してきます（予兆表示あり）。三連レーザーはセバスチャンのいる向きへランダムな3方向に撃つので、ピンクの照準線の隙間へ移動して避けましょう（方向は照準線が出た時点で固定されます）。</li>
              <li>参謀HONMAは上下だけでなく<strong>左右にもゆっくり往復</strong>します。HONMAとDr.Hayakawaの魔法陣やタマ・弾は、<strong>セバスチャンのいる側</strong>に現れてそちらへ飛んできます。ボスが左にいる時は右方向へ攻撃が来るので注意。HONMAは時々、セバスチャンの位置を狙う<strong>レーザー</strong>も撃ってきます。赤い照準線が出たら線から逃げましょう（発射直前に方向が固定されるので、最後に動けば避けられます）。Dr.Hayakawaの三連レーザーは狙い撃ちではなくランダムな3方向です。</li>
              <li>魔法陣のタマ（オレンジの玉）は<strong>自機弾3発で破壊</strong>できます。玉の上の黄色い点が残り耐久です。破壊すれば分裂弾も出ません。</li>
              <li>MATSUMOTOは画面の端から端まで縦横無尽に動き回りながら撃ってきます。赤い破線と的の予兆が出たら、狙われた場所から離れましょう（突進してきます）。KUMAのシールドからは追尾弾（紫のダイヤ）もランダムに飛んできます。Dr.Hayakawaの追尾弾は高速ですが、急に方向を変えると振り切れます。</li>
              <li>セバスチャンは格闘ゲームのように<strong>常にボスのいる方向</strong>を向き、弾もその方向へ飛びます。ボスを飛び越えて反対側へ回り込むと、向きと弾の方向が反転します（オルカやイワミも向きに合わせて動きます）。</li>
              <li>被弾するとHP-1。直後は少しの間無敵になり点滅します。</li>
              <li>上から落ちてくるコーヒー（HP+1）／ミルクティー（HP+2）を取ると回復します。</li>
              <li>勝つと次のステージが開放され、進行状況は保存されます。</li>
            </ul>
          </section>
          <p className="rounded-xl bg-[#0b1026] p-3 text-xs text-[#8fa3c8]">
            🔊 効果音とBGMが流れます。音量に注意してください。画面上部のスピーカーボタンでいつでも消せます。
          </p>
        </div>
        <button type="button" onClick={props.onClose} className="mt-4 w-full rounded-xl bg-[#2ee66b] px-4 py-3 font-bold text-[#04240f]">
          わかった
        </button>
      </div>
    </div>
  );
}

export function App() {
  const [state, setState] = useState<GameState>(() => loadState());
  const [screen, setScreen] = useState<Screen>("stages");
  const [stageN, setStageN] = useState(1);
  const [battleKey, setBattleKey] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    sound.setMuted(state.muted);
    sound.setVolume(state.volume);
  }, [state.muted, state.volume]);

  // Apply a new state locally, then persist it to localStorage. If the
  // browser refuses the write (private mode, quota), the game keeps
  // running with the in-memory state and a warning is shown.
  const commitState = (next: GameState, errorMessage: string) => {
    setState(next);
    setSaveError(persistState(next) ? "" : errorMessage);
  };

  const settingsMutation = {
    mutate: (args: { equippedItem?: ItemId; muted?: boolean; volume?: number }) =>
      commitState(applySettings(state, args), "設定の保存に失敗しました。"),
  };

  const clearMutation = {
    mutate: (stage: number) =>
      commitState(applyClear(state, stage), "クリア状況の保存に失敗しました。"),
  };

  const startBattle = (n: number) => {
    sound.unlock();
    setStageN(n);
    setBattleKey((k) => k + 1);
    setScreen("battle");
  };

  const toggleMute = () => {
    sound.unlock();
    settingsMutation.mutate({ muted: !state.muted });
  };

  if (screen === "battle") {
    const stage = STAGES.find((s) => s.n === stageN) ?? STAGES[0];
    if (!stage) return null;
    return (
      <div className="h-dvh">
        <Battle
          key={battleKey}
          stage={stage}
          item={state.equippedItem}
          muted={state.muted}
          onToggleMute={toggleMute}
          onClear={(n) => clearMutation.mutate(n)}
          onRetry={() => startBattle(stage.n)}
          onNext={stage.n < 5 ? () => startBattle(stage.n + 1) : null}
          onExit={() => setScreen("stages")}
        />
        {showHelp && <HelpOverlay onClose={() => setShowHelp(false)} />}
      </div>
    );
  }

  return (
    <div className="h-dvh overflow-y-auto bg-[#0b1026] text-[#f4f6ff]">
      <main className="mx-auto w-full max-w-3xl px-4 pb-[env(safe-area-inset-bottom)]">
        <header className="flex items-start justify-between gap-3 pt-5">
          <div>
            <h1 className="text-2xl font-black leading-tight sm:text-3xl">
              {screen === "stages" ? "ステージ選択" : "アイテム選択"}
            </h1>
            <p className="mt-1 text-sm text-[#8fa3c8]">
              セバスチャン vs エビデンス軍団。弱点を狙って全5戦を勝ち抜こう。
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={state.muted ? "音を出す" : "音を消す"}
              className="rounded-xl bg-[#1b2450] px-3 py-2.5 text-lg"
            >
              {state.muted ? "🔇" : "🔊"}
            </button>
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              className="rounded-xl bg-[#1b2450] px-3 py-2.5 text-sm font-bold"
            >
              操作説明
            </button>
          </div>
        </header>

        {saveError && <p role="alert" className="mt-4 text-center text-sm text-[#ffb3c1]">{saveError}</p>}

        {screen === "stages" && (
          <>
            <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl bg-[#151c3a] p-4">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold tracking-widest text-[#8fa3c8]">装備中の支援アイテム</div>
                <div className="mt-0.5 text-lg font-black">
                  {ITEMS.find((i) => i.id === state.equippedItem)?.emoji} {itemName(state.equippedItem)}
                  <span className="ml-2 text-xs font-normal text-[#8fa3c8]">バトル中に1回だけ使用可能</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setScreen("items")}
                className="rounded-xl bg-[#ffd32a] px-4 py-3 font-bold text-[#3a2f05]"
              >
                アイテムを選択
              </button>
            </div>

            <ol className="mt-4 space-y-3 pb-8">
              {STAGES.map((stage) => {
                const locked = stage.n > state.unlockedStage;
                const cleared = state.clearedStages.includes(stage.n);
                return (
                  <li key={stage.n}>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => startBattle(stage.n)}
                      aria-label={locked ? `${stage.label} 未開放` : `${stage.label} ${stage.title} ${stage.bossName} と戦う`}
                      className="flex w-full items-center gap-4 rounded-2xl bg-[#151c3a] p-4 text-left shadow-sm transition hover:bg-[#1b2450] disabled:opacity-55"
                    >
                      <span
                        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl font-black"
                        style={{ backgroundColor: locked ? "#232c55" : stage.color, color: stage.n === 5 && !locked ? "#151c3a" : "#fff" }}
                        aria-hidden="true"
                      >
                        {locked ? "?" : stage.n}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] font-bold tracking-widest text-[#8fa3c8]">{stage.label}</span>
                        <span className="block text-lg font-black">
                          {locked ? "????" : `vs ${stage.title} ${stage.bossName}`}
                          {cleared && <span className="ml-2 whitespace-nowrap rounded-full bg-[#2ee66b] px-2 py-0.5 align-middle text-[11px] font-bold text-[#04240f]">クリア済み</span>}
                        </span>
                        <span className="mt-0.5 block text-sm text-[#8fa3c8]">
                          {locked ? "前のステージをクリアすると開放されます。" : stage.desc}
                        </span>
                      </span>
                      <span className="shrink-0 text-xl" aria-hidden="true">{locked ? "🔒" : "▶"}</span>
                    </button>
                  </li>
                );
              })}
            </ol>

            <div className="mb-8 flex flex-wrap items-center gap-3 rounded-2xl bg-[#151c3a] p-4">
              <label htmlFor="volume" className="text-sm font-bold">音量</label>
              <input
                id="volume"
                type="range"
                min={0}
                max={100}
                value={Math.round(state.volume * 100)}
                aria-label="音量"
                onChange={(e) => {
                  const v = Number(e.target.value) / 100;
                  sound.unlock();
                  sound.setVolume(v);
                  setState((prev) => ({ ...prev, volume: v }));
                }}
                onPointerUp={(e) => settingsMutation.mutate({ volume: Number((e.target as HTMLInputElement).value) / 100 })}
                onKeyUp={(e) => settingsMutation.mutate({ volume: Number((e.target as HTMLInputElement).value) / 100 })}
                className="min-w-36 flex-1 accent-[#ffd32a]"
              />
              <span className="text-sm tabular-nums text-[#8fa3c8]">{Math.round(state.volume * 100)}%</span>
              <span className="w-full text-xs text-[#8fa3c8]">効果音・BGMが流れます。音量に注意してください。</span>
            </div>
          </>
        )}

        {screen === "items" && (
          <>
            <p className="mt-5 text-base font-bold">装備を選択してください。</p>
            <p className="mt-1 text-sm text-[#8fa3c8]">支援アイテムは1つだけ装備でき、バトル中に1回だけ使えます。</p>
            <div className="mt-4 space-y-3 pb-4" role="radiogroup" aria-label="支援アイテム">
              {ITEMS.map((item) => {
                const selected = state.equippedItem === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => { sound.unlock(); settingsMutation.mutate({ equippedItem: item.id }); }}
                    className={`flex w-full items-center gap-4 rounded-2xl p-4 text-left shadow-sm transition ${
                      selected ? "bg-[#3a2f05] outline outline-2 outline-[#ffd32a]" : "bg-[#151c3a] hover:bg-[#1b2450]"
                    }`}
                  >
                    <span className="text-4xl" aria-hidden="true">{item.emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-lg font-black">
                        {item.name}
                        {selected && <span className="ml-2 rounded-full bg-[#ffd32a] px-2 py-0.5 align-middle text-[11px] font-bold text-[#3a2f05]">装備中</span>}
                      </span>
                      <span className="mt-0.5 block text-sm text-[#aebadd]">{item.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setScreen("stages")}
              className="mb-8 w-full rounded-xl bg-[#2ee66b] px-4 py-3.5 font-bold text-[#04240f]"
            >
              {itemName(state.equippedItem)}を装備してステージ選択へ戻る
            </button>
          </>
        )}
      </main>
      {showHelp && <HelpOverlay onClose={() => setShowHelp(false)} />}
    </div>
  );
}
