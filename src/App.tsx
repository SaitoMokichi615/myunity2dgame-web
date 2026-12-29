import { useEffect, useState } from "react";
import { sound } from "./audio";
import {
  applyClear,
  applySettings,
  loadState,
  persistState,
  type GameState,
} from "./storage";
import { type ItemId, type Screen } from "./game/types";
import { STAGES } from "./game/data";
import { HelpOverlay } from "./components/HelpOverlay";
import { Battle } from "./components/Battle";
import { StageSelect } from "./components/StageSelect";
import { ItemSelect } from "./components/ItemSelect";

// MyUnity2DGame — web recreation of the Unity 2019 boss-battle shooter.
// Standalone browser edition: progress is saved in localStorage (see
// storage.ts); no server is required. This file only manages screens and
// saved state; the game itself lives in components/ (screens), game/
// (constants, types, data, state creation, shared helpers), engine/step.ts
// (fixed-step simulation), bosses/ (per-boss attacks), and render/
// (Canvas drawing).
// Logical play field is 960x600 (the original's assumed resolution).
// Original image/audio assets are not embedded; sprites are drawn on Canvas
// and sounds are synthesized with Web Audio.
// ---------------------------------------------------------------------------

export function App() {
  const [state, setState] = useState<GameState>(() => loadState());
  const [screen, setScreen] = useState<Screen>("stages");
  const [stageN, setStageN] = useState(1);
  const [battleKey, setBattleKey] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    sound.setMuted(state.muted);
    sound.setVolume(state.volume);
  }, [state.muted, state.volume]);

  // Apply a new state locally, then persist it to localStorage. If the
  // browser refuses the write (private mode, quota), the game keeps
  // running with the in-memory state and a warning is shown.
  const commitState = (next: GameState, errorMessage: string) => {
    setState(next);
    setSaveError(persistState(next) ? "" : errorMessage);
  };

  const updateSettings = (args: { equippedItem?: ItemId; muted?: boolean; volume?: number }) =>
    commitState(applySettings(state, args), "設定の保存に失敗しました。");

  const recordClear = (stage: number) =>
    commitState(applyClear(state, stage), "クリア状況の保存に失敗しました。");

  const startBattle = (n: number) => {
    sound.unlock();
    setStageN(n);
    setBattleKey((k) => k + 1);
    setScreen("battle");
  };

  const toggleMute = () => {
    sound.unlock();
    updateSettings({ muted: !state.muted });
  };

  if (screen === "battle") {
    const stage = STAGES.find((s) => s.n === stageN) ?? STAGES[0];
    if (!stage) return null;
    return (
      <div className="h-dvh">
        <Battle
          key={battleKey}
          stage={stage}
          item={state.equippedItem}
          muted={state.muted}
          onToggleMute={toggleMute}
          onClear={recordClear}
          onRetry={() => startBattle(stage.n)}
          onNext={stage.n < 5 ? () => startBattle(stage.n + 1) : null}
          onExit={() => setScreen("stages")}
        />
        {showHelp && <HelpOverlay onClose={() => setShowHelp(false)} />}
      </div>
    );
  }

  return (
    <div className="h-dvh overflow-y-auto bg-[#0b1026] text-[#f4f6ff]">
      <main className="mx-auto w-full max-w-3xl px-4 pb-safe">
        <header className="flex items-start justify-between gap-3 pt-5">
          <div>
            <h1 className="text-2xl font-black leading-tight sm:text-3xl">
              {screen === "stages" ? "ステージ選択" : "アイテム選択"}
            </h1>
            <p className="mt-1 text-sm text-[#8fa3c8]">
              セバスチャン vs エビデンス軍団。弱点を狙って全5戦を勝ち抜こう。
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={state.muted ? "音を出す" : "音を消す"}
              className="rounded-xl bg-[#1b2450] px-3 py-2.5 text-lg"
            >
              {state.muted ? "🔇" : "🔊"}
            </button>
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              className="rounded-xl bg-[#1b2450] px-3 py-2.5 text-sm font-bold"
            >
              操作説明
            </button>
          </div>
        </header>

        {saveError && <p role="alert" className="mt-4 text-center text-sm text-[#ffb3c1]">{saveError}</p>}

        {screen === "stages" && (
          <StageSelect
            equippedItem={state.equippedItem}
            unlockedStage={state.unlockedStage}
            clearedStages={state.clearedStages}
            volume={state.volume}
            onOpenItems={() => setScreen("items")}
            onStartBattle={startBattle}
            onVolumeInput={(v) => {
              sound.unlock();
              sound.setVolume(v);
              setState((prev) => ({ ...prev, volume: v }));
            }}
            onVolumeCommit={(v) => updateSettings({ volume: v })}
          />
        )}

        {screen === "items" && (
          <ItemSelect
            equippedItem={state.equippedItem}
            onEquip={(id) => { sound.unlock(); updateSettings({ equippedItem: id }); }}
            onBack={() => setScreen("stages")}
          />
        )}
      </main>
      {showHelp && <HelpOverlay onClose={() => setShowHelp(false)} />}
    </div>
  );
}
