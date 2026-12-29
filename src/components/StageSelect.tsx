import { STAGES, ITEMS, itemName } from "../game/data";
import type { ItemId } from "../game/types";

// ステージ選択画面（装備表示・ステージ一覧・音量）。
export function StageSelect(props: {
  equippedItem: ItemId;
  unlockedStage: number;
  clearedStages: number[];
  volume: number;
  onOpenItems: () => void;
  onStartBattle: (stageN: number) => void;
  onVolumeInput: (volume: number) => void;
  onVolumeCommit: (volume: number) => void;
}) {
  const { equippedItem, unlockedStage, clearedStages, volume, onOpenItems, onStartBattle, onVolumeInput, onVolumeCommit } = props;
  return (
    <>
    <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl bg-[#151c3a] p-4">
      <div className="min-w-0 flex-1">
        <div className="text-xs font-bold tracking-widest text-[#8fa3c8]">装備中の支援アイテム</div>
        <div className="mt-0.5 text-lg font-black">
          {ITEMS.find((i) => i.id === equippedItem)?.emoji} {itemName(equippedItem)}
          <span className="ml-2 text-xs font-normal text-[#8fa3c8]">バトル中に1回だけ使用可能</span>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpenItems}
        className="rounded-xl bg-[#ffd32a] px-4 py-3 font-bold text-[#3a2f05]"
      >
        アイテムを選択
      </button>
    </div>

    <ol className="mt-4 space-y-3 pb-8">
      {STAGES.map((stage) => {
        const locked = stage.n > unlockedStage;
        const cleared = clearedStages.includes(stage.n);
        return (
          <li key={stage.n}>
            <button
              type="button"
              disabled={locked}
              onClick={() => onStartBattle(stage.n)}
              aria-label={locked ? `${stage.label} 未開放` : `${stage.label} ${stage.title} ${stage.bossName} と戦う`}
              className="flex w-full items-center gap-4 rounded-2xl bg-[#151c3a] p-4 text-left shadow-sm transition hover:bg-[#1b2450] disabled:opacity-55"
            >
              <span
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl font-black"
                style={{ backgroundColor: locked ? "#232c55" : stage.color, color: stage.n === 5 && !locked ? "#151c3a" : "#fff" }}
                aria-hidden="true"
              >
                {locked ? "?" : stage.n}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-bold tracking-widest text-[#8fa3c8]">{stage.label}</span>
                <span className="block text-lg font-black">
                  {locked ? "????" : `vs ${stage.title} ${stage.bossName}`}
                  {cleared && <span className="ml-2 whitespace-nowrap rounded-full bg-[#2ee66b] px-2 py-0.5 align-middle text-[11px] font-bold text-[#04240f]">クリア済み</span>}
                </span>
                <span className="mt-0.5 block text-sm text-[#8fa3c8]">
                  {locked ? "前のステージをクリアすると開放されます。" : stage.desc}
                </span>
              </span>
              <span className="shrink-0 text-xl" aria-hidden="true">{locked ? "🔒" : "▶"}</span>
            </button>
          </li>
        );
      })}
    </ol>

    <div className="mb-8 flex flex-wrap items-center gap-3 rounded-2xl bg-[#151c3a] p-4">
      <label htmlFor="volume" className="text-sm font-bold">音量</label>
      <input
        id="volume"
        type="range"
        min={0}
        max={100}
        value={Math.round(volume * 100)}
        aria-label="音量"
        onChange={(e) => onVolumeInput(Number(e.target.value) / 100)}
        onPointerUp={(e) => onVolumeCommit(Number((e.target as HTMLInputElement).value) / 100)}
        onKeyUp={(e) => onVolumeCommit(Number((e.target as HTMLInputElement).value) / 100)}
        className="min-w-36 flex-1 accent-[#ffd32a]"
      />
      <span className="text-sm tabular-nums text-[#8fa3c8]">{Math.round(volume * 100)}%</span>
      <span className="w-full text-xs text-[#8fa3c8]">効果音・BGMが流れます。音量に注意してください。</span>
    </div>
    </>
  );
}
