/** Shengji table rules. See RULES.md for the house rules for each mode. */
import { defending, friendCount, recordFriendCards, tableSize, type FriendChoice, type FriendsRound } from "./friends.ts";
export type Suit = "S" | "H" | "D" | "C";
export type Trump = { suit: Suit | null; rank: number };
export type Play = { seat: number; cards: number[] };
export type Trick = { plays: Play[]; winner: number; points: number };
export type Bid = {
  seat: number;
  cards: number[];
  strength: number;
  suit: Suit | null;
};
export type BotStyle = "heuristic" | "v1" | "v2" | "random";
export type Occupant = { kind: "human" | BotStyle; participant?: string };
export type DecisionSource =
  | "manual"
  | "autoplay"
  | "timeout"
  | "cover"
  | "bot";
export type Event = {
  type: string;
  seat?: number;
  cards?: number[];
  at: number;
  detail?: string;
  source?: DecisionSource;
  policy?: BotStyle;
  hintConsulted?: boolean;
  dealt?: number;
  lineup?: (Occupant | null)[];
  release?: string;
};
export type Game = {
  rulesVersion: string;
  matchStart?: number;
  startingDealer?: number;
  friends?: FriendsRound;
  phase: "dealing" | "calling" | "bidding" | "bury" | "play" | "complete";
  // Kept server-side: only dealt cards are projected to clients.
  deal?: {
    dealt: number;
    intervalMs?: number;
    nextAt: number;
    closesAt: number;
    botCheckAt: number;
  };
  round: number;
  dealer: number;
  turn: number;
  levels: number[];
  trump: Trump;
  hands: number[][];
  initialHands: number[][];
  kitty: number[];
  originalKitty: number[];
  exposedKitty: number[];
  bid: Bid | null;
  passes: number;
  trick: Play[];
  tricks: Trick[];
  points: number[];
  events: Event[];
  nextAt: number;
  turnExpiresAt?: number | null;
  result: null | {
    attackers: number;
    points: number;
    winner: number;
    advance: number;
    kittyBonus: number;
    nextDealer: number;
    matchWinner: number | null;
  };
};
export const SUITS: Suit[] = ["S", "H", "D", "C"];
export const SYMBOL: Record<Suit, string> = {
  S: "♠",
  H: "♥",
  D: "♦",
  C: "♣",
};
export const RULES_VERSION = "shengji-table-3";
export const TURN_LIMIT_MS = 60_000;
export const DEAL_INTERVAL_MS = 2_000;
export const FINAL_CALL_MS = 10_000;
const BOT_FLIP_MARGIN = 3;
export const BOT_SHORT_SUIT_MARGIN = 5;
export const BURY_LIMIT_MS = 5 * 60_000;
export function turnLimit(g: Game): number {
  return g.phase === "bury" ? BURY_LIMIT_MS : TURN_LIMIT_MS;
}
export function turnDeadline(g: Game): number | null {
  if (!["bury", "play", "bidding"].includes(g.phase)) return null;
  // Older saved games derive their deadline from the action that began this turn.
  return (
    g.turnExpiresAt ??
    (g.events.findLast((e) =>
      ["deal", "bid", "pass", "bury", "play", "pick-up-bottom"].includes(
        e.type,
      ),
    )?.at ?? g.nextAt) + turnLimit(g)
  );
}
export function face(card: number) {
  // Keep the first two decks compatible with saved games and research traces.
  return card < 108 ? Math.floor(card / 2) : card - 108;
}
export function rank(card: number) {
  return face(card) >= 52 ? 15 + face(card) - 52 : (face(card) % 13) + 2;
}
export function suit(card: number): Suit | null {
  return face(card) >= 52 ? null : SUITS[Math.floor(face(card) / 13)];
}
export function rankName(r: number) {
  return (
    (
      { 11: "J", 12: "Q", 13: "K", 14: "A", 15: "小王", 16: "大王" } as Record<
        number,
        string
      >
    )[r] || String(r)
  );
}
export function cardName(card: number) {
  return suit(card)
    ? `${rankName(rank(card))}${SYMBOL[suit(card)!]}`
    : rankName(rank(card));
}
export function points(cards: number[]) {
  return cards.reduce((sum, c) => sum + cardPoints(c), 0);
}
function cardPoints(card: number) {
  const r = rank(card);
  return r === 5 ? 5 : r === 10 || r === 13 ? 10 : 0;
}
export function effectiveSuit(c: number, t: Trump): string {
  return suit(c) === null || rank(c) === t.rank || suit(c) === t.suit
    ? "T"
    : suit(c)!;
}
// Consecutive integer strengths omit the level rank. Equal off-suit level cards are NOT consecutive.
export function strength(c: number, t: Trump) {
  if (rank(c) >= 15) return (t.suit ? 14 : 1) + rank(c) - 15;
  if (rank(c) === t.rank) return t.suit ? (suit(c) === t.suit ? 13 : 12) : 0;
  return rank(c) - 2 - (rank(c) > t.rank ? 1 : 0);
}
export function sorted(cards: number[], t: Trump) {
  return [...cards].sort((a, b) => {
    const as = effectiveSuit(a, t),
      bs = effectiveSuit(b, t);
    return (
      (as === "T" ? 4 : SUITS.indexOf(as as Suit)) -
        (bs === "T" ? 4 : SUITS.indexOf(bs as Suit)) ||
      strength(a, t) - strength(b, t) ||
      a - b
    );
  });
}
function groups(cards: number[], minimum: number): number[][] {
  if (cards.length < 2) return [];
  const groups = new Map<number, number[]>();
  for (const c of cards) {
    const f = face(c);
    const group = groups.get(f);
    if (group) group.push(c);
    else groups.set(f, [c]);
  }
  return [...groups.values()].filter((group) => group.length >= minimum);
}
export function pairs(cards: number[]): number[][] {
  return groups(cards, 2).map((group) => group.length === 2 ? group : group.slice(0, 2));
}
function triples(cards: number[]) {
  return cards.some((c) => c >= 108) ? groups(cards, 3) : [];
}
function tripleRun(cards: number[], t: Trump) {
  const threes = triples(cards);
  return threes.length >= 2 && threes.length * 3 === cards.length &&
    isTractor(threes.flatMap((g) => g.slice(0, 2)), t);
}
export function isTractor(cards: number[], t: Trump) {
  if (
    cards.length < 4 ||
    cards.length % 2 ||
    new Set(cards.map((c) => effectiveSuit(c, t))).size !== 1
  )
    return false;
  const pp = pairs(cards);
  if (pp.length * 2 !== cards.length) return false;
  const ss = pp.map((p) => strength(p[0], t)).sort((a, b) => a - b);
  return ss.every((s, i) => i === 0 || s === ss[i - 1] + 1);
}
export function shape(
  cards: number[],
  t: Trump,
): "single" | "pair" | "triple" | "triple-tractor" | "tractor" | "throw" {
  if (cards.length === 1) return "single";
  if (cards.length === 2 && face(cards[0]) === face(cards[1])) return "pair";
  if (cards.length === 3 && triples(cards).length) return "triple";
  if (isTractor(cards, t)) return "tractor";
  if (tripleRun(cards, t)) return "triple-tractor";
  return "throw";
}
function requireThat(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function owned(hand: number[], cards: number[]) {
  requireThat(
    Array.isArray(cards) &&
      cards.length > 0 &&
      cards.every((c) => Number.isInteger(c) && hand.includes(c)) &&
      new Set(cards).size === cards.length,
    "Choose cards from your hand, each only once.",
  );
}
function followRequirements(hand: number[], lead: number[], trump: Trump) {
  const suit = effectiveSuit(lead[0], trump);
  const available = hand.filter((c) => effectiveSuit(c, trump) === suit);
  const availablePairs = groups(available, 2);
  return {
    suit,
    suitCount: Math.min(lead.length, available.length),
    pairCount: Math.min(pairs(lead).length, availablePairs.length),
    tripleCount: Math.min(triples(lead).length, availablePairs.filter((a) => a.length === 3).length),
    availablePairs,
  };
}

/** True if these staged cards can be extended into a legal play.
 * Leads can include any number of cards in one effective suit, including throws. */
export function canCompletePlay(
  hand: number[],
  staged: number[],
  lead: number[],
  trump: Trump,
) {
  if (
    new Set(staged).size !== staged.length ||
    !staged.every((c) => hand.includes(c))
  )
    return false;
  if (!lead.length)
    return new Set(staged.map((c) => effectiveSuit(c, trump))).size <= 1;
  if (staged.length > lead.length || hand.length < lead.length) return false;
  const { suit, suitCount, pairCount, tripleCount, availablePairs } = followRequirements(
    hand,
    lead,
    trump,
  );
  const following = staged.filter((c) => effectiveSuit(c, trump) === suit);
  const slots = suitCount - following.length;
  if (slots < 0 || staged.length - following.length > lead.length - suitCount)
    return false;
  if (!pairCount) return true;
  let complete = 0,
    half = 0;
  if (tripleCount) {
    // For each face choose how many more cards to stage. Keep the cheapest
    // completion for every required number of pairs (triples count) and triples.
    let costs = Array.from({ length: pairCount + 1 }, () => Array(tripleCount + 1).fill(Infinity) as number[]);
    costs[0][0] = 0;
    for (const group of availablePairs) {
      const held = group.filter((c) => following.includes(c)).length;
      const next = costs.map((row) => [...row]);
      for (let p = 0; p <= pairCount; p++) for (let q = 0; q <= tripleCount; q++) {
        if (costs[p][q] > slots) continue;
        for (let n = Math.max(held, 2); n <= group.length; n++) {
          const row = next[Math.min(pairCount, p + 1)];
          const col = Math.min(tripleCount, q + Number(n === 3));
          row[col] = Math.min(row[col], costs[p][q] + n - held);
        }
      }
      costs = next;
    }
    return costs[pairCount][tripleCount] <= slots;
  }
  for (const group of availablePairs) {
    const held = group.filter((c) => following.includes(c)).length;
    if (held >= 2) complete++;
    if (held === 1) half++;
  }
  // Completing a staged singleton costs one slot; starting a fresh pair costs two.
  const finishHalf = Math.min(slots, half);
  return (
    complete +
      finishHalf +
      Math.min(
        availablePairs.length - complete - half,
        Math.floor((slots - finishHalf) / 2),
      ) >=
    pairCount
  );
}

export function validateFollow(
  hand: number[],
  selected: number[],
  lead: number[],
  t: Trump,
) {
  owned(hand, selected);
  requireThat(
    selected.length === lead.length,
    `Play ${lead.length} card${lead.length === 1 ? "" : "s"}.`,
  );
  const { suit, suitCount, pairCount, tripleCount } = followRequirements(hand, lead, t);
  const follow = selected.filter((c) => effectiveSuit(c, t) === suit);
  requireThat(
    follow.length === suitCount,
    "Follow the led suit as far as your hand allows. Level cards and jokers belong to trump.",
  );
  requireThat(triples(follow).length >= tripleCount, "Follow with the required triples in the led suit.");
  requireThat(
    pairs(follow).length >= pairCount,
    `You must follow with ${pairCount} pair${pairCount === 1 ? "" : "s"} in the led suit.`,
  );
}
function qualifies(cards: number[], lead: number[], t: Trump) {
  if (new Set(cards.map((c) => effectiveSuit(c, t))).size !== 1) return false;
  if (
    effectiveSuit(cards[0], t) !== effectiveSuit(lead[0], t) &&
    effectiveSuit(cards[0], t) !== "T"
  )
    return false;
  const s = shape(lead, t);
  if (s === "pair" || s === "triple" || s === "triple-tractor") return shape(cards, t) === s;
  if (s === "tractor") return isTractor(cards, t);
  if (s === "throw") return pairs(cards).length >= pairs(lead).length && triples(cards).length >= triples(lead).length;
  return true;
}
function high(cards: number[], lead: number[], t: Trump) {
  const threes = triples(lead);
  if (threes.length) return Math.max(...triples(cards).map(([c]) => strength(c, t)));
  const pp = pairs(cards);
  return Math.max(
    ...(pairs(lead).length
      ? pp.map((p) => strength(p[0], t))
      : cards.map((c) => strength(c, t))),
  );
}
export function beats(
  cards: number[],
  best: number[],
  lead: number[],
  t: Trump,
) {
  const suit = effectiveSuit(cards[0], t);
  const winningSuit = effectiveSuit(best[0], t);
  if (suit !== winningSuit && suit !== "T") return false;
  if (lead.length === 1 && cards.length === 1 && best.length === 1)
    return suit !== winningSuit || strength(cards[0], t) > strength(best[0], t);
  return (
    qualifies(cards, lead, t) &&
    (suit !== winningSuit || high(cards, lead, t) > high(best, lead, t))
  );
}
export function winningPlay(plays: Play[], t: Trump) {
  const lead = plays[0].cards;
  let best = plays[0];
  for (let i = 1; i < plays.length; i++)
    if (beats(plays[i].cards, best.cards, lead, t)) best = plays[i];
  return best;
}
export function winner(plays: Play[], t: Trump) {
  return winningPlay(plays, t).seat;
}
export function bidOptions(
  hand: number[],
  t: Trump,
  previous: Bid | null,
  seat: number,
): number[][] {
  const out: number[][] = [];
  const add = (cards: number[]) => {
    const value = bidStrength(cards, t.rank);
    if (value <= (previous?.strength ?? 0)) return;
    if (previous?.seat === seat && face(cards[0]) !== face(previous.cards[0])) return;
    out.push(cards);
  };
  for (const c of hand) if (rank(c) === t.rank) add([c]);
  for (const group of groups(hand, 2)) {
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++) add([group[i], group[j]]);
    if (group.length === 3) add(group);
  }
  return out;
}
function bidStrength(cards: number[], level: number) {
  const r = rank(cards[0]);
  if (cards.length === 1) return r === level ? 1 : 0;
  if (r !== level && r < 15) return 0;
  return 2 + (cards.length - 2) * 3 + (r < 15 ? 0 : r - 14);
}

