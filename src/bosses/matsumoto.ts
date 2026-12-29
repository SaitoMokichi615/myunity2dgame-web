import { sound } from "../audio";
import { type BossCtx } from "./context";
import { MATSUMOTO_BOUNDS, MATSUMOTO_DASH_TELEGRAPH, MATSUMOTO_DASH_SPEED, matsumotoSpeed, matsumotoFireInterval, pickRoamTarget } from "../game/constants";
import { clamp } from "../game/math";

// MATSUMOTO（BATTLE 3） の行動・攻撃。
// MATSUMOTO: spins while roaming the whole field edge to

export function updateMatsumoto(ctx: BossCtx) {
  const { g, dt, enraged, canFire, aimed, say, burst, spawnEBullet, spawnHoming, damagePlayer } = ctx;
  const p = g.player;
  const boss = g.boss;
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
}
