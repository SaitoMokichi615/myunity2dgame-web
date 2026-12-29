import { sound } from "../audio";
import { type BossCtx } from "./context";
import { tomokiBurst } from "../game/constants";

// TOMOKI（BATTLE 1） の行動・攻撃。
// TOMOKI: sine period 3s; under 20 HP a multi-stage

export function updateTomoki(ctx: BossCtx) {
  const { g, dt, enraged, canFire, aimed, say, burst, spawnEBullet, spawnHoming, damagePlayer } = ctx;
  const p = g.player;
  const boss = g.boss;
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
}