export function friendOptions(trump: Trump) {
  return Array.from({ length: 52 }, (_, f) => f).filter((f) => effectiveSuit(f * 2, trump) !== "T");
}

export function suggestedFriends(hand: number[], trump: Trump, players: number): FriendChoice[] {
  const count = friendCount(players);
  if (count === 0) return [];
  const held = new Set(hand.map(face));
  return friendOptions(trump)
    .sort((a, b) => Number(held.has(a)) - Number(held.has(b)) || rank(b * 2) - rank(a * 2))
    .slice(0, count).map((f) => ({ face: f, occurrence: 1 }));
}

export function sideOf(g: Pick<Game, "friends" | "dealer">, seat: number) {
  return g.friends ? Number(!defending(g.friends, g.dealer, seat)) : seat % 2;
}
export function newGame(
  deck: number[],
  dealer = 0,
  levels: number[] | undefined = undefined,
  round = 1,
  now = Date.now(),
  friendsPlayers?: number,
): Game {
  const players = friendsPlayers ?? 4;
  const { decks, hand } = tableSize(players);
  const ranks = levels ?? Array(friendsPlayers ? players : 2).fill(2) as number[];
  requireThat(ranks.length === (friendsPlayers ? players : 2), "Invalid starting levels.");
  const total = decks * 54;
  requireThat(deck.length === total && new Set(deck).size === total &&
    deck.every((c) => Number.isInteger(c) && c >= 0 && c < total),
    `A game requires the complete ${total}-card deck.`);
  const hands = Array.from({ length: players }, () => [] as number[]);
  const dealtCards = hand * players;
  for (let i = 0; i < dealtCards; i++) hands[(dealer + i) % players].push(deck[i]);
  return {
    rulesVersion: friendsPlayers ? "shengji-finding-friends-1" : RULES_VERSION,
    ...(friendsPlayers && { friends: { calls: [], captured: Array(players).fill(0) as number[] } }),
    startingDealer: dealer,
    matchStart: now,
    phase: "dealing",
    deal: {
      dealt: 0,
      intervalMs: DEAL_INTERVAL_MS,
      nextAt: now + DEAL_INTERVAL_MS,
      closesAt: now + hand * DEAL_INTERVAL_MS + FINAL_CALL_MS,
      botCheckAt: now + 1500,
    },
    round,
    dealer,
    turn: dealer,
    levels: [...ranks],
    trump: { suit: null, rank: ranks[friendsPlayers ? dealer : dealer % 2] },
    hands: hands.map(() => []),
    initialHands: structuredClone(hands),
    kitty: deck.slice(dealtCards),
    originalKitty: deck.slice(dealtCards),
    exposedKitty: [],
    bid: null,
    passes: 0,
    trick: [],
    tricks: [],
    points: [0, 0],
    events: [{ type: "deal", at: now }],
    nextAt: now + 800,
    turnExpiresAt: null,
    result: null,
  };
}
/** Advance the server's deal clock. Polling frequency never changes deal speed. */
export function advanceDeal(g: Game, now = Date.now()) {
  const deal = g.deal;
  if (!deal || (g.phase !== "dealing" && g.phase !== "calling")) return;
  const handSize = g.initialHands[0].length;
  while (deal.dealt < handSize && now >= deal.nextAt) {
    for (let seat = 0; seat < g.hands.length; seat++)
      g.hands[seat].push(g.initialHands[seat][deal.dealt]);
    deal.dealt++;
    deal.nextAt += deal.intervalMs ?? 1000;
  }
  if (deal.dealt === handSize) g.phase = "calling";
  if (g.phase === "calling" && now >= deal.closesAt) finishBidding(g, now);
}
function log(
  g: Game,
  type: string,
  seat: number | undefined,
  cards: number[] | undefined,
  now: number,
  detail?: string,
) {
  g.events.push({ type, seat, cards, at: now, detail });
}
function finishBidding(g: Game, now: number) {
  if (g.bid) {
    g.trump.suit = g.bid.suit;
    if (g.round === 1) g.dealer = g.bid.seat;
  } else {
    const level = g.kitty.findIndex((c) => rank(c) === g.trump.rank);
    const chosen =
      level >= 0
        ? g.kitty[level]
        : [...g.kitty]
            .filter((c) => suit(c) !== null)
            .sort((a, b) => rank(b) - rank(a))[0];
    g.trump.suit = chosen === undefined ? null : suit(chosen);
    g.exposedKitty = level >= 0 ? g.kitty.slice(0, level + 1) : [...g.kitty];
    log(
      g,
      "fallback-trump",
      undefined,
      g.exposedKitty,
      now,
      "No declaration: trump selected from the bottom.",
    );
  }
  g.hands[g.dealer].push(...g.kitty);
  g.phase = "bury";
  g.turn = g.dealer;
  g.nextAt = now + 1000;
  g.turnExpiresAt = now + turnLimit(g);
  log(g, "pick-up-bottom", g.dealer, undefined, now);
}
export type GameAction = {
  type: "bid" | "pass" | "bury" | "play";
  cards?: number[];
  calls?: FriendChoice[];
};
export function throwComponents(cards: number[], trump: Trump) {
  const paired = groups(cards, 2);
  const inPair = new Set(paired.flat());
  return [
    ...paired,
    ...cards.filter((c) => !inPair.has(c)).map((c) => [c]),
  ].sort(
    (a, b) =>
      a.length - b.length || strength(a[0], trump) - strength(b[0], trump),
  );
}

