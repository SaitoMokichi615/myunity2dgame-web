import { useCallback, useEffect, useRef, useState } from "react";
import { sound } from "../audio";
import { say, burst, spawnEBullet, spawnHoming, damageBoss as damageBossFx, damagePlayer } from "../game/actions";
import { weakPoint, laserOrigin, laserEnd, bodyHitPoint, blockerPoints } from "../game/bossCommon";
import { stepEngine } from "../engine/step";
import { drawGame } from "../render/drawGame";
import { W, H, PLAYER_MAX_HP, ARMOR_VULNERABLE_OPEN, ARMOR_HIT_HALF_W, ARMOR_HIT_TOP, type AttackKind, armorHitBottomY, MAEKEN_DURATION, MAEKEN_STUN, IWAMI_PUNCHES, IWAMI_PUNCH_DAMAGE, IWAMI_RECOVER_SECS, IWAMI_DURATION, SHIRATAMA_DURATION, SHIRATAMA_BASE_SPEED, honmaMagicInterval, HAYAKAWA_MAGIC_WEIGHT, HAYAKAWA_MAGIC_SHOTS, HAYAKAWA_MAGIC_SHOTS_LOW, HAYAKAWA_MAGIC_INTERVAL, HAYAKAWA_MAGIC_INTERVAL_LOW, tomokiBurst, KUMA_HOMING_CHANCE, MATSUMOTO_BOUNDS, MATSUMOTO_DASH_SPEED, matsumotoSpeed, matsumotoFireInterval, HAYAKAWA_HOMING_SHOTS, HAYAKAWA_HOMING_SPEED, HAYAKAWA_HOMING_SPEED_LOW, THROW_HP, HAYAKAWA_ANCHORS, HAYAKAWA_ANCHOR_LABELS, HAYAKAWA_STAY_CHANCE, HONMA_CENTER_X, HONMA_X_AMP, HONMA_X_PERIOD, WEAK_BLINK_PERIOD, weakBlinkPhase, PLAYER_BULLET_FILL, honmaLaserInterval, HONMA_LASER_CHARGE, HONMA_LASER_LOCK_BEFORE, HONMA_LASER_DURATION, HONMA_LASER_WIDTH, HAYAKAWA_LASER_WEIGHT, HAYAKAWA_LASER_COUNT, HAYAKAWA_LASER_CHARGE, HAYAKAWA_LASER_DURATION, HAYAKAWA_LASER_WIDTH, HAYAKAWA_LASER_FAN_DEG, HAYAKAWA_LASER_MIN_GAP_DEG } from "../game/constants";
import { type ItemId, type StageDef, type Engine, type Hud } from "../game/types";
import { itemName } from "../game/data";
import { newEngine } from "../game/engine";
import { clamp } from "../game/math";

// バトル画面（入力・ループ・HUD）。更新と描画は engine/ render/ に委譲。

