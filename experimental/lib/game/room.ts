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
  type DecisionSource,
  type BotStyle,
} from "../../../lib/game/engine.ts";
import { tableSize, type FriendChoice } from "../../../lib/game/friends.ts";
import { observeCardPlay } from "../../../lib/inference/card-belief.ts";
import {
  cardPlayCandidates,
  searchCardPlay,
} from "../../../lib/inference/card-search.ts";

import { partnershipBury } from "../inference/partnership-bury.ts";
import {
  preparePartnershipPolicy,
  publicCounts,
} from "../../../lib/inference/partnership-play.ts";

export type TableBot = "v1" | "v2" | "heuristic";
const DEFAULT_BOT: TableBot = "v2";
const TRICK_DISPLAY_MS = 2_000;
export type Seat = {
  name: string;
  kind: "human" | TableBot | "random";
  key: string | null;
  botCover?: boolean;
  ready?: boolean;
  participant?: string;
};
export type Room = {
  code: string;
  solo?: boolean;
  mode?: "classic" | "friends";
  hostKey: string;
  seats: (Seat | null)[];
  game: Game | null;
  previous: Game | null;
  createdAt: number;
  seatSwaps?: SeatSwap[];
  botStyle?: TableBot;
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
  addSeatIfFull?: boolean;
  name?: string;
  seat?: number;
  style?: string;
  cards?: number[];
  mode?: string;
  players?: number;
  calls?: FriendChoice[];
  requestId?: string;
  hintConsulted?: boolean;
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
function connectedHumanKeys(room: Room, presence: Presence, now: number) {
  return room.seats.flatMap((player) =>
    player?.kind === "human" &&
    player.key &&
    !isDisconnected(player, presence, now)
      ? [player.key]
      : [],
  );
}
function needsLeaderChange(room: Room, connected: string[]) {
  return room.hostKey
    ? !connected.includes(room.hostKey)
    : connected.length > 0;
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
export const FRIENDS_TABLE_CODE = "FRIEND88";
export const CLASSIC_TABLE_CODE = "CLASSIC8";
export function defaultBot(
  seat: number,
  style: TableBot | "random" = DEFAULT_BOT,
): Seat {
  return {
    name: ["Cedar", "Pine", "Bamboo", "Lotus", "Willow", "Maple"][seat],
    kind: style,
    key: null,
  };
}
function tableStyle(room: Room) {
  return room.mode === "friends" ? "heuristic" : room.botStyle ?? DEFAULT_BOT;
}
/** Also fills vacant seats in tables saved before bots became the default. */
export function fillBotSeats(room: Room) {
  if (!room.botStyle) {
    room.botStyle = DEFAULT_BOT;
    for (const player of room.seats)
      if (player?.kind === "heuristic") player.kind = DEFAULT_BOT;
  }
  room.seats = room.seats.map(
    (player, seat) => player ?? defaultBot(seat, tableStyle(room)),
  );
  return room;
}
export function createSharedTable(code = SHARED_TABLE_CODE, mode: "classic" | "friends" = "classic"): Room {
  const friends = mode === "friends";
  return {
    code,
    mode,
    hostKey: "",
    botStyle: DEFAULT_BOT,
    seats: Array.from({ length: friends ? 3 : 4 }, (_, i) => defaultBot(i, friends ? "heuristic" : DEFAULT_BOT)),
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
function joinableSeats(room: Room) {
  return room.seats.flatMap((player, i) => player?.kind !== "human" ? [i] : []);
}
function canAddSeatOnJoin(room: Room, available: number[]) {
  return !room.solo && room.mode === "friends" && !room.game &&
    room.seats.length < 6 && available.length === 0;
}
function humanCount(room: Room) {
  return room.seats.filter(player => player?.kind === "human").length;
}
function resizeSeats(room: Room, count: number) {
  const overflow = room.seats.slice(count).filter(player => player?.kind === "human");
  room.seats = Array.from({ length: count }, (_, i) => room.seats[i]?.kind === "human"
    ? room.seats[i] : overflow.shift() ?? defaultBot(i, tableStyle(room)));
  clearSeatSwaps(room);
}
function availableBot(room: Room, seat: number) {
  // Removing a seat or swapping with a bot can move its usual name to another seat.
  const preferred = defaultBot(seat, tableStyle(room));
  if (room.mode !== "friends") return preferred;
  for (let offset = 0; offset < 6; offset++) {
    const bot = offset === 0 ? preferred : defaultBot((seat + offset) % 6, tableStyle(room));
    if (!room.seats.some(p => p?.kind !== "human" && p?.name === bot.name)) return bot;
  }
  return preferred;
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
  if (room.solo) return false;
  return (
    !room.game ||
    (room.game.phase === "complete" && room.game.result?.matchWinner !== null)
  );
}
export function createRoom(code: string, name: string, key: string): Room {
  return {
    code,
    hostKey: key,
    botStyle: DEFAULT_BOT,
    seats: [
      { name: cleanName(name), kind: "human", key },
      ...[1, 2, 3].map((seat) => defaultBot(seat)),
    ],
    game: null,
    previous: null,
    createdAt: Date.now(),
  };
}
export function tableBotAction(
  game: Game,
  style: TableBot | "random",
  knownHeuristics = 0,
): GameAction {
  if (game.friends) return botAction(game, game.hands[game.turn], game.turn, style === "random" ? "random" : "heuristic");
  if (style === "v2" && game.phase === "bury")
    return {
      type: "bury",
      cards: partnershipBury(game.hands[game.turn], game.trump),
    };
  if ((style === "v1" || style === "v2") && game.phase === "play") {
    const observation = observeCardPlay(game);
    const { moves } = cardPlayCandidates(observation, 32, style === "v2");
    if (moves.length === 1) return { type: "play", cards: moves[0] };
    const played = game.tricks.reduce(
      (total, t) => total + t.plays.length,
      game.trick.length,
    );
    try {
      const decision = searchCardPlay(observation, {
        samples: 64,
        seed: 9871 + played,
        policy: style === "v2" ? "partnership" : "v1",
        knownHeuristics,
      });
      return { type: "play", cards: decision.choice };
    } catch (error) {
      // A rare public throw can exhaust the sampler. Keep the table moving.
      if (!(error instanceof Error) || !error.message.startsWith("Accepted "))
        throw error;
      if (style === "v2") {
        const choose = preparePartnershipPolicy(observation.trump);
        return {
          type: "play",
          cards: choose(
            observation.hand,
            observation.trick,
            observation.turn,
            publicCounts(observation.tricks, observation.trick),
            observation.knownBottom ?? [],
          ),
        };
      }
      console.warn("V1 sampling budget exhausted; playing the heuristic move.");
    }
  }
  return botAction(
    game,
    game.hands[game.turn],
    game.turn,
    style === "random" ? "random" : "heuristic",
  );
}

export function researchLineup(room: Room) {
  return room.seats.map((p) =>
    p
      ? {
          kind: p.kind,
          ...(p.kind === "human" && p.participant
            ? { participant: p.participant }
            : {}),
        }
      : null,
  );
}

// Only the server chooses the controller. Human clients can report whether
// they consulted the table hint; older clients leave that field unknown.
function recordAction(
  game: Game,
  seat: number,
  action: GameAction,
  now: number,
  source: DecisionSource,
  policy?: BotStyle,
  hintConsulted?: boolean,
) {
  const from = game.events.length;
  const dealt = game.deal?.dealt;
  applyAction(game, seat, action, now);
  for (const event of game.events.slice(from)) {
    if (event.type === action.type || event.type === "failed-throw") {
      event.source = source;
      if (policy) event.policy = policy;
      if (event.type === "play" && typeof hintConsulted === "boolean")
        event.hintConsulted = hintConsulted;
      if (event.type === "bid" || event.type === "pass") event.dealt = dealt;
    }
  }
}

export function updateRoom(
  room: Room,
  key: string,
  action: RoomAction,
  now = Date.now(),
  presence: Presence = {},
) {
  applyRoomAction(room, key, action, now, presence);
  const connected = connectedHumanKeys(room, presence, now);
  if (needsLeaderChange(room, connected)) {
    room.hostKey = connected.length
      ? connected[Math.floor(Math.random() * connected.length)]
      : "";
  }
}

function applyRoomAction(
  room: Room,
  key: string,
  action: RoomAction,
  now: number,
  presence: Presence,
) {
  const seat = seatFor(room, key),
    host = key === room.hostKey;
  if (room.solo && seat < 0) throw new Error("This is a personal table.");
  if (room.solo && action.type === "leave")
    throw new Error("Your seat stays reserved at your personal table.");
  if (action.type === "join") {
    if (seat >= 0) return;
    const available = joinableSeats(room);
    if (action.addSeatIfFull === true && action.seat === undefined && canAddSeatOnJoin(room, available))
      available.push(room.seats.length);
    if (!available.length)
      throw new Error(room.seats.length === 4 ? "All four seats are taken by players." : "All seats are taken by players.");
    const at =
      action.seat ?? available[Math.floor(Math.random() * available.length)];
    if (!available.includes(at))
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
        lineup: researchLineup(room),
        detail: `${room.seats[at]!.name} joined, replacing ${previous?.name ?? "an empty seat"}.`,
      });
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
      target >= room.seats.length ||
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
      room.seats[target] ?? defaultBot(target, tableStyle(room)),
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
      target >= room.seats.length ||
      target === seat
    )
      throw new Error("Choose another seated player.");
    const player = room.seats[target];
    if (player?.kind !== "human" || !player.key)
      throw new Error("Leadership can only be passed to another human player.");
    if (isDisconnected(player, presence, now))
      throw new Error("Choose a player who is connected.");
    room.hostKey = player.key;
    return;
  }
  if (action.type === "add-seat" || action.type === "remove-seat") {
    if (!host || room.game || room.mode !== "friends")
      throw new Error("Only the leader can change seats in the Finding Friends lobby.");
    if (action.type === "add-seat") {
      if (room.seats.length >= 6) throw new Error("The table already has six seats.");
      room.seats.push(availableBot(room, room.seats.length));
    } else {
      const at = action.seat;
      if (room.seats.length <= 3) throw new Error("Keep at least three seats.");
      if (typeof at !== "number" || !Number.isInteger(at) || !room.seats[at] || room.seats[at]?.kind === "human")
        throw new Error("Choose a bot seat to remove.");
      room.seats.splice(at, 1);
    }
    clearSeatSwaps(room);
    clearReadiness(room);
    return;
  }
  if (action.type === "configure-game") {
    if (!host || room.game) throw new Error("Only the leader can change the game in the lobby.");
    if ([SHARED_TABLE_CODE, FRIENDS_TABLE_CODE, CLASSIC_TABLE_CODE].includes(room.code) && action.mode !== (room.mode ?? "classic"))
      throw new Error("Choose the other board to play that game.");
    const count = action.players;
    if ((action.mode !== "classic" && action.mode !== "friends") ||
        typeof count !== "number" || !Number.isInteger(count) || count < 3 || count > 6 ||
        (action.mode === "classic" && count !== 4)) throw new Error("Choose a valid game and table size.");
    if (count < humanCount(room))
      throw new Error("Choose enough seats for everyone at the table.");
    if (count === room.seats.length && action.mode === (room.mode ?? "classic")) return;
    room.mode = action.mode;
    resizeSeats(room, count);
    clearReadiness(room);
    return;
  }
  if (action.type === "set-bot-style") {
    if (room.mode === "friends") throw new Error("Finding Friends uses the heuristic bot.");
    if (!host)
      throw new Error("Only the room leader can choose the table bots.");
    if (room.game && room.game.phase !== "complete")
      throw new Error("Choose the table bots before starting a round.");
    if (
      action.style !== "heuristic" &&
      action.style !== "v1" &&
      action.style !== "v2"
    )
      throw new Error("Choose Heuristic, V1, or V2.");
    room.botStyle = action.style;
    for (const player of room.seats)
      if (player && player.kind !== "human") player.kind = action.style;
    return;
  }
  if (action.type === "bot" || action.type === "remove") {
    if (!host) throw new Error("Only the room leader can change seats.");
    if (room.game && room.game.phase !== "complete")
      throw new Error("Finish this round before changing seats.");
    const at = action.seat;
    if (typeof at !== "number" || !Number.isInteger(at) || at < 0 || at >= room.seats.length)
      throw new Error("Invalid seat.");
    if (room.seats[at!]?.kind === "human")
      throw new Error("A human is already in that seat.");
    room.seats[at] = defaultBot(
      at,
      room.mode !== "friends" && action.type === "bot" &&
        (action.style === "random" ||
          action.style === "heuristic" ||
          action.style === "v2" ||
          action.style === "v1")
        ? action.style
        : tableStyle(room),
    );
    return;
  }
  if (action.type === "leave") {
    clearSeatSwaps(room, [key]);
    clearReadiness(room);
    const name = room.seats[seat]!.name;
    room.seats[seat] = availableBot(room, seat);
    if (room.game && room.game.phase !== "complete")
      room.game.events.push({
        type: "seat-change",
        seat,
        at: now,
        lineup: researchLineup(room),
        detail: `${name} left; ${room.seats[seat]!.name} took over as a bot.`,
      });
    return;
  }
  if (action.type === "reset" || action.type === "restart") {
    if (action.type === "restart" && !room.game)
      throw new Error("The room leader must start a game first.");
    clearSeatSwaps(room);
    if (room.game?.phase === "complete") room.previous = room.game;
    room.seats.forEach((player, index) => {
      if (player?.key !== key && isDisconnected(player, presence, now))
        room.seats[index] = availableBot(room, index);
    });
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
    const continuing = prior?.result && prior.result.matchWinner === null;
    const players = room.seats.length;
    const friends = room.mode === "friends";
    room.game = newGame(
      shuffledDeck(Math.random, tableSize(players).decks),
      continuing ? prior.result!.nextDealer : 0,
      continuing ? prior.levels : Array(friends ? players : 2).fill(2),
      continuing ? prior.round + 1 : 1,
      now,
      friends ? players : undefined,
    );
    if (prior?.result?.matchWinner === null)
      room.game.matchStart = prior.matchStart;
    room.game.events[0].lineup = researchLineup(room);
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
        for (let offset = 0; offset < room.seats.length; offset++) {
          const caller = (game.dealer + offset) % room.seats.length;
          const player = room.seats[caller];
          if (!player || !botControlled(player, presence, now)) continue;
          const move = botAction(
            game,
            game.hands[caller],
            caller,
            player.kind === "random" ? "random" : "heuristic",
          );
          if (move.type === "bid") {
            recordAction(
              game,
              caller,
              move,
              now,
              player.kind === "human" ? "cover" : "bot",
              player.kind === "random" ? "random" : "heuristic",
            );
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
    const style =
      actor.kind === "human"
        ? isDisconnected(actor, presence, now)
          ? tableStyle(room)
          : "heuristic"
        : actor.kind;
    const knownHeuristics = room.seats.reduce(
      (mask, p, seat) => (p?.kind === "heuristic" ? mask | (1 << seat) : mask),
      0,
    );
    const source =
      actor.kind !== "human"
        ? "bot"
        : isDisconnected(actor, presence, now)
          ? "cover"
          : "timeout";
    recordAction(
      game,
      game.turn,
      tableBotAction(game, style, knownHeuristics),
      now,
      source,
      style,
    );
    return;
  }
  const deadline = turnDeadline(game);
  if (game.turn === seat && deadline !== null && now >= deadline)
    throw new Error("Your time is up. Autoplay is taking this turn.");
  if (action.type === "auto") {
    if (game.phase === "dealing" || game.phase === "calling") {
      const move = botAction(game, game.hands[seat], seat);
      if (move.type === "bid")
        recordAction(game, seat, move, now, "autoplay", "heuristic");
      return;
    }
    if (game.turn !== seat) throw new Error("Wait for your turn.");
    recordAction(
      game,
      seat,
      botAction(game, game.hands[seat], seat),
      now,
      "autoplay",
      "heuristic",
    );
    return;
  }
  if (!["bid", "pass", "bury", "play"].includes(action.type))
    throw new Error("Unknown action.");
  recordAction(
    game,
    seat,
    action as GameAction,
    now,
    "manual",
    undefined,
    action.hintConsulted,
  );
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
  const completedAt = g?.tricks.length
    ? g.events.findLast((event) => event.type === "trick")?.at
    : undefined;
  const available = joinableSeats(room);
  const canAddSeatAndJoin = seat < 0 && canAddSeatOnJoin(room, available);
  return {
    code: room.code,
    botStyle: tableStyle(room),
    mode: room.mode ?? "classic",
    canJoin: seat < 0 && !room.solo && (available.length > 0 || canAddSeatAndJoin),
    canAddSeatAndJoin,
    version,
    needsPresenceSync:
      presenceChanged(room, presence, now) ||
      needsLeaderChange(room, connectedHumanKeys(room, presence, now)),
    you: seat,
    participant: seat >= 0 ? room.seats[seat]?.participant : undefined,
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
            level: Math.min(g?.levels[g.friends ? i : i % 2] ?? 2, 14),
          }
        : null,
    ),
    canExport: seat >= 0 && (g?.phase === "complete" || !!room.previous),
    game: g
      ? {
          id: g.events[0].at,
          rulesVersion: g.rulesVersion,
          friends: g.friends,
          phase: g.phase,
          dealt: g.deal?.dealt ?? g.initialHands[0].length,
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
          trickDisplayRemainingMs: completedAt === undefined ? 0 :
            Math.max(0, TRICK_DISPLAY_MS - Math.max(0, now - completedAt)),
          points: g.points,
          result: g.result,
          kitty:
            g.phase === "complete" || (g.phase === "play" && seat === g.dealer)
              ? g.kitty
              : [],
          exposedKitty: g.exposedKitty,
          events: g.events
            .filter((e) => !["deal", "bury"].includes(e.type))
            .slice(-100)
            .map(({ type, seat, cards, at, detail }) => ({
              type,
              seat,
              cards,
              at,
              detail,
            })),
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
              now >= g.nextAt &&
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
