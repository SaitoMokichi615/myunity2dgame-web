import { say as sayFn, burst as burstFn, spawnEBullet as spawnEBulletFn, spawnHoming as spawnHomingFn } from "../game/actions";
import { type Engine } from "../game/types";

// ボス更新関数に渡す文脈。状態はEngine、副作用は関数で受け取る。

export interface BossCtx {
  g: Engine;
  dt: number;
  enraged: boolean;
  canFire: boolean;
  aimed: (speed: number, spread?: number, count?: number) => void;
  say: typeof sayFn;
  burst: typeof burstFn;
  spawnEBullet: typeof spawnEBulletFn;
  spawnHoming: typeof spawnHomingFn;
  damagePlayer: (g: Engine) => void;
}
