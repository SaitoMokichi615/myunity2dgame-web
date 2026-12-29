import { type ItemId, type StageDef, type ItemDef } from "./types";

// ステージと装備アイテムの定義データ。

export const STAGES: StageDef[] = [
  { n: 1, label: "BATTLE 1", title: "先鋒", bossName: "TOMOKI", hp: 50, color: "#ff4757", desc: "上下に揺れながら狙い撃ち。HP20未満で3段連射、HP10未満で5段連射になる。" },
  { n: 2, label: "BATTLE 2", title: "次鋒", bossName: "KUMA", hp: 50, color: "#e08a3c", desc: "3個の回転シールドが通常弾か追尾弾（紫のダイヤ）をランダムに撃ってくる。シールドは弾を弾く。" },
  { n: 3, label: "BATTLE 3", title: "中堅", bossName: "MATSUMOTO", hp: 50, color: "#a55eea", desc: "回転しながら画面の端から端まで縦横無尽に動き回り、移動中も撃ってくる。時々狙いを定めて突進（予兆あり）。HPが減ると移動も射撃も速くなる。" },
  { n: 4, label: "BATTLE 4", title: "参謀", bossName: "HONMA", hp: 50, color: "#22d3ee", desc: "上下左右にゆっくり往復しながら魔法陣から投擲弾を生成。魔法陣はセバスチャンのいる側に現れ、タマもそちらへ飛んでくる。タマは自機弾3発で破壊できる。時々チャージして太いレーザーも撃ってくる（赤い照準線が出たら線から逃げよう）。HPが減ると生成もレーザーも速くなる。" },
  { n: 5, label: "FINAL BATTLE", title: "最終戦", bossName: "Dr.Hayakawa", hp: 100, color: "#f4f6ff", desc: "装甲が閉まっている間に右・中央・左へランダムに移動し、顔が現れた時だけ弱点が通る。現れるたび散弾・高速追尾弾9発・大量の魔法陣のタマ（自機弾3発で破壊可）・三連レーザー（セバスチャンのいる向きへランダムな3方向。照準線の隙間へ逃げよう）からランダム攻撃。攻撃はセバスチャンのいる側へ出る。HP100。" },
];

export const ITEMS: ItemDef[] = [
  { id: "shiratama", name: "シラタマ", emoji: "🍡", desc: "ボム。画面内を跳ね回り、ボスに当たるたび継続ダメージ（8秒間）。自分にも命中するので注意。だんだん加速して最大2倍速になる。" },
  { id: "maeken", name: "マエケン", emoji: "🔯", desc: "魔法陣バリアを3.2秒間展開。敵弾を消し続け、ボスの攻撃を止める。" },
  { id: "orca", name: "オルカ", emoji: "🐋", desc: "シャチが追従して一緒に撃つ。射撃間隔が0.3秒→0.1秒に短縮（15秒間）。" },
  { id: "masuda", name: "マスダ", emoji: "👼", desc: "天使が回復エリアを展開。エリア内にいると少しずつ回復（8秒間）。" },
  { id: "iwami", name: "イワミ", emoji: "👊", desc: "10回パンチのラッシュで攻撃（1回2ダメージ）。ミルクティーに触れるとボスへ、触れないと…自分へ襲ってくる。" },
];

export function itemName(id: ItemId): string {
  return ITEMS.find((i) => i.id === id)?.name ?? id;
}