/** Resolve an attempted mixed throw against the four hands at the time of the lead. */
export function resolveThrow(
  cards: number[],
  hands: number[][],
  seat: number,
  trump: Trump,
) {
  return (
    throwComponents(cards, trump).find((unit) =>
      hands.some(
        (hand, s) =>
          s !== seat &&
          (unit.length >= 2 ? groups(hand, unit.length).map((p) => p[0]) : hand).some(
            (c) =>
              effectiveSuit(c, trump) === effectiveSuit(unit[0], trump) &&
              strength(c, trump) > strength(unit[0], trump),
          ),
      ),
    ) ?? cards
  );
}

export function applyAction(
  g: Game,
  seat: number,
  action: GameAction,
  now = Date.now(),
) {
  requireThat(g.phase !== "complete", "This round has finished.");
  const liveCalling = g.phase === "dealing" || g.phase === "calling";
  requireThat(Number.isInteger(seat) && seat >= 0 && seat < g.hands.length, "Invalid seat.");
  if (g.phase === "bury")
    requireThat(seat === g.dealer, "Only the dealer can bury the bottom.");
  requireThat(liveCalling || g.turn === seat, "Wait for your turn.");
  const cards = action.cards || [];
  if (liveCalling || g.phase === "bidding") {
    requireThat(
      action.type === "bid" || (!liveCalling && action.type === "pass"),
      liveCalling
        ? "Flip a valid declaration, or wait for the deal."
        : "Declare trump or pass.",
    );
    if (liveCalling)
      requireThat(
        now < g.deal!.closesAt,
        "Calling has closed. The dealer is taking the bottom.",
      );
    if (action.type === "bid") {
      owned(g.hands[seat], cards);
      const option = bidOptions(g.hands[seat], g.trump, g.bid, seat).find(
        (p) => p.length === cards.length && p.every((c) => cards.includes(c)),
      );
      requireThat(
        option,
        "This declaration cannot overcall the current bid. Use a level card, level pair, or matching joker pair.",
      );
      g.bid = {
        seat,
        cards: [...cards],
        suit: rank(cards[0]) >= 15 ? null : suit(cards[0]),
        strength: bidStrength(cards, g.trump.rank),
      };
      g.trump.suit = g.bid.suit;
      g.passes = 0;
      log(g, "bid", seat, [...cards], now);
      if (liveCalling) {
        g.deal!.closesAt = Math.max(g.deal!.closesAt, now + FINAL_CALL_MS);
        return g;
      }
    } else {
      g.passes++;
      log(g, "pass", seat, undefined, now);
    }
    g.turn = (seat + 1) % g.hands.length;
    if (g.passes >= g.hands.length - Number(!!g.bid)) finishBidding(g, now);
  } else if (g.phase === "bury") {
    requireThat(action.type === "bury", "Select cards for the bottom.");
    owned(g.hands[seat], cards);
    const size = g.originalKitty.length;
    requireThat(cards.length === size, size === 8 ? "Bury exactly eight cards." : `Bury exactly ${size} cards.`);
    if (g.friends) {
      const calls = action.calls === undefined ? [] : action.calls;
      const legal = friendOptions(g.trump);
      const decks = tableSize(g.hands.length).decks;
      requireThat(Array.isArray(calls) && calls.length === friendCount(g.hands.length) &&
        calls.every((c) => c && legal.includes(c.face) && Number.isInteger(c.occurrence) && c.occurrence >= 1 && c.occurrence <= decks) &&
        new Set(calls.map((c) => c.face + "/" + c.occurrence)).size === calls.length,
        "Choose distinct non-trump friend calls.");
      g.friends.calls = calls.map(({ face, occurrence }) => ({ face, occurrence, seen: 0, seat: null }));
    }
    g.kitty = [...cards];
    g.hands[seat] = g.hands[seat].filter((c) => !cards.includes(c));
    g.phase = "play";
    g.turn = g.dealer;
    log(g, "bury", seat, [...cards], now);
  } else {
    requireThat(action.type === "play", "Choose a play.");
    owned(g.hands[seat], cards);
    let actual = [...cards];
    if (g.trick.length)
      validateFollow(g.hands[seat], actual, g.trick[0].cards, g.trump);
    else {
      requireThat(
        new Set(actual.map((c) => effectiveSuit(c, g.trump))).size === 1,
        "A lead must be entirely one effective suit.",
      );
      if (shape(actual, g.trump) === "throw") {
        actual = resolveThrow(cards, g.hands, seat, g.trump);
        if (actual.length < cards.length) {
          log(
            g,
            "failed-throw",
            seat,
            [...cards],
            now,
            "Throw reduced to its weakest beatable component.",
          );
        }
      }
    }
    g.hands[seat] = g.hands[seat].filter((c) => !actual.includes(c));
    g.trick.push({ seat, cards: actual });
    log(g, "play", seat, actual, now);
    if (g.friends) recordFriendCards(g.friends, seat, actual.map(face));
    if (g.trick.length === g.hands.length) {
      const won = winner(g.trick, g.trump),
        pts = points(g.trick.flatMap((p) => p.cards));
      if (g.friends) g.friends.captured[won] += pts;
      else g.points[won % 2] += pts;
      g.tricks.push({ plays: g.trick, winner: won, points: pts });
      g.trick = [];
      g.turn = won;
      log(g, "trick", won, undefined, now, `${pts} points`);

    } else g.turn = (seat + 1) % g.hands.length;
    if (g.friends) {
      g.points = [0, 0];
      g.friends.captured.forEach((n, s) => { g.points[sideOf(g, s)] += n; });
    }
    if (!g.trick.length && g.hands.every((h) => !h.length)) finishGame(g, g.turn, now);
  }
  g.nextAt = now + (g.phase === "play" && g.trick.length === 0 ? 1700 : 850);
  g.turnExpiresAt = ["bury", "play", "bidding"].includes(g.phase)
    ? now + turnLimit(g)
    : null;
  return g;
}
function finishGame(g: Game, lastWinner: number, now: number) {
  const attackers = 1 - sideOf(g, g.dealer);
  const step = 20 * Math.ceil(g.hands.length / 2);
  const target = 2 * step;
  const kittyBonus =
    sideOf(g, lastWinner) === attackers
      ? points(g.kitty) *
        2 *
        g.tricks[g.tricks.length - 1].plays[0].cards.length
      : 0;
  const total = g.points[attackers] + kittyBonus,
    won = total >= target ? attackers : 1 - attackers;
  const advance =
    total === 0
      ? 3
      : total < step
        ? 2
        : total < target
          ? 1
          : Math.floor((total - target) / step);
  let nextDealer = (g.dealer + (won === attackers ? 1 : 2)) % 4;
  let matchWinner: number | null = null;
  if (g.friends) {
    let next: number | undefined;
    for (let i = 1; i <= g.hands.length; i++) {
      const seat = (g.dealer + i) % g.hands.length;
      if (sideOf(g, seat) !== won) continue;
      next ??= seat;
      g.levels[seat] += advance;
      if (g.levels[seat] > 14) matchWinner = won;
    }
    nextDealer = next!;
  } else {
    g.levels[won] += advance;
    if (g.levels[won] > 14) matchWinner = won;
  }
  g.result = {
    attackers,
    points: total,
    winner: won,
    advance,
    kittyBonus,
    nextDealer,
    matchWinner,
  };
  g.phase = "complete";
  log(
    g,
    "complete",
    undefined,
    undefined,
    now,
    `${total} attacking points; team ${won} advances ${advance}.`,
  );
}
function allRuns(pp: number[][], t: Trump) {
  const out: number[][] = [];
  const grow = (path: number[][]) => {
    if (path.length >= 2) out.push(path.flat());
    const last = path[path.length - 1];
    for (const p of pp)
      if (strength(p[0], t) === strength(last[0], t) + 1) grow([...path, p]);
  };
  for (const p of pp) grow([p]);
  return out;
}
/** Legal candidates from a player's hand and public trick only; never reads other players' cards. */
export function candidatePlays(
  hand: number[],
  trick: Play[],
  t: Trump,
): number[][] {
  if (!hand.length) return [];
  if (!trick.length) {
    const out = hand.map((c) => [c]);
    for (const s of [...SUITS, "T"]) {
      const p = pairs(hand.filter((c) => effectiveSuit(c, t) === s));
      out.push(...p, ...allRuns(p, t));
      const threes = triples(hand.filter((c) => effectiveSuit(c, t) === s));
      out.push(...threes, ...allRuns(threes, t));
    }
    return out;
  }
  const lead = trick[0].cards,
    n = lead.length,
    ls = effectiveSuit(lead[0], t),
    follow = sorted(
      hand.filter((c) => effectiveSuit(c, t) === ls),
      t,
    );
  if (n === 1) {
    // Preserve the heuristic's four tie-breaking preferences in candidate order.
    const pool = follow.length ? follow : sorted(hand, t);
    let low = pool[0],
      high = low,
      cheap = low,
      valuable = low;
    for (const card of pool) {
      const power = strength(card, t),
        value = cardPoints(card);
      if (power < strength(low, t)) low = card;
      if (power > strength(high, t)) high = card;
      if ((value - cardPoints(cheap) || power - strength(cheap, t)) < 0)
        cheap = card;
      if ((value - cardPoints(valuable) || power - strength(valuable, t)) > 0)
        valuable = card;
    }
    return [
      ...new Set([
        low,
        high,
        cheap,
        valuable,
        ...(follow.length ? follow : hand),
      ]),
    ].map((c) => [c]);
  }
  const others = sorted(
    hand.filter((c) => effectiveSuit(c, t) !== ls),
    t,
  );
  const out: number[][] = [];
  const add = (c: number[]) => {
    try {
      validateFollow(hand, c, lead, t);
      if (
        !out.some((p) => p.length === c.length && p.every((x) => c.includes(x)))
      )
        out.push(c);
    } catch {
      /* Invalid candidate omitted. */
    }
  };
  // Construct low/high/point-preserving follows without enumerating C(25,12).
  for (const mode of [0, 1, 2, 3]) {
    const order = (cards: number[]) =>
      [...cards].sort((a, b) =>
        mode === 0
          ? strength(a, t) - strength(b, t)
          : mode === 1
            ? strength(b, t) - strength(a, t)
            : mode === 2
              ? points([a]) - points([b]) || strength(a, t) - strength(b, t)
              : points([b]) - points([a]) || strength(b, t) - strength(a, t),
      );
    if (follow.length < n) {
      add([...follow, ...order(others).slice(0, n - follow.length)]);
      continue;
    }
    const need = Math.min(pairs(lead).length, pairs(follow).length),
      count3 = Math.min(triples(lead).length, triples(follow).length),
      ordered = order(follow),
      threeCards = triples(ordered).slice(0, count3).flat(),
      pp = [...threeCards, ...pairs(ordered.filter((c) => !threeCards.includes(c))).slice(0, need - count3).flat()];
    add([
      ...pp,
      ...order(follow)
        .filter((c) => !pp.includes(c))
        .slice(0, n - pp.length),
    ]);
  }
  if (n === 3) for (const group of triples(follow.length ? follow : hand)) add(group);
  if (shape(lead, t) === "triple-tractor") {
    for (const s of [ls, "T"])
      for (const run of allRuns(triples(hand.filter((c) => effectiveSuit(c, t) === s)), t))
        if (run.length === n) add(run);
  }
  if (n === 2) for (const p of pairs(follow.length ? follow : hand)) add(p);
  if (shape(lead, t) === "tractor")
    for (const s of [ls, "T"])
      for (const run of allRuns(
        pairs(hand.filter((c) => effectiveSuit(c, t) === s)),
        t,
      ))
        if (run.length === n) add(run);
  return out;
}
/** Pass null for the previous longest-vs-runner-up policy in paired experiments. */
export function chooseBotDeclaration(
  hand: number[],
  trump: Trump,
  previous: Bid | null,
  seat: number,
  shortSuitMargin: number | null = BOT_SHORT_SUIT_MARGIN,
): GameAction {
  const counts: Record<Suit, number> = { S: 0, H: 0, D: 0, C: 0 };
  for (const card of hand) {
    const printed = suit(card);
    if (printed) counts[printed]++;
  }
  const [longest, second, , shortest] = Object.values(counts).sort(
    (a, b) => b - a,
  );
  const clearLead = longest - second >= BOT_FLIP_MARGIN;
  // A preempt heads off an opening call; don't displace an existing caller on this weaker signal.
  const protect =
    (!previous || previous.seat === seat) &&
    shortSuitMargin !== null &&
    longest - shortest >= shortSuitMargin;
  if (!clearLead && !protect) return { type: "pass" };
  const best = bidOptions(hand, trump, previous, seat)
    .filter(([card]) => {
      const s = suit(card);
      return s !== null && counts[s] === longest;
    })
    .sort((a, b) => b.length - a.length)[0];
  return best ? { type: "bid", cards: best } : { type: "pass" };
}

