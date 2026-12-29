import { ITEMS, itemName } from "../game/data";
import type { ItemId } from "../game/types";

// アイテム選択画面（装備を選択してください）。
export function ItemSelect(props: {
  equippedItem: ItemId;
  onEquip: (item: ItemId) => void;
  onBack: () => void;
}) {
  const { equippedItem, onEquip, onBack } = props;
  return (
    <>
    <p className="mt-5 text-base font-bold">装備を選択してください。</p>
    <p className="mt-1 text-sm text-[#8fa3c8]">支援アイテムは1つだけ装備でき、バトル中に1回だけ使えます。</p>
    <div className="mt-4 space-y-3 pb-4" role="radiogroup" aria-label="支援アイテム">
      {ITEMS.map((item) => {
        const selected = equippedItem === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onEquip(item.id)}
            className={`flex w-full items-center gap-4 rounded-2xl p-4 text-left shadow-sm transition ${
              selected ? "bg-[#3a2f05] outline outline-2 outline-[#ffd32a]" : "bg-[#151c3a] hover:bg-[#1b2450]"
            }`}
          >
            <span className="text-4xl" aria-hidden="true">{item.emoji}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-black">
                {item.name}
                {selected && <span className="ml-2 rounded-full bg-[#ffd32a] px-2 py-0.5 align-middle text-[11px] font-bold text-[#3a2f05]">装備中</span>}
              </span>
              <span className="mt-0.5 block text-sm text-[#aebadd]">{item.desc}</span>
            </span>
          </button>
        );
      })}
    </div>
    <button
      type="button"
      onClick={onBack}
      className="mb-8 w-full rounded-xl bg-[#2ee66b] px-4 py-3.5 font-bold text-[#04240f]"
    >
      {itemName(equippedItem)}を装備してステージ選択へ戻る
    </button>
    </>
  );
}