export function Battle(props: {
  stage: StageDef;
  item: ItemId;
  muted: boolean;
  onToggleMute: () => void;
  onClear: (stage: number) => void;
  onRetry: () => void;
  onNext: (() => void) | null;
  onExit: () => void;
}) {
  const { stage, item } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  if (!engineRef.current) engineRef.current = newEngine(stage);
  const clearSentRef = useRef(false);
  const [hud, setHud] = useState<Hud>({
    playerHp: PLAYER_MAX_HP, bossHp: stage.hp, itemUsed: false, result: null, paused: false, message: "",
  });
  const hudRef = useRef(hud);
  const propsRef = useRef(props);
  propsRef.current = props;

  const syncHud = useCallback(() => {
    const g = engineRef.current;
    if (!g) return;
    const next: Hud = {
      playerHp: g.player.hp,
      bossHp: Math.max(0, g.boss.hp),
      itemUsed: g.itemUsed,
      result: g.result,
      paused: g.paused,
      message: g.messageT > 0 ? g.message : "",
    };
    const prev = hudRef.current;
    if (
      prev.playerHp !== next.playerHp || prev.bossHp !== next.bossHp ||
      prev.itemUsed !== next.itemUsed || prev.result !== next.result ||
      prev.paused !== next.paused || prev.message !== next.message
    ) {
      hudRef.current = next;
      setHud(next);
    }
  }, []);

  // 副作用・更新・描画は game/ engine/ render/ の関数に委譲する。
  const damageBoss = useCallback(
    (g: Engine, amount: number, x: number, y: number): boolean =>
      damageBossFx({ stage, clearSentRef, onClear: (n) => propsRef.current.onClear(n) }, g, amount, x, y),
    [stage],
  );
  const damagePlayerCb = useCallback((g: Engine) => damagePlayer(g), []);

  const useItem = useCallback(() => {
    const g = engineRef.current;
    if (!g || g.itemUsed || g.result || g.paused) return;
    g.itemUsed = true;
    const s = g.support;
    s.active = true;
    s.kind = item;
    s.tick = 0;
    sound.unlock();
    sound.itemUse();
    const face = g.player.face;
    s.face = face;
    if (item === "shiratama") {
      s.t = SHIRATAMA_DURATION; s.x = g.player.x + 60 * face; s.y = g.player.y;
      const a = face === 1 ? -0.6 + Math.random() * 0.4 : Math.PI + 0.6 - Math.random() * 0.4;
      s.vx = Math.cos(a) * SHIRATAMA_BASE_SPEED; s.vy = Math.sin(a) * SHIRATAMA_BASE_SPEED;
      say(g, "シラタマ発射！自分にも当たるので注意！");
    } else if (item === "maeken") {
      s.t = MAEKEN_DURATION; s.x = g.player.x; s.y = g.player.y;
      let cleared = 0;
      for (const b of g.eBullets) if (b.active) { b.active = false; cleared++; }
      for (const th of g.throws) if (th.active && th.launched) th.active = false;
      g.boss.stun = Math.max(g.boss.stun, MAEKEN_STUN);
      // the barrier also stops both lasers outright (charge or firing)
      g.boss.laserPhase = "idle";
      g.boss.laserLocked = false;
      g.boss.laserCd = Math.max(g.boss.laserCd, honmaLaserInterval(g.boss.hp));
      g.boss.triLaserPhase = "idle";
      g.boss.triLaserT = 0;
      g.boss.triLaserAngles = [];
      say(g, `マエケンのバリア！敵弾${cleared}発を消去！（${MAEKEN_DURATION}秒）`);
    } else if (item === "orca") {
      s.t = 15; s.x = g.player.x - 56 * face; s.y = g.player.y + 58;
      say(g, "オルカ参戦！射撃間隔0.1秒！");
    } else if (item === "masuda") {
      s.t = 8; s.x = g.player.x; s.y = g.player.y;
      say(g, "マスダの回復エリア！中に入って回復しよう");
    } else {
      // iwami: seeks milk tea if present, otherwise turns on the player
      const tea = g.drops.find((d) => d.active && d.kind === "milktea");
      s.t = IWAMI_DURATION; s.x = g.player.x + 40 * face; s.y = g.player.y - 40;
      s.punchesLeft = IWAMI_PUNCHES;
      s.mode = tea ? "seekTea" : "chasePlayer";
      say(g, tea ? "イワミ、ミルクティーに反応した！" : "イワミ「ミルクティーがない…」襲ってくる！", 3);
    }
    syncHud();
  }, [item, say, syncHud]);

  // ----- simulation step (fixed 1/60) -----
  const step = useCallback(
    (g: Engine, dt: number) =>
      stepEngine(g, dt, { stage, say, burst, spawnEBullet, spawnHoming, damageBoss, damagePlayer: damagePlayerCb }),
    [damageBoss, damagePlayerCb, stage],
  );

  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, g: Engine) => drawGame(ctx, g, stage),
    [stage],
  );

  // ----- main loop with fixed timestep -----
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const g = engineRef.current;
    if (!canvas || !wrap || !g) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    sound.unlock();
    sound.startBgm(stage.n === 5);

    const fit = () => {
      const rect = wrap.getBoundingClientRect();
      const scale = Math.min(rect.width / W, rect.height / H);
      const cw = Math.floor(W * scale);
      const ch = Math.floor(H * scale);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.style.width = `${cw}px`;
      canvas.style.height = `${ch}px`;
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const FIXED = 1 / 60;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      let frameDt = (now - last) / 1000;
      last = now;
      frameDt = Math.min(frameDt, 0.1); // clamp: same speed on any device
      acc += frameDt;
      let steps = 0;
      while (acc >= FIXED && steps < 4) {
        step(g, FIXED);
        acc -= FIXED;
        steps++;
      }
      if (steps === 4) acc = 0;
      const scaleX = canvas.width / W;
      const scaleY = canvas.height / H;
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      draw(ctx, g);
      syncHud();
    };
    raf = requestAnimationFrame(frame);

    // verification hook (state snapshot + forced events for automated checks)
    const w = window as unknown as { __myunityGame?: unknown };
    w.__myunityGame = {
      snapshot: () => ({
        playerHp: g.player.hp, bossHp: g.boss.hp, result: g.result,
        itemUsed: g.itemUsed, paused: g.paused,
        player: { x: Math.round(g.player.x), y: Math.round(g.player.y) },
        playerFace: g.player.face,
        supportFace: g.support.face,
        pBulletVx: g.pBullets.filter((b) => b.active).map((b) => Math.round(b.vx)),
        iwami: { punches: IWAMI_PUNCHES, damage: IWAMI_PUNCH_DAMAGE, recover: IWAMI_RECOVER_SECS },
        boss: { x: Math.round(g.boss.x), y: Math.round(g.boss.y) },
        pBullets: g.pBullets.filter((b) => b.active).length,
        eBullets: g.eBullets.filter((b) => b.active).length,
        drops: g.drops.filter((d) => d.active).map((d) => d.kind),
        supportActive: g.support.active,
        supportKind: g.support.kind,
        supportT: Math.round(g.support.t * 100) / 100,
        supportMode: g.support.mode,
        punchesLeft: g.support.punchesLeft,
        supportSpeed: Math.round(Math.hypot(g.support.vx, g.support.vy)),
        supportPos: { x: Math.round(g.support.x), y: Math.round(g.support.y) },
        weakR: weakPoint(g, stage).r,
        weak: { x: Math.round(weakPoint(g, stage).x), y: Math.round(weakPoint(g, stage).y), r: weakPoint(g, stage).r },
        armorPhase: g.boss.armorPhase,
        armorOpen: Math.round(g.boss.armorOpen * 100) / 100,
        armorHit: stage.n === 5
          ? {
              w: ARMOR_HIT_HALF_W * 2,
              h: Math.round(armorHitBottomY(g.boss.armorOpen) - ARMOR_HIT_TOP),
              bottom: Math.round(armorHitBottomY(g.boss.armorOpen)),
            }
          : null,
        attackKind: g.boss.attackKind,
        lastAttack: g.boss.lastAttack,
        attackShots: g.boss.attackShots,
        magicTuning: {
          honmaInterval: honmaMagicInterval(g.boss.hp),
          hayakawaWeight: HAYAKAWA_MAGIC_WEIGHT,
          hayakawaShots: g.boss.hp < 40 ? HAYAKAWA_MAGIC_SHOTS_LOW : HAYAKAWA_MAGIC_SHOTS,
          hayakawaInterval: g.boss.hp < 40 ? HAYAKAWA_MAGIC_INTERVAL_LOW : HAYAKAWA_MAGIC_INTERVAL,
        },
        homingBullets: g.eBullets.filter((b) => b.active && b.homing).length,
        homingSpeeds: g.eBullets
          .filter((b) => b.active && b.homing)
          .map((b) => Math.round(Math.hypot(b.vx, b.vy))),
        throwBullets: g.throws.filter((t) => t.active).length,
        throwHp: g.throws.filter((t) => t.active).map((t) => t.hp),
        throwDetails: g.throws
          .filter((t) => t.active)
          .map((t) => ({
            x: Math.round(t.x), y: Math.round(t.y),
            vx: Math.round(t.vx), vy: Math.round(t.vy), launched: t.launched,
          })),
        eBulletVx: g.eBullets.filter((b) => b.active).map((b) => Math.round(b.vx)),
        bossFace: g.boss.face,
        attackSide: g.player.x >= g.boss.x ? 1 : -1,
        hayakawaMove: {
          anchors: HAYAKAWA_ANCHORS,
          anchorIdx: g.boss.anchorIdx,
          anchorLabel: HAYAKAWA_ANCHOR_LABELS[g.boss.anchorIdx] ?? null,
          slideFromX: Math.round(g.boss.slideFromX),
          slideToX: Math.round(g.boss.slideToX),
          sliding:
            g.boss.armorPhase === "hidden" &&
            Math.abs(g.boss.slideToX - g.boss.slideFromX) > 4,
          stayChance: HAYAKAWA_STAY_CHANCE,
        },
        honmaMove: {
          minX: HONMA_CENTER_X - HONMA_X_AMP,
          maxX: HONMA_CENTER_X + HONMA_X_AMP,
          period: HONMA_X_PERIOD,
        },
        tomokiBurst: tomokiBurst(g.boss.hp),
        burstLeft: g.boss.burstLeft,
        kumaHomingChance: KUMA_HOMING_CHANCE,
        dashPhase: g.boss.dashPhase,
        dashCd: Math.round(g.boss.dashCd * 100) / 100,
        roamTarget: { x: Math.round(g.boss.roamX), y: Math.round(g.boss.roamY) },
        bossVel: { x: Math.round(g.boss.velX), y: Math.round(g.boss.velY) },
        matsumoto: {
          bounds: MATSUMOTO_BOUNDS,
          speed: matsumotoSpeed(g.boss.hp),
          fireInterval: matsumotoFireInterval(g.boss.hp),
          dashSpeed: MATSUMOTO_DASH_SPEED,
        },
        hayakawaHomingShots: HAYAKAWA_HOMING_SHOTS,
        hayakawaHomingSpeed: g.boss.hp < 40 ? HAYAKAWA_HOMING_SPEED_LOW : HAYAKAWA_HOMING_SPEED,
        shieldCount: blockerPoints(g, stage.n).length,
        shieldHitR: blockerPoints(g, stage.n)[0]?.r ?? null,
        bodyHit: {
          x: Math.round(bodyHitPoint(g, stage).x),
          y: Math.round(bodyHitPoint(g, stage).y),
          r: bodyHitPoint(g, stage).r,
        },
        bossStun: Math.round(g.boss.stun * 100) / 100,
        weakBlink: {
          period: WEAK_BLINK_PERIOD,
          phase: Math.round(weakBlinkPhase(g.t) * 1000) / 1000,
          faceExposed: stage.n !== 5 || g.boss.armorOpen >= ARMOR_VULNERABLE_OPEN,
        },
        convertedBullets: g.eBullets.filter((b) => b.active && b.converted).length,
        fallingBulletColor: PLAYER_BULLET_FILL,
        playerBulletColor: PLAYER_BULLET_FILL,
        laser: {
          phase: g.boss.laserPhase,
          cd: Math.round(g.boss.laserCd * 100) / 100,
          t: Math.round(g.boss.laserT * 100) / 100,
          locked: g.boss.laserLocked,
          angleDeg: Math.round(((g.boss.laserAngle * 180) / Math.PI) * 10) / 10,
          origin: { x: Math.round(laserOrigin(g).x), y: Math.round(laserOrigin(g).y) },
          end: { x: Math.round(laserEnd(g).x), y: Math.round(laserEnd(g).y) },
          interval: honmaLaserInterval(g.boss.hp),
          charge: HONMA_LASER_CHARGE,
          lockBefore: HONMA_LASER_LOCK_BEFORE,
          duration: HONMA_LASER_DURATION,
          width: HONMA_LASER_WIDTH,
        },
        hayakawaLaser: {
          phase: g.boss.triLaserPhase,
          t: Math.round(g.boss.triLaserT * 100) / 100,
          count: HAYAKAWA_LASER_COUNT,
          anglesDeg: g.boss.triLaserAngles.map(
            (a) => Math.round(((a * 180) / Math.PI) * 10) / 10,
          ),
          origin: { x: Math.round(g.boss.triLaserOx), y: Math.round(g.boss.triLaserOy) },
          ends: g.boss.triLaserAngles.map((a) => ({
            x: Math.round(g.boss.triLaserOx + Math.cos(a) * 1400),
            y: Math.round(g.boss.triLaserOy + Math.sin(a) * 1400),
          })),
          charge: HAYAKAWA_LASER_CHARGE,
          duration: HAYAKAWA_LASER_DURATION,
          width: HAYAKAWA_LASER_WIDTH,
          fanDeg: HAYAKAWA_LASER_FAN_DEG,
          minGapDeg: HAYAKAWA_LASER_MIN_GAP_DEG,
          weight: HAYAKAWA_LASER_WEIGHT,
          magicWeight: HAYAKAWA_MAGIC_WEIGHT,
        },
      }),
      damageBoss: (n: number) => {
        const w = weakPoint(g, stage);
        return damageBoss(g, n, w.x, w.y);
      },
      setArmor: (phase: "hidden" | "opening" | "exposed" | "closing") => {
        g.boss.armorPhase = phase;
        g.boss.armorT = 0;
        g.boss.armorOpen = phase === "exposed" ? 1 : phase === "hidden" ? 0 : g.boss.armorOpen;
        if (phase === "hidden") { g.boss.slideFromX = g.boss.x; g.boss.slideToX = g.boss.x; }
      },
      forceAttack: (kind: AttackKind) => {
        g.boss.armorPhase = "exposed";
        g.boss.armorOpen = 1;
        g.boss.armorT = 0;
        g.boss.attackKind = kind;
        g.boss.lastAttack = kind;
        g.boss.attackCd = 0;
        g.boss.triLaserPhase = "idle";
        g.boss.triLaserT = 0;
        g.boss.triLaserAngles = [];
        g.boss.attackShots = kind === "magic"
          ? (g.boss.hp < 40 ? HAYAKAWA_MAGIC_SHOTS_LOW : HAYAKAWA_MAGIC_SHOTS)
          : kind === "homing" ? HAYAKAWA_HOMING_SHOTS
          : kind === "laser" ? 1 : 3;
      },
      damagePlayer: () => { g.player.inv = 0; damagePlayer(g); },
      useItem: () => useItem(),
      spawnDrop: (kind: "coffee" | "milktea") => {
        const d = g.drops.find((dd) => !dd.active);
        if (d) { d.active = true; d.kind = kind; d.x = g.player.x; d.y = g.player.y - 160; d.sway = 0; }
      },
      setPlayerTarget: (x: number, y: number) => { g.player.tx = x; g.player.ty = y; },
      setFiring: (on: boolean) => { g.player.firing = on; },
      spawnPlayerBullet: (x: number, y: number, vx = 360, vy = 0) => {
        const b = g.pBullets.find((bb) => !bb.active);
        if (b) { b.active = true; b.converted = false; b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.r = 6; }
      },
      placeSupport: (x: number, y: number) => { g.support.x = x; g.support.y = y; },
      placeBoss: (x: number, y: number) => {
        g.boss.x = x; g.boss.y = y; g.boss.roamX = x; g.boss.roamY = y;
        g.boss.velX = 0; g.boss.velY = 0;
        g.boss.slideFromX = x; g.boss.slideToX = x;
      },
      placePlayer: (x: number, y: number) => {
        g.player.x = x; g.player.y = y; g.player.tx = x; g.player.ty = y;
      },
      forceDash: () => { g.boss.dashCd = 0; },
      forceLaser: () => { if (g.boss.laserPhase === "idle") g.boss.laserCd = 0; },
      spawnThrow: (x = 500, y = 300) => {
        const th = g.throws.find((t) => !t.active);
        if (th) {
          th.active = true; th.launched = true; th.age = 1; th.splitCd = 99;
          th.hp = THROW_HP; th.flash = 0;
          th.x = x; th.y = y; th.vx = -30; th.vy = 0; th.rot45 = false;
        }
      },
    };

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      sound.stopBgm();
      delete w.__myunityGame;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.n]);

  // ----- input -----
  const toLogical = (e: React.PointerEvent): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const g = engineRef.current;
    const pos = toLogical(e);
    if (!g || !pos) return;
    e.preventDefault();
    sound.unlock();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    // touch: follow a point above the finger so the player stays visible
    const offsetY = e.pointerType === "mouse" ? 0 : 84;
    g.player.tx = clamp(pos.x, 30, W - 30);
    g.player.ty = clamp(pos.y - offsetY, 40, H - 36);
    g.player.firing = true;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = engineRef.current;
    const pos = toLogical(e);
    if (!g || !pos) return;
    if (e.pointerType === "mouse") {
      g.player.tx = clamp(pos.x, 30, W - 30);
      g.player.ty = clamp(pos.y, 40, H - 36);
    } else if (g.player.firing) {
      g.player.tx = clamp(pos.x, 30, W - 30);
      g.player.ty = clamp(pos.y - 84, 40, H - 36);
    }
  };

  const endPointer = () => {
    const g = engineRef.current;
    if (g) g.player.firing = false;
  };

  const togglePause = useCallback(() => {
    const g = engineRef.current;
    if (!g || g.result) return;
    g.paused = !g.paused;
    if (g.paused) sound.stopBgm();
    else { sound.unlock(); sound.startBgm(stage.n === 5); }
    syncHud();
  }, [stage.n, syncHud]);

  useEffect(() => {
    const g = engineRef.current;
    if (!g) return;
    const down = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === " ") {
        e.preventDefault();
        useItem();
        return;
      }
      if (key === "escape" || key === "p") { togglePause(); return; }
      if (["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) e.preventDefault();
      g.keys.add(key);
    };
    const up = (e: KeyboardEvent) => g.keys.delete(e.key.toLowerCase());
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [togglePause, useItem]);

  const bossLabel = stage.n === 5 ? "Dr.HAYAKAWA HP" : "エビデンスHP";

  return (
    <div className="flex h-full flex-col bg-[#0b1026] text-[#f4f6ff]">
      {/* HUD */}
      <div className="grid grid-cols-4 items-center gap-x-3 gap-y-1 px-3 pb-1 pt-safe sm:px-4">
        <div className="order-4 col-span-2 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <span className="whitespace-nowrap text-[11px] font-bold sm:text-sm">セバスチャン</span>
            <span className="whitespace-nowrap text-[11px] tabular-nums text-[#8fa3c8] sm:text-xs">{hud.playerHp}/{PLAYER_MAX_HP}</span>
          </div>
          <div className="mt-0.5 h-3 overflow-hidden rounded-full bg-[#232c55]" role="img" aria-label={`セバスチャンHP ${hud.playerHp}`}>
            <div
              className="h-full rounded-full bg-[#2ee66b] transition-[width] duration-200"
              style={{ width: `${(hud.playerHp / PLAYER_MAX_HP) * 100}%` }}
            />
          </div>
          <div className="mt-0.5 hidden text-[11px] leading-none text-[#ff6b81] sm:block" aria-hidden="true">
            {"♥".repeat(hud.playerHp)}{"♡".repeat(PLAYER_MAX_HP - hud.playerHp)}
          </div>
        </div>
        <div className="order-1 col-span-2 min-w-0">
          <div className="text-[10px] font-bold tracking-widest text-[#8fa3c8]">{stage.label}</div>
          <div className="whitespace-nowrap text-[11px] font-black sm:text-sm">{stage.title} {stage.bossName}</div>
        </div>
        <div className="order-5 col-span-2 min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <span className="whitespace-nowrap text-[11px] font-bold sm:text-sm">{bossLabel}</span>
            <span className="whitespace-nowrap text-[11px] tabular-nums text-[#8fa3c8] sm:text-xs">{hud.bossHp}/{stage.hp}</span>
          </div>
          <div className="mt-0.5 h-3 overflow-hidden rounded-full bg-[#232c55]" role="img" aria-label={`${bossLabel} ${hud.bossHp}`}>
            <div
              className="h-full rounded-full bg-[#ff4757] transition-[width] duration-200"
              style={{ width: `${(hud.bossHp / stage.hp) * 100}%` }}
            />
          </div>
          <div className="mt-0.5 hidden text-[11px] leading-none text-[#8fa3c8] sm:block">弱点を狙え！</div>
        </div>
        <button
          type="button"
          onClick={props.onToggleMute}
          aria-label={props.muted ? "音を出す" : "音を消す"}
          className="order-2 shrink-0 justify-self-end rounded-lg bg-[#1b2450] px-2.5 py-2 text-base"
        >
          {props.muted ? "🔇" : "🔊"}
        </button>
        <button
          type="button"
          onClick={togglePause}
          aria-label={hud.paused ? "再開" : "一時停止"}
          className="order-3 shrink-0 justify-self-end rounded-lg bg-[#1b2450] px-2.5 py-2 text-base"
        >
          {hud.paused ? "▶" : "⏸"}
        </button>
      </div>

      {/* play field */}
      <div
        ref={wrapRef}
        className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden"
        style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerLeave={endPointer}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvasRef} aria-label="バトル画面" className="block rounded-lg shadow-[0_0_40px_rgba(34,211,238,0.15)]" />
        <div className="pointer-events-none absolute left-1/2 top-2 hidden -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-xs text-[#dbe6ff] portrait:block">
          横画面がおすすめです
        </div>
        {hud.message && !hud.result && (
          <div className="pointer-events-none absolute left-1/2 top-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/65 px-4 py-1.5 text-sm font-bold text-[#ffe66d]">
            {hud.message}
          </div>
        )}

        {/* item button */}
        <button
          type="button"
          disabled={hud.itemUsed || !!hud.result}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); useItem(); }}
          aria-label={`アイテム ${itemName(item)} を使う`}
          className="absolute bottom-3 right-3 flex h-20 w-20 flex-col items-center justify-center rounded-full border-2 border-[#ffd32a] bg-[#3a2f05]/90 text-[#ffe66d] shadow-lg disabled:border-[#3a4166] disabled:bg-[#151c3a]/80 disabled:text-[#5b6a94]"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
          <span className="text-[10px] font-bold">アイテム</span>
          <span className="text-sm font-black leading-tight">{itemName(item)}</span>
          <span className="text-[10px]">{hud.itemUsed ? "使用済み" : "タップで使用"}</span>
        </button>

        {/* pause overlay */}
        {hud.paused && !hud.result && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60" onPointerDown={(e) => e.stopPropagation()}>
            <div className="w-64 rounded-2xl bg-[#151c3a] p-5 text-center shadow-xl">
              <div className="text-xl font-black">一時停止中</div>
              <div className="mt-4 flex flex-col gap-2">
                <button type="button" onClick={togglePause} className="rounded-xl bg-[#2ee66b] px-4 py-3 font-bold text-[#04240f]">再開する</button>
                <button type="button" onClick={props.onRetry} className="rounded-xl bg-[#232c55] px-4 py-3 font-bold">最初からやり直す</button>
                <button type="button" onClick={props.onExit} className="rounded-xl bg-[#232c55] px-4 py-3 font-bold">ステージ選択へ戻る</button>
              </div>
            </div>
          </div>
        )}

        {/* result overlay */}
        {hud.result && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/55" onPointerDown={(e) => e.stopPropagation()}>
            <div className="w-72 rounded-2xl bg-[#151c3a]/95 p-6 text-center shadow-xl">
              <div
                className="text-6xl font-black"
                style={{ color: hud.result === "win" ? "#2ee66b" : "#ff4757" }}
                role="status"
              >
                {hud.result === "win" ? "勝ち" : "負け"}
              </div>
              <p className="mt-2 text-sm text-[#8fa3c8]">
                {hud.result === "win"
                  ? stage.n === 5
                    ? "Dr.Hayakawaを倒した！完全制覇おめでとう！"
                    : `${stage.bossName}を倒した！次のステージが開放された。`
                  : "セバスチャンは倒れてしまった…"}
              </p>
              <div className="mt-5 flex flex-col gap-2">
                {hud.result === "win" && props.onNext && (
                  <button type="button" onClick={props.onNext} className="rounded-xl bg-[#2ee66b] px-4 py-3 font-bold text-[#04240f]">
                    次のステージへ
                  </button>
                )}
                <button type="button" onClick={props.onRetry} className="rounded-xl bg-[#232c55] px-4 py-3 font-bold">
                  もう一度挑戦
                </button>
                <button type="button" onClick={props.onExit} className="rounded-xl bg-[#232c55] px-4 py-3 font-bold">
                  ステージ選択へ戻る
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="px-3 pb-safe pt-1 text-center text-[11px] text-[#8fa3c8] sm:text-xs">
        スマホ: 指でなぞって移動（セバスチャンは指の少し上）・触れている間連射 ／ PC: マウス追従・クリック連射・スペースでアイテム
      </div>
    </div>
  );
}
