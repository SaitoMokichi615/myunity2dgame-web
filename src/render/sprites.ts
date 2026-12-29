import { ARMOR_PANEL_TOP, ARMOR_PANEL_HALF_W, armorTiming, armorBottomY } from "../game/constants";
import { type StageDef, type Engine } from "../game/types";

// Canvasスプライト描画（元の画像素材は埋め込まない）。

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawPlayer(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, firing: boolean, face: 1 | -1 = 1) {
  const bob = Math.sin(t * 5) * 3;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(face, 1); // mirror the whole sprite when facing left
  // cape
  ctx.fillStyle = "#2456c8";
  ctx.beginPath();
  ctx.moveTo(-14, -18);
  ctx.quadraticCurveTo(-52, 0 + Math.sin(t * 7) * 6, -40, 34);
  ctx.quadraticCurveTo(-16, 26, -8, 18);
  ctx.closePath(); ctx.fill();
  // body (suit)
  ctx.fillStyle = "#2b3a67";
  roundRect(ctx, -16, -14, 34, 46, 10); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = "#f4f6ff";
  ctx.beginPath(); ctx.moveTo(-2, -14); ctx.lineTo(10, -14); ctx.lineTo(4, 8); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#c0392b";
  ctx.beginPath(); ctx.moveTo(2, -12); ctx.lineTo(7, -12); ctx.lineTo(5, 12); ctx.lineTo(3, 12); ctx.closePath(); ctx.fill();
  // head
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(2, -32, 17, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2; ctx.stroke();
  // hair
  ctx.fillStyle = "#3b2a1a";
  ctx.beginPath(); ctx.arc(0, -38, 16, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  // eye (determined)
  ctx.fillStyle = "#1c1c1e";
  ctx.beginPath(); ctx.arc(10, -31, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(5, -38); ctx.lineTo(14, -35); ctx.stroke();
  ctx.beginPath(); ctx.arc(11, -22, 4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  // arm + gun pointing right
  ctx.strokeStyle = "#2b3a67"; ctx.lineWidth = 9; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(12, -4); ctx.lineTo(38, -6); ctx.stroke();
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(40, -6, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#39415e";
  roundRect(ctx, 38, -13, 44, 13, 4); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#ffd32a";
  ctx.fillRect(78, -10, 7, 7);
  if (firing) {
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = "#ffe66d";
    ctx.beginPath();
    ctx.moveTo(86, -7);
    ctx.lineTo(104 + Math.random() * 10, -3);
    ctx.lineTo(86, 1);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // legs
  ctx.strokeStyle = "#1d2748"; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(-4, 30); ctx.lineTo(-10, 48); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, 30); ctx.lineTo(16, 48); ctx.stroke();
  ctx.restore();
}

export function drawBoss(ctx: CanvasRenderingContext2D, g: Engine, stage: StageDef) {
  const boss = g.boss;
  const flash = boss.flash > 0;
  ctx.save();
  const chargingShake = stage.n === 3 && boss.dashPhase === "telegraph";
  ctx.translate(
    boss.x + (chargingShake ? (Math.random() - 0.5) * 9 : 0),
    boss.y + (chargingShake ? (Math.random() - 0.5) * 9 : 0),
  );
  if (stage.n === 3) ctx.rotate(g.t * ((Math.PI * 2) / 1.25) * 0.5);
  // HONMA/Hayakawa mirror toward the player's side (face = sign of
  // player.x - boss.x, deadbanded in the step). Text is counter-flipped
  // so labels never render mirrored.
  const bossFace = stage.n === 4 || stage.n === 5 ? boss.face : 1;
  if (bossFace === -1) ctx.scale(-1, 1);
  const labelText = (text: string, x: number, y: number) => {
    ctx.save();
    if (bossFace === -1) ctx.scale(-1, 1);
    ctx.fillText(text, bossFace * x, y);
    ctx.restore();
  };
  const body = (color: string) => {
    ctx.fillStyle = flash ? "#ffffff" : color;
    ctx.beginPath(); ctx.ellipse(0, 0, 62, 70, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 3.5; ctx.stroke();
  };
  const eyes = (angry = true) => {
    ctx.fillStyle = "#1c1c1e";
    ctx.beginPath(); ctx.arc(-16, -34, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(14, -34, 5, 0, Math.PI * 2); ctx.fill();
    if (angry) {
      ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 4; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-26, -48); ctx.lineTo(-8, -42); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(24, -48); ctx.lineTo(6, -42); ctx.stroke();
    }
  };
  const mouth = () => {
    ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 3.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(-2, -8, 12, 1.15 * Math.PI, 1.85 * Math.PI); ctx.stroke();
  };

  if (stage.n === 1) {
    // TOMOKI: red fighter with hachimaki headband
    body("#c0392b");
    ctx.fillStyle = "#ffd9b3";
    ctx.beginPath(); ctx.arc(0, -30, 34, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#f4f6ff";
    ctx.fillRect(-36, -58, 72, 15);
    ctx.strokeStyle = "#b8c2dd"; ctx.strokeRect(-36, -58, 72, 15);
    ctx.fillStyle = "#ff4757";
    ctx.beginPath(); ctx.arc(0, -50, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#f4f6ff"; ctx.lineWidth = 7; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(34, -52); ctx.quadraticCurveTo(58, -44 + Math.sin(g.t * 6) * 5, 66, -26); ctx.stroke();
    eyes(); mouth();
    ctx.fillStyle = "#7b241c";
    roundRect(ctx, -34, 22, 68, 16, 6); ctx.fill();
    ctx.fillStyle = "#ffd32a";
    ctx.font = "bold 15px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("TOMOKI", 0, 58);
  } else if (stage.n === 2) {
    // KUMA: bear
    ctx.fillStyle = flash ? "#fff" : "#8a5a33";
    ctx.beginPath(); ctx.arc(-40, -58, 18, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(40, -58, 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#d9a066";
    ctx.beginPath(); ctx.arc(-40, -58, 9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(40, -58, 9, 0, Math.PI * 2); ctx.fill();
    body("#a06a38");
    ctx.fillStyle = "#e8c39a";
    ctx.beginPath(); ctx.ellipse(0, 26, 34, 40, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-2, -18, 24, 17, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#3b2a1a";
    ctx.beginPath(); ctx.ellipse(-2, -26, 9, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    eyes();
    ctx.strokeStyle = "#3b2a1a"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-2, -20); ctx.lineTo(-2, -10); ctx.stroke();
    ctx.beginPath(); ctx.arc(-10, -12, 8, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(6, -12, 8, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    // claws
    ctx.strokeStyle = "#f4f6ff"; ctx.lineWidth = 4; ctx.lineCap = "round";
    for (const sx of [-58, 58]) {
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.moveTo(sx, 18 + i * 12); ctx.lineTo(sx + (sx < 0 ? -16 : 16), 24 + i * 12); ctx.stroke();
      }
    }
  } else if (stage.n === 3) {
    // MATSUMOTO: spinning purple with glasses
    body("#6c3483");
    ctx.fillStyle = "#ffd9b3";
    ctx.beginPath(); ctx.arc(0, -28, 33, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#1c1c1e";
    ctx.beginPath(); ctx.arc(0, -48, 30, Math.PI, Math.PI * 2); ctx.fill();
    eyes(false); mouth();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-16, -34, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(14, -34, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-4, -34); ctx.lineTo(2, -34); ctx.stroke();
    ctx.fillStyle = "#a55eea";
    ctx.font = "bold 14px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("MATSUMOTO", 0, 58);
    ctx.strokeStyle = "rgba(165,94,234,0.55)"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, 84, g.t * 3, g.t * 3 + 1.6); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 84, g.t * 3 + Math.PI, g.t * 3 + Math.PI + 1.6); ctx.stroke();
  } else if (stage.n === 4) {
    // HONMA: strategist wizard
    drawMagicCircle(ctx, 0, 6, 92, g.t * 1.2, "rgba(34,211,238,0.8)");
    body("#14586b");
    ctx.fillStyle = "#ffd9b3";
    ctx.beginPath(); ctx.arc(0, -26, 32, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    // wizard hat
    ctx.fillStyle = "#1b2a6b";
    ctx.beginPath();
    ctx.moveTo(-40, -48); ctx.lineTo(6, -118); ctx.lineTo(38, -48);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#ffd32a";
    ctx.font = "16px sans-serif"; ctx.textAlign = "center";
    labelText("★", 2, -72);
    ctx.fillStyle = "#22d3ee";
    ctx.fillRect(-42, -52, 84, 9);
    eyes(); mouth();
    ctx.fillStyle = "#22d3ee";
    ctx.font = "bold 15px sans-serif";
    labelText("HONMA", 0, 58);
  } else {
    // Dr.Hayakawa: white coat, stethoscope
    body("#e8ecf7");
    ctx.fillStyle = "#ffd9b3";
    ctx.beginPath(); ctx.arc(0, -30, 33, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#5b5b66";
    ctx.beginPath(); ctx.arc(0, -46, 31, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    eyes(); mouth();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-16, -34, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(14, -34, 12, 0, Math.PI * 2); ctx.stroke();
    // coat lapels + red cross
    ctx.strokeStyle = "#b8c2dd"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-6, 2); ctx.lineTo(-6, 66); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(10, 2); ctx.lineTo(10, 66); ctx.stroke();
    ctx.fillStyle = "#ff4757";
    ctx.fillRect(24, 18, 18, 6);
    ctx.fillRect(30, 12, 6, 18);
    // stethoscope
    ctx.strokeStyle = "#39415e"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(-18, 16, 18, 0.2 * Math.PI, 1.25 * Math.PI); ctx.stroke();
    ctx.fillStyle = "#8fa3c8";
    ctx.beginPath(); ctx.arc(-30, 34, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#39415e";
    ctx.font = "bold 13px sans-serif"; ctx.textAlign = "center";
    labelText("Dr.Hayakawa", 0, 62);
    drawArmorShutter(ctx, g, bossFace);
  }
  ctx.restore();
}

// Armored shutter housing for Dr.Hayakawa: the slatted panel slides up to
// reveal his face and down to hide it (like Tama in the Sazae-san ending).
export function drawArmorShutter(ctx: CanvasRenderingContext2D, g: Engine, face: 1 | -1 = 1) {
  const boss = g.boss;
  const tm = armorTiming(boss.hp);
  const telegraph =
    (boss.armorPhase === "hidden" && boss.armorT > tm.hidden - 0.45) ||
    (boss.armorPhase === "exposed" && boss.armorT > tm.exposed - 0.55);
  const shakeX = telegraph ? (Math.random() - 0.5) * 3.5 : 0;
  ctx.save();
  ctx.translate(shakeX, 0);
  // side rails
  for (const sx of [-ARMOR_PANEL_HALF_W - 9, ARMOR_PANEL_HALF_W]) {
    ctx.fillStyle = "#39415e";
    roundRect(ctx, sx, ARMOR_PANEL_TOP - 8, 9, 178, 3); ctx.fill();
    ctx.strokeStyle = "#101736"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#8fa3c8";
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.arc(sx + 4.5, ARMOR_PANEL_TOP + 14 + i * 38, 2.4, 0, Math.PI * 2); ctx.fill();
    }
  }
  // top beam + warning lamp
  ctx.fillStyle = "#2b3350";
  roundRect(ctx, -ARMOR_PANEL_HALF_W - 13, ARMOR_PANEL_TOP - 18, (ARMOR_PANEL_HALF_W + 13) * 2, 20, 5); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5; ctx.stroke();
  const lamp =
    boss.armorPhase === "exposed" ? "#2ee66b"
    : telegraph || boss.armorPhase === "opening" || boss.armorPhase === "closing"
      ? (Math.floor(g.t * 8) % 2 === 0 ? "#ffd32a" : "#8a6d1f")
      : "#ff4757";
  ctx.save();
  ctx.shadowColor = lamp; ctx.shadowBlur = 12;
  ctx.fillStyle = lamp;
  ctx.beginPath(); ctx.arc(0, ARMOR_PANEL_TOP - 8, 6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#dbe6ff";
  ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center";
  // counter-flip so the labels stay readable when the boss mirrors
  ctx.save();
  if (face === -1) ctx.scale(-1, 1);
  ctx.fillText("装甲", face * (-ARMOR_PANEL_HALF_W + 24), ARMOR_PANEL_TOP - 4);
  ctx.fillText("装甲", face * (ARMOR_PANEL_HALF_W - 24), ARMOR_PANEL_TOP - 4);
  ctx.restore();
  // slatted panel: top fixed, bottom edge rises/falls with armorOpen
  const bottom = armorBottomY(boss.armorOpen);
  const height = Math.max(10, bottom - ARMOR_PANEL_TOP);
  const grad = ctx.createLinearGradient(-ARMOR_PANEL_HALF_W, 0, ARMOR_PANEL_HALF_W, 0);
  grad.addColorStop(0, "#5b6a94");
  grad.addColorStop(0.5, "#aebadd");
  grad.addColorStop(1, "#5b6a94");
  ctx.fillStyle = grad;
  roundRect(ctx, -ARMOR_PANEL_HALF_W, ARMOR_PANEL_TOP, ARMOR_PANEL_HALF_W * 2, height, 6); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 3; ctx.stroke();
  // slats compress as the shutter rolls up
  ctx.strokeStyle = "rgba(16,23,54,0.45)";
  ctx.lineWidth = 2;
  const slats = 7;
  for (let i = 1; i < slats; i++) {
    const y = ARMOR_PANEL_TOP + (height * i) / slats;
    ctx.beginPath(); ctx.moveTo(-ARMOR_PANEL_HALF_W + 5, y); ctx.lineTo(ARMOR_PANEL_HALF_W - 5, y); ctx.stroke();
  }
  // rivets
  ctx.fillStyle = "#39415e";
  for (const rx of [-ARMOR_PANEL_HALF_W + 12, ARMOR_PANEL_HALF_W - 12]) {
    for (let i = 0; i < 4; i++) {
      const y = ARMOR_PANEL_TOP + 12 + ((height - 24) * i) / 3;
      ctx.beginPath(); ctx.arc(rx, y, 3, 0, Math.PI * 2); ctx.fill();
    }
  }
  // emblem on the closed panel
  if (height > 74) {
    ctx.fillStyle = "#ff4757";
    const cy = ARMOR_PANEL_TOP + height / 2;
    ctx.fillRect(-7, cy - 22, 14, 44);
    ctx.fillRect(-22, cy - 7, 44, 14);
    ctx.strokeStyle = "#7b241c"; ctx.lineWidth = 2;
    ctx.strokeRect(-7, cy - 22, 14, 44);
    ctx.strokeRect(-22, cy - 7, 44, 14);
  }
  // hazard-striped bottom bar (the moving edge)
  ctx.save();
  ctx.beginPath();
  ctx.rect(-ARMOR_PANEL_HALF_W, bottom - 13, ARMOR_PANEL_HALF_W * 2, 13);
  ctx.clip();
  ctx.fillStyle = "#ffd32a";
  ctx.fillRect(-ARMOR_PANEL_HALF_W, bottom - 13, ARMOR_PANEL_HALF_W * 2, 13);
  ctx.fillStyle = "#1c1c1e";
  for (let x = -ARMOR_PANEL_HALF_W - 16; x < ARMOR_PANEL_HALF_W + 16; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, bottom);
    ctx.lineTo(x + 12, bottom - 13);
    ctx.lineTo(x + 24, bottom - 13);
    ctx.lineTo(x + 12, bottom);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5;
  ctx.strokeRect(-ARMOR_PANEL_HALF_W, bottom - 13, ARMOR_PANEL_HALF_W * 2, 13);
  ctx.restore();
}

export function drawMagicCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i <= 5; i++) {
    const a = (i * 4 * Math.PI) / 5 - Math.PI / 2;
    const px = Math.cos(a) * r * 0.78;
    const py = Math.sin(a) * r * 0.78;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawDrop(ctx: CanvasRenderingContext2D, x: number, y: number, kind: "coffee" | "milktea") {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = "#2ee66b"; ctx.shadowBlur = 12;
  if (kind === "coffee") {
    ctx.fillStyle = "#f4f6ff";
    roundRect(ctx, -15, -14, 30, 34, 4); ctx.fill();
    ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#6f4e37";
    ctx.fillRect(-15, -6, 30, 12);
    ctx.strokeStyle = "#f4f6ff"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(19, 2, 8, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 2.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-6, -20); ctx.quadraticCurveTo(-10, -28, -5, -34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, -20); ctx.quadraticCurveTo(1, -28, 6, -34); ctx.stroke();
  } else {
    ctx.fillStyle = "#f7d9b0";
    ctx.beginPath();
    ctx.moveTo(-15, -16); ctx.lineTo(15, -16); ctx.lineTo(11, 22); ctx.lineTo(-11, 22);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#b07a3f"; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = "#3b2a1a";
    for (const [px, py] of [[-7, 14], [2, 17], [8, 11], [-2, 8]] as const) {
      ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = "#ff6b81"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(4, -16); ctx.lineTo(14, -36); ctx.stroke();
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#d9ffe4";
  ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
  ctx.fillText(kind === "coffee" ? "コーヒー" : "ミルクティー", 0, 38);
  ctx.restore();
}

export function drawShiratama(ctx: CanvasRenderingContext2D, x: number, y: number, t: number) {
  ctx.save();
  ctx.translate(x, y);
  const squash = 1 + Math.sin(t * 16) * 0.08;
  ctx.scale(squash, 2 - squash > 1.15 ? 0.92 : 1 / squash);
  ctx.shadowColor = "#ffffff"; ctx.shadowBlur = 16;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#c9d2e8"; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = "#1c1c1e";
  ctx.beginPath(); ctx.arc(-9, -4, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(10, -4, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 4, 8, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
  ctx.fillStyle = "rgba(255,107,129,0.55)";
  ctx.beginPath(); ctx.arc(-17, 5, 6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(18, 5, 6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function drawOrca(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, face: 1 | -1 = 1) {
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 4) * 4);
  ctx.scale(face, 1); // head/gun toward the player's facing direction
  ctx.rotate(Math.sin(t * 4) * 0.06);
  // body
  ctx.fillStyle = "#14181f";
  ctx.beginPath(); ctx.ellipse(0, 0, 46, 24, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#000"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.ellipse(8, 10, 34, 14, 0, 0, Math.PI); ctx.fill();
  ctx.beginPath(); ctx.ellipse(16, -8, 12, 6, -0.3, 0, Math.PI * 2); ctx.fill();
  // dorsal fin + tail
  ctx.fillStyle = "#14181f";
  ctx.beginPath(); ctx.moveTo(-8, -20); ctx.lineTo(2, -42); ctx.lineTo(12, -20); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-42, 0); ctx.lineTo(-66, -18 + Math.sin(t * 8) * 5); ctx.lineTo(-60, 2);
  ctx.lineTo(-66, 20 - Math.sin(t * 8) * 5); ctx.closePath(); ctx.fill();
  // flipper + eye + gun
  ctx.beginPath(); ctx.ellipse(6, 20, 16, 7, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(32, -4, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#39415e";
  roundRect(ctx, 30, 8, 30, 9, 3); ctx.fill();
  ctx.restore();
}

export function drawAngel(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.beginPath(); ctx.ellipse(-24, 2, 22, 10, -0.55, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(24, 2, 22, 10, 0.55, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fdf6d8";
  ctx.beginPath();
  ctx.moveTo(-13, -2); ctx.lineTo(13, -2); ctx.lineTo(18, 34); ctx.lineTo(-18, 34);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#d9c27a"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(0, -16, 14, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#ffd32a"; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.ellipse(0, -34, 12, 4.5, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "#1c1c1e";
  ctx.beginPath(); ctx.arc(-5, -16, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(5, -16, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, -11, 5, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
  ctx.fillStyle = "#8a6d1f";
  ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
  ctx.fillText("マスダ", 0, 50);
  ctx.restore();
}

export function drawIwami(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, mode: string, punchesLeft = 0, face: 1 | -1 = 1) {
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 9) * 3);
  ctx.save();
  ctx.scale(face, 1); // fist toward the target
  const hostile = mode === "chasePlayer" || mode === "recoverPlayer";
  // body
  ctx.fillStyle = hostile ? "#8e2f2f" : "#2f6e4f";
  roundRect(ctx, -15, -8, 32, 42, 9); ctx.fill();
  ctx.strokeStyle = "#101736"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(1, -24, 16, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#222";
  ctx.beginPath(); ctx.arc(0, -31, 15, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#1c1c1e";
  ctx.beginPath(); ctx.arc(-5, -23, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(8, -23, 2.6, 0, Math.PI * 2); ctx.fill();
  if (hostile) {
    ctx.strokeStyle = "#1c1c1e"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-10, -30); ctx.lineTo(-1, -27); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13, -30); ctx.lineTo(4, -27); ctx.stroke();
  }
  // big fist forward
  ctx.strokeStyle = hostile ? "#8e2f2f" : "#2f6e4f"; ctx.lineWidth = 10; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(14, 2); ctx.lineTo(36, 0); ctx.stroke();
  ctx.fillStyle = "#ffd9b3";
  ctx.beginPath(); ctx.arc(46, 0, 14, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#8a5a33"; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(38, -8); ctx.lineTo(38, 8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(46, -11); ctx.lineTo(46, 11); ctx.stroke();
  ctx.restore(); // un-flip so the label text is not mirrored
  if (punchesLeft > 0) {
    ctx.fillStyle = "#ffe66d";
    ctx.font = "bold 15px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`パンチ残り${punchesLeft}回`, 0, -52);
  }
  ctx.restore();
}
