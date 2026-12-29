import { sound } from "../audio";
import { type BossCtx } from "./context";
import { W, H, type AttackKind, ATTACK_LABEL, armorTiming, HAYAKAWA_MAGIC_WEIGHT, HAYAKAWA_MAGIC_SHOTS, HAYAKAWA_MAGIC_SHOTS_LOW, HAYAKAWA_MAGIC_INTERVAL, HAYAKAWA_MAGIC_INTERVAL_LOW, HAYAKAWA_HOMING_SHOTS, HAYAKAWA_HOMING_INTERVAL, HAYAKAWA_HOMING_INTERVAL_LOW, HAYAKAWA_HOMING_SPEED, HAYAKAWA_HOMING_SPEED_LOW, THROW_HP, HAYAKAWA_ANCHORS, HAYAKAWA_ANCHOR_LABELS, HAYAKAWA_STAY_CHANCE, smoothstep, HAYAKAWA_LASER_WEIGHT, HAYAKAWA_LASER_CHARGE, HAYAKAWA_LASER_DURATION, HAYAKAWA_LASER_WIDTH, pickHayakawaLaserAngles } from "../game/constants";
import { clamp, distToSegment } from "../game/math";

// Dr.Hayakawa（FINAL BATTLE） の行動・攻撃。
// Dr.Hayakawa: armor shutter rises/falls (Tama-style);

export function updateHayakawa(ctx: BossCtx) {
  const { g, dt, enraged, canFire, aimed, say, burst, spawnEBullet, spawnHoming, damagePlayer } = ctx;
  const p = g.player;
  const boss = g.boss;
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
}
