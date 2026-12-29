import { sound } from "../audio";
import { type BossCtx } from "./context";
import { laserOrigin, laserEnd } from "../game/bossCommon";
import { W, H, honmaMagicInterval, THROW_HP, honmaX, honmaLaserInterval, HONMA_LASER_CHARGE, HONMA_LASER_LOCK_BEFORE, HONMA_LASER_DURATION, HONMA_LASER_WIDTH } from "../game/constants";
import { clamp, distToSegment } from "../game/math";

// HONMA（BATTLE 4） の行動・攻撃。
// HONMA: slow elliptical drift (x 200..780 over 14s,

export function updateHonma(ctx: BossCtx) {
  const { g, dt, enraged, canFire, aimed, say, burst, spawnEBullet, spawnHoming, damagePlayer } = ctx;
  const p = g.player;
  const boss = g.boss;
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
}
