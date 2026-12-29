import { ARMOR_VULNERABLE_OPEN } from "./constants";
import { type StageDef, type Engine } from "./types";
import { sound } from "../audio";

// バトル中の副作用（メッセージ・パーティクル・弾生成・ダメージ処理）。
// 状態はEngine、処理は関数。画面側の都合（クリア通知）はBattleFxで受け取る。

export interface BattleFx {
  stage: StageDef;
  onClear: (stageN: number) => void;
  clearSentRef: { current: boolean };
}

export function say(g: Engine, text: string, secs = 2.4) {
  g.message = text;
  g.messageT = secs;
}

export function burst(g: Engine, x: number, y: number, color: string, count: number, speed = 220) {
  let spawned = 0;
  for (const p of g.particles) {
    if (spawned >= count) break;
    if (p.active) continue;
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.7);
    p.active = true; p.x = x; p.y = y;
    p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
    p.maxLife = p.life = 0.35 + Math.random() * 0.45;
    p.color = color; p.size = 2 + Math.random() * 3.5;
    spawned++;
  }
}

export function spawnEBullet(g: Engine, x: number, y: number, vx: number, vy: number, r = 7, converted = false) {
  const b = g.eBullets.find((bb) => !bb.active);
  if (!b) return;
  b.active = true; b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.r = r; b.converted = converted;
  b.homing = false; b.life = 0;
}

export function spawnHoming(g: Engine, x: number, y: number, angle: number, speed: number, life = 4.5) {
  const b = g.eBullets.find((bb) => !bb.active);
  if (!b) return;
  b.active = true; b.x = x; b.y = y;
  b.vx = Math.cos(angle) * speed; b.vy = Math.sin(angle) * speed;
  b.r = 9; b.converted = false; b.homing = true; b.life = life;
}

export function damageBoss(fx: BattleFx, g: Engine, amount: number, x: number, y: number): boolean {
  const { stage } = fx;
  if (g.result) return false;
  // Dr.Hayakawa: no damage while the armor shutter hides his face.
  if (stage.n === 5 && g.boss.armorOpen < ARMOR_VULNERABLE_OPEN) {
    burst(g, x, y, "#ffe66d", 10, 200);
    burst(g, x, y, "#8fa3c8", 6, 140);
    sound.deflect();
    return false;
  }
  g.boss.hp -= amount;
  g.boss.flash = 0.12;
  burst(g, x, y, "#ffd32a", 8, 180);
  sound.bossHit();
  if (g.boss.hp <= 0) {
    g.boss.hp = 0;
    g.result = "win";
    g.shake = 14;
    burst(g, g.boss.x, g.boss.y, stage.color, 70, 380);
    burst(g, g.boss.x, g.boss.y, "#ffffff", 40, 260);
    sound.explosion();
    sound.stopBgm();
    window.setTimeout(() => sound.win(), 350);
    if (!fx.clearSentRef.current) {
      fx.clearSentRef.current = true;
      fx.onClear(stage.n);
    }
  }
  return true;
}

export function damagePlayer(g: Engine) {
  if (g.result || g.player.inv > 0) return;
  g.player.hp -= 1;
  g.player.inv = 1.2; // improvement: post-hit invincibility (original drained HP every frame)
  g.shake = Math.max(g.shake, 8);
  burst(g, g.player.x, g.player.y, "#ff4757", 18, 260);
  sound.playerHit();
  if (g.player.hp <= 0) {
    g.player.hp = 0;
    g.result = "lose";
    burst(g, g.player.x, g.player.y, "#8fa3c8", 60, 340);
    sound.explosion();
    sound.stopBgm();
    window.setTimeout(() => sound.lose(), 350);
  }
}
