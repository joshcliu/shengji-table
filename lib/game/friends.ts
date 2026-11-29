export type FriendChoice = { face: number; occurrence: number };
export type FriendCall = FriendChoice & { seen: number; seat: number | null };
export type FriendsRound = { calls: FriendCall[]; captured: number[] };

export function tableSize(players: number) {
  if (!Number.isInteger(players) || players < 3 || players > 6)
    throw new Error("Choose 3 to 6 players.");
  const decks = Math.ceil(players / 2);
  const hand = Math.ceil((54 * decks - 8) / players);
  return { decks, hand, bottom: 54 * decks - players * hand, target: 40 * decks };
}

export function friendCount(players: number) {
  return Math.floor(players / 2) - 1;
}

export function defending(friends: FriendsRound, dealer: number, seat: number) {
  return seat === dealer || friends.calls.some((call) => call.seat === seat);
}

export function recordFriendCards(friends: FriendsRound, seat: number, faces: number[]) {
  for (const call of friends.calls) {
    if (call.seat !== null) continue;
    call.seen += faces.filter((face) => face === call.face).length;
    if (call.seen >= call.occurrence) call.seat = seat;
  }
}
