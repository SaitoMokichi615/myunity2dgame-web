import { FACE_WEAK, KUMA_SHIELD_COUNT, BODY_HIT, KUMA_SHIELD_DRAW_R, KUMA_SHIELD_HIT_R } from "./constants";
import { type StageDef, type Engine } from "./types";

// ボス共通の判定位置（弱点・シールド・レーザー原点など）。

export function shieldRadius(g: Engine): number {
  return 118 + Math.sin(g.t * 0.8) * 34;
}

export function weakPoint(g: Engine, stage: StageDef): { x: number; y: number; r: number } {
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
export function laserOrigin(g: Engine): { x: number; y: number } {
  return { x: g.boss.x + g.boss.face * 46, y: g.boss.y - 10 };
}

export function laserEnd(g: Engine): { x: number; y: number } {
  const o = laserOrigin(g);
  return {
    x: o.x + Math.cos(g.boss.laserAngle) * 1400, // past the screen edge
    y: o.y + Math.sin(g.boss.laserAngle) * 1400,
  };
}

export function bodyHitPoint(g: Engine, stage: StageDef): { x: number; y: number; r: number } {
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

export function shieldPoints(g: Engine): { x: number; y: number; r: number; vr: number }[] {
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

export function blockerPoints(g: Engine, stageN: number): { x: number; y: number; r: number; vr: number }[] {
  if (stageN === 2) {
    return shieldPoints(g);
  }
  // Dr.Hayakawa has no orbiting blockers any more; the armor shutter is
  // the blocker (handled in the player-bullet collision).
  return [];
}

