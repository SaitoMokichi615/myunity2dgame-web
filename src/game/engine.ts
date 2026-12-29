import { W, H, PLAYER_MAX_HP, THROW_HP, honmaX, HONMA_LASER_FIRST_CD } from "./constants";
import { type StageDef, type Engine } from "./types";

// エンジン状態の生成と、基本的な数学ユーティリティ。

export function makePool<T>(n: number, make: () => T): T[] {
  return Array.from({ length: n }, make);
}

export function newEngine(stage: StageDef): Engine {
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
