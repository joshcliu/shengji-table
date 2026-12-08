import { sideOf, type Game, type Occupant } from "../../../lib/game/engine.ts";
import type { Room } from "./room.ts";

export function roundArchive(
  room: Room,
  game: Game,
  status: "completed" | "reset",
) {
  return {
    format: "shengji-table-replay",
    version: 1,
    room: room.code,
    status,
    players: room.seats.map((p, seat) => ({
      seat,
      name: p?.name,
      kind: p?.kind,
      participant: p?.participant,
    })),
    game,
  };
}

type Archive = ReturnType<typeof roundArchive>;

export function hadHuman(archive: Archive) {
  return (
    archive.players.some((p) => p.kind === "human") ||
    archive.game.events.some(
      (e) =>
        e.lineup?.some((p) => p?.kind === "human") ||
        ["seat-change", "timeout", "disconnected", "reconnected"].includes(
          e.type,
        ) ||
        ["manual", "cover", "autoplay", "timeout"].includes(e.source ?? ""),
    )
  );
}

export async function participantId(roomCode: string, seatKey: string) {
  const bytes = new TextEncoder().encode(
    "shengji/research/1/" + roomCode + "/" + seatKey,
  );
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest.subarray(0, 12), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

const decisions = new Set(["bid", "pass", "bury", "play", "failed-throw"]);
export function humanRound(archive: Archive, id: string, endedAt: number) {
  if (!hadHuman(archive)) return null;
  const { game: g } = archive;
  let lineup: (Occupant | null)[] | undefined;
  const events = g.events.map((e) => {
    if (e.lineup) lineup = e.lineup;
    const occupant = e.seat === undefined ? null : lineup?.[e.seat];
    // Older archives lack per-move attribution. A human in the final lineup
    // could have joined late, timed out, or been using autoplay.
    return {
      type: e.type,
      at: e.at,
      seat: e.seat,
      cards: e.cards,
      ...(e.lineup ? { lineup: e.lineup } : {}),
      ...(e.release ? { release: e.release } : {}),
      ...(decisions.has(e.type)
        ? {
            source: e.source ?? "unknown",
            participant: occupant?.participant,
            policy: e.policy,
            hintConsulted: e.hintConsulted,
            dealt: e.dealt,
          }
        : {}),
    };
  });
  return {
    id,
    status: archive.status ?? "completed",
    endedAt,
    startedAt: g.events[0].at,
    rulesVersion: g.rulesVersion,
    matchStart: g.matchStart,
    round: g.round,
    startingDealer: g.startingDealer,
    dealer: g.dealer,
    ...(g.friends && { mode: "friends", friends: g.friends }),
    levelsAtStart: g.levels.map(
      (level, team) =>
        level - (g.result && g.result.winner === (g.friends ? sideOf(g, team) : team) ? g.result.advance : 0),
    ),
    levelsAtEnd: g.levels,
    finalSeats: archive.players.map((p) => ({
      seat: p.seat,
      kind: p.kind,
      participant: p.participant,
    })),
    initialHands: g.initialHands,
    originalBottom: g.originalKitty,
    buried: g.events.find((e) => e.type === "bury")?.cards ?? null,
    trump: g.trump,
    bid: g.bid,
    exposedBottom: g.exposedKitty,
    events,
    tricks: g.tricks,
    unfinishedTrick: g.trick,
    dealtAtEnd: g.deal?.dealt ?? null,
    phaseAtEnd: g.phase,
    points: g.points,
    result: g.result,
  };
}
