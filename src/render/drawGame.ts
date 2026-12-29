import { weakPoint, laserOrigin, laserEnd, blockerPoints } from "../game/bossCommon";
import { W, H, ARMOR_VULNERABLE_OPEN, ARMOR_PANEL_TOP, ARMOR_PANEL_HALF_W, ATTACK_LABEL, armorTiming, MAEKEN_DURATION, MAEKEN_RADIUS, THROW_HP, THROW_R, HAYAKAWA_ANCHOR_LABELS, smoothstep, WEAK_BLINK_PERIOD, weakBlinkPhase, PLAYER_BULLET_FILL, PLAYER_BULLET_GLOW, PLAYER_BULLET_CORE, HONMA_LASER_CHARGE, HONMA_LASER_DURATION, HONMA_LASER_WIDTH, HAYAKAWA_LASER_CHARGE, HAYAKAWA_LASER_DURATION, HAYAKAWA_LASER_WIDTH } from "../game/constants";
import { type StageDef, type Engine } from "../game/types";
import { clamp } from "../game/math";
import { roundRect, drawPlayer, drawBoss, drawMagicCircle, drawDrop, drawShiratama, drawOrca, drawAngel, drawIwami } from "./sprites";

// 1フレーム分の画面描画（背景・弾・ボス・プレイヤー・演出）。

export function drawGame(ctx: CanvasRenderingContext2D, g: Engine, stage: StageDef) {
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
    const weak = weakPoint(g, stage);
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
}
