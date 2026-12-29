import { sound } from "../audio";
import { type BossCtx } from "../bosses/context";
import { updateHayakawa } from "../bosses/hayakawa";
import { updateHonma } from "../bosses/honma";
import { updateKuma } from "../bosses/kuma";
import { updateMatsumoto } from "../bosses/matsumoto";
import { updateTomoki } from "../bosses/tomoki";
import { say as sayFn, burst as burstFn, spawnEBullet as spawnEBulletFn, spawnHoming as spawnHomingFn } from "../game/actions";
import { weakPoint, bodyHitPoint, blockerPoints } from "../game/bossCommon";
import { W, H, PLAYER_MAX_HP, ARMOR_VULNERABLE_OPEN, ARMOR_PANEL_HALF_W, ARMOR_HIT_HALF_W, ARMOR_HIT_TOP, armorHitBottomY, MAEKEN_RADIUS, IWAMI_PUNCHES, IWAMI_PUNCH_DAMAGE, IWAMI_RECOVER_SECS, FACE_DEADBAND, SHIRATAMA_DURATION, SHIRATAMA_BASE_SPEED, SHIRATAMA_MAX_SPEED, SHIRATAMA_ACCEL_SECS, THROW_R, BOSS_FACE_DEADBAND } from "../game/constants";
import { clamp, dist2 } from "../game/math";
import { type StageDef, type Engine } from "../game/types";

// シミュレーションの1ステップ（固定 1/60 秒）。プレイヤー・ボス・アイテム・弾の更新。
// 副作用関数はStepEnvで受け取り、Reactには依存しない。

export interface StepEnv {
  stage: StageDef;
  say: typeof sayFn;
  burst: typeof burstFn;
  spawnEBullet: typeof spawnEBulletFn;
  spawnHoming: typeof spawnHomingFn;
  damageBoss: (g: Engine, amount: number, x: number, y: number) => boolean;
  damagePlayer: (g: Engine) => void;
}

export function stepEngine(g: Engine, dt: number, env: StepEnv) {
  const { stage, say, burst, spawnEBullet, spawnHoming, damageBoss, damagePlayer } = env;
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
    const bossCtx: BossCtx = {
      g, dt, enraged, canFire, aimed, say, burst, spawnEBullet, spawnHoming, damagePlayer,
    };
    switch (stage.n) {
      case 1: updateTomoki(bossCtx); break;
      case 2: updateKuma(bossCtx); break;
      case 3: updateMatsumoto(bossCtx); break;
      case 4: updateHonma(bossCtx); break;
      default: updateHayakawa(bossCtx); break;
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
        const weak = weakPoint(g, stage);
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
  const weak = weakPoint(g, stage);
  const bodyHit = bodyHitPoint(g, stage);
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
}
