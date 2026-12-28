// Progress persistence for the standalone browser edition.
//
// Stage unlocks, clears, the equipped support item, and sound settings are
// stored in localStorage, so the game runs from any static host (or a local
// file) with no server. The validation rules mirror the original save
// format: values are clamped/filtered on load so a hand-edited or corrupted
// entry can never break the game.

export type ItemId = "shiratama" | "maeken" | "orca" | "masuda" | "iwami";

export interface GameState {
  unlockedStage: number;
  clearedStages: number[];
  equippedItem: ItemId;
  muted: boolean;
  volume: number;
}

const STORAGE_KEY = "myunity2dgame-web-state-v1";

const ITEM_IDS: readonly ItemId[] = ["shiratama", "maeken", "orca", "masuda", "iwami"];

export const DEFAULT_STATE: GameState = {
  unlockedStage: 1,
  clearedStages: [],
  equippedItem: "shiratama",
  muted: false,
  volume: 0.7,
};

function sanitize(raw: unknown): GameState {
  if (typeof raw !== "object" || raw === null) return { ...DEFAULT_STATE };
  const r = raw as Record<string, unknown>;

  const unlockedStage =
    typeof r.unlockedStage === "number" && Number.isFinite(r.unlockedStage)
      ? Math.min(5, Math.max(1, Math.trunc(r.unlockedStage)))
      : DEFAULT_STATE.unlockedStage;

  const clearedStages = Array.isArray(r.clearedStages)
    ? Array.from(
        new Set(
          r.clearedStages.filter(
            (n): n is number =>
              typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 5,
          ),
        ),
      ).sort((a, b) => a - b)
    : [];

  const equippedItem = ITEM_IDS.includes(r.equippedItem as ItemId)
    ? (r.equippedItem as ItemId)
    : DEFAULT_STATE.equippedItem;

  const volume =
    typeof r.volume === "number" && Number.isFinite(r.volume)
      ? Math.min(1, Math.max(0, r.volume))
      : DEFAULT_STATE.volume;

  return {
    unlockedStage,
    clearedStages,
    equippedItem,
    muted: r.muted === true,
    volume,
  };
}

/** Load saved progress, or the defaults when nothing valid is stored. */
export function loadState(): GameState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    return sanitize(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_STATE };
  }
}

/**
 * Persist progress to localStorage.
 * Returns false when the browser refuses the write (private browsing,
 * storage quota, disabled storage); the caller keeps the in-memory state.
 */
export function persistState(state: GameState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/** Record clearing a stage (1-5) and unlock the next stage. */
export function applyClear(state: GameState, stage: number): GameState {
  const clearedStages = Array.from(new Set([...state.clearedStages, stage])).sort(
    (a, b) => a - b,
  );
  return {
    ...state,
    clearedStages,
    unlockedStage: Math.min(5, Math.max(state.unlockedStage, stage + 1)),
  };
}

/** Update the equipped support item and/or sound settings. */
export function applySettings(
  state: GameState,
  patch: { equippedItem?: ItemId; muted?: boolean; volume?: number },
): GameState {
  return {
    ...state,
    equippedItem: patch.equippedItem ?? state.equippedItem,
    muted: patch.muted ?? state.muted,
    volume:
      patch.volume === undefined
        ? state.volume
        : Math.min(1, Math.max(0, patch.volume)),
  };
}
