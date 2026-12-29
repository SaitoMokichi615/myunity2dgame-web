import { sound } from "../audio";
import { type BossCtx } from "./context";
import { shieldPoints } from "../game/bossCommon";
import { KUMA_HOMING_CHANCE, KUMA_HOMING_SPEED } from "../game/constants";

// KUMA（BATTLE 2） の行動・攻撃。
// KUMA: rotating shield fires left; phases at 30/20 HP

export function updateKuma(ctx: BossCtx) {
  const { g, dt, enraged, canFire, aimed, say, burst, spawnEBullet, spawnHoming, damagePlayer } = ctx;
  const p = g.player;
  const boss = g.boss;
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
}