export function botAction(
  g: Pick<Game, "phase" | "trump" | "bid" | "trick"> & Partial<Pick<Game, "friends" | "dealer">>,
  hand: number[],
  seat: number,
  style: "random" | "heuristic" = "heuristic",
  random = Math.random,
): GameAction {
  if (g.phase === "bidding" || g.phase === "dealing" || g.phase === "calling") {
    return chooseBotDeclaration(hand, g.trump, g.bid, seat);
  }
  if (g.phase === "bury")
    return {
      type: "bury",
      cards: [...hand]
        .sort(
          (a, b) =>
            Number(effectiveSuit(a, g.trump) === "T") -
              Number(effectiveSuit(b, g.trump) === "T") ||
            points([a]) - points([b]) ||
            strength(a, g.trump) - strength(b, g.trump),
        )
        .slice(0, g.friends ? tableSize(g.friends.captured.length).bottom : 8),
      ...(g.friends && { calls: suggestedFriends(hand, g.trump, g.friends.captured.length) }),
    };
  const opts = candidatePlays(hand, g.trick, g.trump);
  requireThat(opts.length, "No legal bot action found.");
  if (style === "random")
    return { type: "play", cards: opts[Math.floor(random() * opts.length)] };
  return {
    type: "play",
    cards: chooseHeuristicPlay(opts, g.trick, g.trump, seat, g.friends && g.dealer !== undefined
      ? (other) => {
          const known = defending(g.friends!, g.dealer!, seat);
          return known === defending(g.friends!, g.dealer!, other) && (known || g.friends!.calls.every((c) => c.seat !== null));
        }
      : undefined),
  };
}

