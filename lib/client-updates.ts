export const RESUME_KEY = "shengji-update-resume";
export const UPDATE_ATTEMPT_KEY = "shengji-update-attempt";
export const UPDATE_COOLDOWN_MS = 30_000;
const RESUME_MAX_AGE_MS = 10 * 60_000;

export type UpdateResume = {
  savedAt: number;
  code: string;
  seat: number;
  gameId: number | null;
  phase: string | null;
  trickNumber?: number;
  trickSize?: number;
  selected: number[];
  autoplay: boolean;
  name: string;
  showHistory: boolean;
};

export function parseResume(
  raw: string | null,
  now = Date.now(),
): UpdateResume | null {
  try {
    const value = JSON.parse(raw || "null");
    if (
      !value ||
      !Number.isFinite(value.savedAt) ||
      value.savedAt > now ||
      now - value.savedAt > RESUME_MAX_AGE_MS ||
      typeof value.code !== "string" ||
      !Number.isInteger(value.seat) ||
      value.seat < -1 ||
      value.seat > 3 ||
      !(value.gameId === null || Number.isFinite(value.gameId)) ||
      !(value.phase === null || typeof value.phase === "string") ||
      ((value.trickNumber !== undefined || value.trickSize !== undefined) &&
        (!Number.isInteger(value.trickNumber) || value.trickNumber < 0 ||
         !Number.isInteger(value.trickSize) || value.trickSize < 0 || value.trickSize > 3)) ||
      !Array.isArray(value.selected) ||
      value.selected.length > 33 ||
      !value.selected.every(
        (card: unknown) =>
          Number.isInteger(card) && Number(card) >= 0 && Number(card) < 108,
      ) ||
      typeof value.autoplay !== "boolean" ||
      typeof value.name !== "string" ||
      typeof value.showHistory !== "boolean"
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

export function resumeForView(
  resume: UpdateResume,
  view: {
    code: string;
    you: number;
    game: { id: number; phase: string; hand: number[]; tricks?: unknown[]; trick?: unknown[] } | null;
  },
) {
  const sameGame =
    resume.code === view.code &&
    resume.seat === view.you &&
    view.you >= 0 &&
    !!view.game &&
    resume.gameId === view.game.id;
  const sameTurn = resume.trickNumber === undefined ||
    (resume.trickNumber === view.game?.tricks?.length &&
     resume.trickSize === view.game?.trick?.length);
  return {
    selected:
      sameGame && sameTurn && resume.phase === view.game!.phase
        ? [...new Set(resume.selected)].filter((card) =>
            view.game!.hand.includes(card),
          )
        : [],
    autoplay: sameGame && view.game!.phase !== "complete" && resume.autoplay,
  };
}

export function canAutoUpdate(
  serverRelease: string,
  clientRelease: string,
  pending: boolean,
  lastAttemptAt: number,
  now = Date.now(),
) {
  return (
    /^[a-zA-Z0-9._-]{1,100}$/.test(serverRelease) &&
    serverRelease !== clientRelease &&
    !pending &&
    now - lastAttemptAt >= UPDATE_COOLDOWN_MS
  );
}
