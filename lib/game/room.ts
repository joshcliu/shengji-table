import {
  applyAction,
  advanceDeal,
  bidOptions,
  botAction,
  newGame,
  shuffledDeck,
  sorted,
  turnDeadline,
  turnLimit,
  type Game,
  type GameAction,
} from "./engine.ts";
export type Seat = {
  name: string;
  kind: "human" | "heuristic" | "random";
  key: string | null;
  botCover?: boolean;
  ready?: boolean;
};
export type Room = {
  code: string;
  hostKey: string;
  seats: (Seat | null)[];
  game: Game | null;
  previous: Game | null;
  createdAt: number;
  seatSwaps?: SeatSwap[];
};
type SeatSwap = {
  id: string;
  fromKey: string;
  toKey: string;
  fromSeat: number;
  toSeat: number;
};
export type RoomAction = {
  type: string;
  name?: string;
  seat?: number;
  style?: string;
  cards?: number[];
  requestId?: string;
  ready?: boolean;
};
export const DISCONNECT_AFTER_MS = 15_000;
export type Presence = Record<string, number>;
export function isDisconnected(
  player: Seat | null,
  presence: Presence,
  now: number,
) {
  return (
    !!player &&
    player.kind === "human" &&
    !!player.key &&
    presence[player.key] !== undefined &&
    now - presence[player.key] >= DISCONNECT_AFTER_MS
  );
}
function botControlled(player: Seat | null, presence: Presence, now: number) {
  return (
    !!player &&
    (player.kind !== "human" || isDisconnected(player, presence, now))
  );
}
function presenceChanged(room: Room, presence: Presence, now: number) {
  return room.seats.some(
    (player) =>
      player?.kind === "human" &&
      !!player.botCover !== isDisconnected(player, presence, now),
  );
}
function syncPresence(room: Room, presence: Presence, now: number) {
  room.seats.forEach((player, seat) => {
    if (player?.kind !== "human") return;
    const disconnected = isDisconnected(player, presence, now);
    if (!!player.botCover === disconnected) return;
    player.botCover = disconnected;
    if (room.game && room.game.phase !== "complete") {
      room.game.events.push({
        type: disconnected ? "disconnected" : "reconnected",
        seat,
        at: now,
        detail: disconnected
          ? `${player.name} disconnected; a bot is covering their reserved seat.`
          : `${player.name} reconnected and resumed their seat.`,
      });
      if (
        !disconnected &&
        room.game.turn === seat &&
        turnDeadline(room.game) !== null
      )
        room.game.turnExpiresAt = now + turnLimit(room.game);
    }
  });
}
export const SHARED_TABLE_CODE = "SHARED88";
export function defaultBot(seat: number, style = "heuristic"): Seat {
  return {
    name: ["Cedar", "Pine", "Bamboo", "Lotus"][seat],
    kind: style === "random" ? "random" : "heuristic",
    key: null,
  };
}
/** Also fills vacant seats in tables saved before bots became the default. */
export function fillBotSeats(room: Room) {
  room.seats = room.seats.map((player, seat) => player ?? defaultBot(seat));
  return room;
}
export function createSharedTable(): Room {
  return {
    code: SHARED_TABLE_CODE,
    hostKey: "",
    seats: [0, 1, 2, 3].map((seat) => defaultBot(seat)),
    game: null,
    previous: null,
    createdAt: Date.now(),
  };
}
export function cleanName(name: unknown) {
  if (typeof name !== "string" || !name.trim())
    throw new Error("Enter your name.");
  return name.trim().slice(0, 24);
}
export function seatFor(room: Room, key: string) {
  return room.seats.findIndex((s) => s?.key === key && key.length > 0);
}
function validSeatSwaps(room: Room) {
  if (room.game) return [];
  return (room.seatSwaps ?? []).filter(
    (swap) =>
      swap.fromKey !== swap.toKey &&
      room.seats[swap.fromSeat]?.kind === "human" &&
      room.seats[swap.toSeat]?.kind === "human" &&
      room.seats[swap.fromSeat]?.key === swap.fromKey &&
      room.seats[swap.toSeat]?.key === swap.toKey,
  );
}
function clearSeatSwaps(room: Room, keys?: string[]) {
  if (!room.seatSwaps) return;
  room.seatSwaps = keys
    ? validSeatSwaps(room).filter(
        (swap) => !keys.includes(swap.fromKey) && !keys.includes(swap.toKey),
      )
    : [];
}
function clearReadiness(room: Room) {
  for (const player of room.seats)
    if (player?.kind === "human") player.ready = false;
}
function playerReady(player: Seat | null, presence: Presence, now: number) {
  return (
    !!player &&
    (player.kind !== "human" ||
      (player.ready === true && !isDisconnected(player, presence, now)))
  );
}
function requiresReady(room: Room) {
  return (
    !room.game ||
    (room.game.phase === "complete" && room.game.result?.matchWinner !== null)
  );
}
export function createRoom(code: string, name: string, key: string): Room {
  return {
    code,
    hostKey: key,
    seats: [
      { name: cleanName(name), kind: "human", key },
      ...[1, 2, 3].map((seat) => defaultBot(seat)),
    ],
    game: null,
    previous: null,
    createdAt: Date.now(),
  };
}
export function updateRoom(
  room: Room,
  key: string,
  action: RoomAction,
  now = Date.now(),
  presence: Presence = {},
) {
  const seat = seatFor(room, key),
    host = key === room.hostKey;
  if (action.type === "join") {
    if (seat >= 0) return;
    const available = room.seats.flatMap((s, i) =>
      s?.kind !== "human" ? [i] : [],
    );
    if (!available.length)
      throw new Error("All four seats are taken by players.");
    const at =
      action.seat ?? available[Math.floor(Math.random() * available.length)];
    if (
      !Number.isInteger(at) ||
      at < 0 ||
      at > 3 ||
      room.seats[at]?.kind === "human"
    )
      throw new Error("That seat is unavailable.");
    const previous = room.seats[at];
    room.seats[at] = { name: cleanName(action.name), kind: "human", key };
    clearReadiness(room);
    // A human taking over the active bot receives the full time allowance for the current phase.
    if (room.game?.turn === at && turnDeadline(room.game) !== null)
      room.game.turnExpiresAt = now + turnLimit(room.game);
    if (room.game && room.game.phase !== "complete")
      room.game.events.push({
        type: "seat-change",
        seat: at,
        at: now,
        detail: `${room.seats[at]!.name} joined, replacing ${previous?.name ?? "an empty seat"}.`,
      });
    if (!room.hostKey) room.hostKey = key;
    return;
  }
  if (seat < 0) throw new Error("Join this table before playing.");
  if (action.type === "ready") {
    if (!requiresReady(room))
      throw new Error("Ready up before a new game starts.");
    if (typeof action.ready !== "boolean")
      throw new Error("Choose ready or not ready.");
    room.seats[seat]!.ready = action.ready;
    return;
  }
  if (action.type === "switch-seat") {
    if (room.game)
      throw new Error("End the current game before switching seats.");
    const target = action.seat;
    if (
      typeof target !== "number" ||
      !Number.isInteger(target) ||
      target < 0 ||
      target > 3 ||
      target === seat
    )
      throw new Error("Choose another seat at the table.");
    const other = room.seats[target];
    if (other?.kind === "human" && other.key) {
      const swaps = validSeatSwaps(room);
      if (
        swaps.some((swap) =>
          [swap.fromKey, swap.toKey].some((k) => k === key || k === other.key),
        )
      )
        throw new Error(
          "Resolve the pending seat swap before requesting another.",
        );
      room.seatSwaps = [
        ...swaps,
        {
          id: crypto.randomUUID(),
          fromKey: key,
          toKey: other.key,
          fromSeat: seat,
          toSeat: target,
        },
      ];
      return;
    }
    clearSeatSwaps(room, [key]);
    clearReadiness(room);
    // Move identities together, so both people keep their connection and leadership.
    [room.seats[seat], room.seats[target]] = [
      room.seats[target] ?? defaultBot(target),
      room.seats[seat],
    ];
    return;
  }
  if (
    ["accept-seat-swap", "decline-seat-swap", "cancel-seat-swap"].includes(
      action.type,
    )
  ) {
    const swap = validSeatSwaps(room).find((s) => s.id === action.requestId);
    if (!swap) throw new Error("That seat swap is no longer available.");
    const allowedKey =
      action.type === "cancel-seat-swap" ? swap.fromKey : swap.toKey;
    if (key !== allowedKey)
      throw new Error(
        "Only the invited player can accept or decline; only the requester can cancel.",
      );
    clearSeatSwaps(room, [swap.fromKey, swap.toKey]);
    if (action.type === "accept-seat-swap") {
      clearReadiness(room);
      [room.seats[swap.fromSeat], room.seats[swap.toSeat]] = [
        room.seats[swap.toSeat],
        room.seats[swap.fromSeat],
      ];
    }
    return;
  }
  syncPresence(room, presence, now);
  if (action.type === "transfer-leader") {
    if (!host) throw new Error("Only the room leader can pass leadership.");
    const target = action.seat;
    if (
      typeof target !== "number" ||
      !Number.isInteger(target) ||
      target < 0 ||
      target > 3 ||
      target === seat
    )
      throw new Error("Choose another seated player.");
    const player = room.seats[target];
    if (player?.kind !== "human" || !player.key)
      throw new Error("Leadership can only be passed to another human player.");
    room.hostKey = player.key;
    return;
  }
  if (action.type === "bot" || action.type === "remove") {
    if (!host) throw new Error("Only the room leader can change seats.");
    if (room.game && room.game.phase !== "complete")
      throw new Error("Finish this round before changing seats.");
    const at = action.seat;
    if (typeof at !== "number" || !Number.isInteger(at) || at < 0 || at > 3)
      throw new Error("Invalid seat.");
    if (room.seats[at!]?.kind === "human")
      throw new Error("A human is already in that seat.");
    room.seats[at] = defaultBot(
      at,
      action.type === "remove" ? "heuristic" : action.style,
    );
    return;
  }
  if (action.type === "leave") {
    clearSeatSwaps(room, [key]);
    clearReadiness(room);
    const name = room.seats[seat]!.name;
    room.seats[seat] = defaultBot(seat);
    if (room.game && room.game.phase !== "complete")
      room.game.events.push({
        type: "seat-change",
        seat,
        at: now,
        detail: `${name} left; ${room.seats[seat]!.name} took over as a bot.`,
      });
    if (host) {
      const next = room.seats.find((s) => s?.kind === "human");
      room.hostKey = next?.key || "";
    }
    return;
  }
  if (action.type === "reset" || action.type === "restart") {
    if (action.type === "restart" && !room.game)
      throw new Error("The room leader must start a game first.");
    clearSeatSwaps(room);
    if (room.game?.phase === "complete") room.previous = room.game;
    room.seats = room.seats.map((player, index) =>
      player?.key !== key && isDisconnected(player, presence, now)
        ? defaultBot(index)
        : player,
    );
    // The reset requester is connected; hand them leadership if its holder was cleared.
    if (seatFor(room, room.hostKey) < 0) room.hostKey = key;
    fillBotSeats(room);
    clearReadiness(room);
    // A restart also returns to the lobby: it must not bypass ready-up or leader-only start.
    room.game = null;
    return;
  }
  if (action.type === "start") {
    if (!host) throw new Error("Only the room leader can start the game.");
    if (room.game && room.game.phase !== "complete")
      throw new Error("A round is already in progress.");
    if (room.seats.some((s) => !s))
      throw new Error("Fill every seat with a player or bot.");
    if (
      requiresReady(room) &&
      !room.seats.every((s) => playerReady(s, presence, now))
    )
      throw new Error(
        "Every player must be ready and connected before the leader can start.",
      );
    clearSeatSwaps(room);
    clearReadiness(room);
    const prior = room.game;
    if (prior) room.previous = prior;
    room.game =
      prior && prior.result && prior.result.matchWinner === null
        ? newGame(
            shuffledDeck(),
            prior.result.nextDealer,
            prior.levels,
            prior.round + 1,
            now,
          )
        : newGame(shuffledDeck(), 0, [2, 2], 1, now);
    return;
  }
  const game = room.game;
  if (!game) {
    if (action.type === "tick") return;
    throw new Error("The room leader has not started the game yet.");
  }
  if (action.type === "tick") {
    if (game.phase === "dealing" || game.phase === "calling") {
      advanceDeal(game, now);
      if (
        (game.phase === "dealing" || game.phase === "calling") &&
        now >= game.deal!.botCheckAt
      ) {
        game.deal!.botCheckAt = now + 1000;
        for (let offset = 0; offset < 4; offset++) {
          const caller = (game.dealer + offset) % 4;
          const player = room.seats[caller];
          if (!player || !botControlled(player, presence, now)) continue;
          const move = botAction(
            game,
            game.hands[caller],
            caller,
            player.kind === "human" ? "heuristic" : player.kind,
          );
          if (move.type === "bid") {
            applyAction(game, caller, move, now);
            break;
          }
        }
      }
      return;
    }
    if (game.phase === "complete" || now < game.nextAt) return;
    const actor = room.seats[game.turn];
    if (!actor) return;
    if (actor.kind === "human" && !isDisconnected(actor, presence, now)) {
      const deadline = turnDeadline(game);
      if (deadline === null || now < deadline) return;
      game.events.push({
        type: "timeout",
        seat: game.turn,
        at: now,
        detail: `${actor.name} used ${turnLimit(game) / 1000} seconds; a legal move was played automatically.`,
      });
    }
    applyAction(
      game,
      game.turn,
      botAction(
        game,
        game.hands[game.turn],
        game.turn,
        actor.kind === "human" ? "heuristic" : actor.kind,
      ),
      now,
    );
    return;
  }
  const deadline = turnDeadline(game);
  if (game.turn === seat && deadline !== null && now >= deadline)
    throw new Error("Your time is up. Autoplay is taking this turn.");
  if (action.type === "auto") {
    if (game.phase === "dealing" || game.phase === "calling") {
      const move = botAction(game, game.hands[seat], seat);
      if (move.type === "bid") applyAction(game, seat, move, now);
      return;
    }
    if (game.turn !== seat) throw new Error("Wait for your turn.");
    applyAction(game, seat, botAction(game, game.hands[seat], seat), now);
    return;
  }
  if (!["bid", "pass", "bury", "play"].includes(action.type))
    throw new Error("Unknown action.");
  applyAction(game, seat, action as GameAction, now);
}
export function viewRoom(
  room: Room,
  key: string,
  version: number,
  now = Date.now(),
  presence: Presence = {},
) {
  const seat = seatFor(room, key),
    g = room.game,
    swaps = validSeatSwaps(room),
    needsReady = requiresReady(room),
    allReady = room.seats.every((s) => playerReady(s, presence, now)),
    deadline =
      g &&
      room.seats[g.turn]?.kind === "human" &&
      !botControlled(room.seats[g.turn], presence, now)
        ? turnDeadline(g)
        : null;
  return {
    code: room.code,
    version,
    needsPresenceSync: presenceChanged(room, presence, now),
    you: seat,
    host: seat >= 0 && room.hostKey === key,
    leaderSeat: seatFor(room, room.hostKey),
    requiresReady: needsReady,
    allReady: needsReady && allReady,
    canStart:
      (!g || g.phase === "complete") &&
      room.seats.every(Boolean) &&
      (!needsReady || allReady),
    swapRequests: swaps
      .filter((swap) => swap.fromKey === key || swap.toKey === key)
      .map((swap) => ({
        id: swap.id,
        fromSeat: swap.fromSeat,
        toSeat: swap.toSeat,
        incoming: swap.toKey === key,
      })),
    seats: room.seats.map((s, i) =>
      s
        ? {
            name: s.name,
            kind: s.kind,
            ready: playerReady(s, presence, now),
            swapPending: swaps.some(
              (swap) => swap.fromSeat === i || swap.toSeat === i,
            ),
            disconnected: isDisconnected(s, presence, now),
            botControlled: botControlled(s, presence, now),
            level: Math.min(g?.levels[i % 2] ?? 2, 14),
          }
        : null,
    ),
    canExport: seat >= 0 && (g?.phase === "complete" || !!room.previous),
    game: g
      ? {
          id: g.events[0].at,
          rulesVersion: g.rulesVersion,
          phase: g.phase,
          dealt: g.deal?.dealt ?? 25,
          callRemaining:
            g.deal && g.phase === "calling"
              ? Math.max(0, Math.ceil((g.deal.closesAt - now) / 1000))
              : null,
          round: g.round,
          dealer: g.dealer,
          turn: g.turn,
          turnRemaining:
            deadline === null
              ? null
              : Math.max(0, Math.ceil((deadline - now) / 1000)),
          levels: g.levels,
          trump: g.trump,
          bid: g.bid,
          passes: g.passes,
          hand: seat >= 0 ? sorted(g.hands[seat], g.trump) : [],
          handCounts: g.hands.map((h) => h.length),
          trick: g.trick,
          tricks: g.tricks,
          points: g.points,
          result: g.result,
          kitty:
            g.phase === "complete" || (g.phase === "play" && seat === g.dealer)
              ? g.kitty
              : [],
          exposedKitty: g.exposedKitty,
          events: g.events
            .filter((e) => !["deal", "bury"].includes(e.type))
            .slice(-100),
          bidOptions:
            seat >= 0 &&
            (g.phase === "dealing" ||
              g.phase === "calling" ||
              (g.phase === "bidding" && g.turn === seat))
              ? bidOptions(g.hands[seat], g.trump, g.bid, seat)
              : [],
          suggested:
            seat >= 0 && g.phase === "play" && g.turn === seat
              ? botAction(g, g.hands[seat], seat).cards || []
              : [],
          botTurn:
            g.phase !== "complete" &&
            botControlled(room.seats[g.turn], presence, now),
          needsTick:
            g.phase === "dealing" ||
            g.phase === "calling" ||
            (deadline !== null && now >= deadline) ||
            presenceChanged(room, presence, now) ||
            (g.phase !== "complete" &&
              botControlled(room.seats[g.turn], presence, now)),
        }
      : null,
  };
}
export type RoomView = ReturnType<typeof viewRoom>;
export function exportRound(room: Room, key: string) {
  if (seatFor(room, key) < 0)
    throw new Error("Only seated players can export a completed round.");
  const game = room.game?.phase === "complete" ? room.game : room.previous;
  if (!game)
    throw new Error("Finish a round before exporting its hidden cards.");
  return {
    format: "shengji-table-replay",
    version: 1,
    room: room.code,
    players: room.seats.map((s, i) => ({
      seat: i,
      name: s?.name,
      kind: s?.kind,
    })),
    game,
  };
}