/** Choose among legal plays using only the acting seat and the public trick. */
export function chooseHeuristicPlay(
  options: number[][],
  trick: Play[],
  trump: Trump,
  seat: number,
  isAlly = (other: number) => other % 2 === seat % 2,
): number[] {
  const incumbent = trick.length ? winningPlay(trick, trump) : null;
  const partnerWinning = incumbent !== null && isAlly(incumbent.seat);
  // Rank each option once. Following a trick only requires comparing with the
  // current winner; the earlier plays cannot become winners again.
  let best = options[0],
    bestPriority = -Infinity,
    bestPoints = -Infinity,
    bestCost = Infinity;
  for (const cards of options) {
    const priority = incumbent
      ? Number(
          partnerWinning ||
            beats(cards, incumbent.cards, trick[0].cards, trump),
        )
      : cards.length;
    const pointValue = incumbent
      ? points(cards) * (partnerWinning ? 1 : -1)
      : 0;
    const cost = cards.reduce(
      (n, c) =>
        n + strength(c, trump) + (effectiveSuit(c, trump) === "T" ? 18 : 0),
      0,
    );
    const improvement =
      priority - bestPriority || pointValue - bestPoints || bestCost - cost;
    if (improvement > 0) {
      best = cards;
      bestPriority = priority;
      bestPoints = pointValue;
      bestCost = cost;
    }
  }
  return best;
}
export function shuffledDeck(random = Math.random, decks = 2) {
  const deck = Array.from({ length: 54 * decks }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}
