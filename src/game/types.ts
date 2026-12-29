import { type AttackKind } from "./constants";

// 状態の型定義（interface / type）。処理は持たない。

export type ItemId = "shiratama" | "maeken" | "orca" | "masuda" | "iwami";

export type Screen = "stages" | "items" | "battle";

export interface StageDef {
  n: number;
  label: string;
  title: string;
  bossName: string;
  hp: number;
  color: string;
  desc: string;
}

export interface ItemDef {
  id: ItemId;
  name: string;
  emoji: string;
  desc: string;
}

// ---------------------------------------------------------------------------
// Engine types
// ---------------------------------------------------------------------------

export interface Bullet {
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

export interface Particle {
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

export interface Drop {
  active: boolean;
  kind: "coffee" | "milktea";
  x: number;
  y: number;
  sway: number;
}

export interface ThrowBullet {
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

export interface Support {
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

export interface Engine {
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

export interface Hud {
  playerHp: number;
  bossHp: number;
  itemUsed: boolean;
  result: "win" | "lose" | null;
  paused: boolean;
  message: string;
}
