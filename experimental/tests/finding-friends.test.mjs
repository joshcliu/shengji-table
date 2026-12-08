import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceDeal, applyAction, beats, bidOptions, canCompletePlay, candidatePlays,
  face, newGame, points, shape, shuffledDeck, sideOf, validateFollow,
} from "../../lib/game/engine.ts";
import { friendCount, tableSize } from "../../lib/game/friends.ts";
import { createRoom, createSharedTable, fillBotSeats, FRIENDS_TABLE_CODE, updateRoom, tableBotAction, viewRoom } from "../lib/game/room.ts";
import { humanRound, roundArchive } from "../lib/game/human-dataset.ts";

const trump = { suit: "H", rank: 2 };
const triple = f => [2 * f, 2 * f + 1, 108 + f];
function random(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

for (const [players, decks, hand, bottom, calls] of [[3,2,34,6,0],[4,2,25,8,1],[5,3,31,7,1],[6,3,26,6,2]]) {
  test(`${players}-player Finding Friends deals, scores and rotates the dealer`, () => {
    assert.equal(friendCount(players), calls);
    assert.deepEqual(tableSize(players), {decks, hand, bottom, target: 40 * decks});
    for (let seed = 0; seed < 12; seed++) {
      const room = createRoom("FRIENDS8", "First", "host");
      room.solo = true;
      updateRoom(room, "host", {type:"configure-game", mode:"friends", players});
      const deck = shuffledDeck(random(seed), decks);
      const g = room.game = newGame(deck, 0, Array(players).fill(2), 1, 0, players);
      assert.equal(new Set(deck).size, decks * 54);
      assert.equal(points(deck), decks * 100);
      assert.equal(g.kitty.length, bottom);
      advanceDeal(g, 2000);
      assert.deepEqual(g.hands.map(h=>h.length),Array(players).fill(1));
      advanceDeal(g, hand * 2000);
      assert.deepEqual(g.hands.map(h=>h.length),Array(players).fill(hand));
      advanceDeal(g, hand * 2000 + 10000);
      let now = 100_000;
      const bury = tableBotAction(g, "heuristic");
      assert.equal(bury.calls.length, calls);
      const wrongCalls = calls ? [] : [{ face: 5, occurrence: 1 }];
      assert.throws(()=>applyAction(g,g.turn,{...bury,calls:wrongCalls},now), /friend calls/);
      // Exercise both the bot's empty list and the human button's card-only request.
      if (calls === 0 && seed % 2 === 0) delete bury.calls;
      if (players === 6) assert.throws(()=>applyAction(g,g.turn,{...bury,calls:[bury.calls[0],bury.calls[0]]},now), /friend calls/);
      applyAction(g,g.turn,bury,now);
      assert.equal(viewRoom(room,"spectator",0,now).game.hand.length,0);
      assert.equal(viewRoom(room,"spectator",0,now).game.kitty.length,0);
      for (let moves=0;g.phase==="play";moves++) {
        assert(moves < hand * players);
        applyAction(g, g.turn, tableBotAction(g, "heuristic"), ++now);
      }
      assert.equal(g.phase,"complete");
      if (calls === 0) {
        assert.deepEqual(g.friends.calls, []);
        g.hands.forEach((_, seat) => assert.equal(sideOf(g, seat), Number(seat !== g.dealer)));
      }
      assert(g.tricks.every(t=>t.plays.length===players));
      const played=g.tricks.flatMap(t=>t.plays.flatMap(p=>p.cards));
      assert.deepEqual([...played,...g.kitty].sort((a,b)=>a-b),[...deck].sort((a,b)=>a-b));
      const sums=[0,0];
      g.tricks.forEach(t=>sums[sideOf(g,t.winner)]+=t.points);
      assert.deepEqual(g.points,sums);
      assert.equal(g.result.winner,Number(sums[1]+g.result.kittyBonus>=40*decks));
      assert.equal(sideOf(g,g.result.nextDealer),g.result.winner);
      const log=humanRound(roundArchive(room,g,"completed"),"r",now);
      assert.deepEqual(log.levelsAtStart,Array(players).fill(2));
      updateRoom(room,"host",{type:"start"},++now);
      assert.equal(room.game.dealer,g.result.nextDealer);
      assert.deepEqual(room.game.levels,g.levels);
      assert.equal(room.game.trump.rank,g.levels[room.game.dealer]);
      assert.deepEqual(room.game.friends.calls,[]);
    }
  });
}

test("actual occurrence reveals the player and moves past points to the dealer's team mid-trick", () => {
  const g = newGame(shuffledDeck(random(2),3),0,Array(6).fill(2),1,0,6);
  g.phase="play"; g.trump=trump;g.turn=4;
  g.friends.calls=[{face:5,occurrence:2,seen:0,seat:null},{face:8,occurrence:1,seen:0,seat:null}];
  g.friends.captured[4]=35;g.points=[0,35];g.hands[4]=triple(5);
  applyAction(g,4,{type:"play",cards:triple(5).slice(1)},1000);
  assert.deepEqual(g.friends.calls.map(c=>c.seat),[4,null]);
  assert.deepEqual(g.points,[35,0]);
  g.turn=0;g.trick=[];g.hands[0]=[16];
  applyAction(g,0,{type:"play",cards:[16]},1100);
  assert.deepEqual(g.friends.calls.map(c=>c.seat),[4,0]);
  assert.equal(sideOf(g,2),1);
});

test("three physical copies support declarations, triples, tractors and partial follow selection", () => {
  const low=triple(5), high=triple(6);
  assert.deepEqual(low.map(face),[5,5,5]);
  assert.equal(shape(low,trump),"triple");
  assert.equal(shape([...low,...high],trump),"triple-tractor");
  assert(beats(high, low, low, trump));
  const hand=[...high, ...triple(8).slice(0,2), 22];
  assert.throws(()=>validateFollow(hand,[...hand.slice(3,5),22],low,trump),/triples/);
  assert(!canCompletePlay(hand,[22],low,trump));
  assert(canCompletePlay(hand,[high[2]],low,trump));
  assert(canCompletePlay(high,[high[1],high[2]],low.slice(0,2),trump));
  assert(candidatePlays(hand,[{seat:0,cards:low}],trump).some(p=>p.length===3 && p.every(c=>high.includes(c))));
  assert(bidOptions(triple(0),trump,null,1).some(p=>p.length===3));
});

test("resizing preserves all humans, requires the leader and never changes an active game", () => {
  const r=createRoom("FRIENDS8","Leader","leader");
  updateRoom(r,"leader",{type:"configure-game",mode:"friends",players:6});
  updateRoom(r,"a",{type:"join",name:"A",seat:5});
  updateRoom(r,"b",{type:"join",name:"B",seat:4});
  assert.throws(()=>updateRoom(r,"a",{type:"configure-game",mode:"friends",players:3}),/leader/);
  updateRoom(r,"leader",{type:"configure-game",mode:"friends",players:3});
  assert.deepEqual(new Set(r.seats.map(p=>p.key)),new Set(["a","b","leader"]));
  assert.throws(()=>updateRoom(r,"c",{type:"join",name:"C"}),/taken/);
  for(const player of r.seats)updateRoom(r,player.key,{type:"ready",ready:true});
  updateRoom(r,"leader",{type:"start"});
  assert.throws(()=>updateRoom(r,"leader",{type:"configure-game",mode:"classic",players:4}),/lobby/);
  updateRoom(r,"leader",{type:"reset"});
  updateRoom(r,"leader",{type:"configure-game",mode:"classic",players:4});
  assert.equal(r.seats.length,4);
  assert.equal(viewRoom(r,"leader",1).botStyle,"v2");
});

test("the leader adds bot seats and removes a specific bot without evicting humans", () => {
  const room = createSharedTable(FRIENDS_TABLE_CODE, "friends");
  const act = (key, action) => updateRoom(room, key, action);
  assert.equal(room.seats.length, 3);
  act("host", {type: "join", name: "Host", seat: 2});
  act("guest", {type: "join", name: "Guest", seat: 1});
  assert.throws(() => act("guest", {type: "add-seat"}), /leader/);
  assert.throws(() => act("host", {type: "remove-seat", seat: 0}), /three seats/);
  act("host", {type: "ready", ready: true});
  for (let count = 4; count <= 6; count++) {
    act("host", {type: "add-seat"});
    assert.equal(room.seats.length, count);
    assert.equal(room.seats.at(-1).kind, "heuristic");
    assert(viewRoom(room, "host", 0).seats.at(-1).ready);
  }
  assert.equal(room.seats[2].ready, false);
  assert.throws(() => act("host", {type: "add-seat"}), /six seats/);
  assert.throws(() => act("host", {type: "remove-seat", seat: 1}), /bot seat/);
  assert.throws(() => act("guest", {type: "remove-seat", seat: 0}), /leader/);
  const names = room.seats.map(p => p.name);
  act("host", {type: "switch-seat", seat: 1});
  act("host", {type: "remove-seat", seat: 0});
  assert.deepEqual(room.seats.map(p => p.name), names.slice(1));
  assert(viewRoom(room, "host", 0).host);
  assert.equal(viewRoom(room, "guest", 0).you, 0);
  assert.equal(room.seatSwaps.length, 0);
  act("host", {type: "add-seat"});
  assert.equal(new Set(room.seats.map(p => p.name)).size, 6);
});

test("joins take bots, departures restore bots, and the board size survives a game and reset", () => {
  const room = createSharedTable(FRIENDS_TABLE_CODE, "friends");
  // Persisted pre-update rooms may still contain this field.
  room.autoSize = true;
  fillBotSeats(room);
  const act = (key, action) => updateRoom(room, key, action);
  for (const key of ["host", "a", "b"]) act(key, {type: "join", name: key});
  assert.equal(viewRoom(room, "", 0).canAddSeatAndJoin, true);
  assert.throws(() => act("c", {type: "join", name: "C"}), /taken/);
  act("host", {type: "add-seat"});
  act("c", {type: "join", name: "C", seat: 3});
  act("c", {type: "leave"});
  assert.equal(room.seats.length, 4);
  assert.equal(room.seats[3].kind, "heuristic");
  for (const key of ["host", "a", "b"]) act(key, {type: "ready", ready: true});
  act("host", {type: "start"});
  for (const type of ["add-seat", "remove-seat"])
    assert.throws(() => act("host", {type, seat: 3}), /lobby/);
  act("late", {type: "join", name: "Late", seat: 3});
  assert.equal(room.game.hands.length, 4);
  act("late", {type: "leave"});
  act("host", {type: "reset"});
  assert.equal(room.seats.length, 4);
  assert.equal(room.seats[3].kind, "heuristic");
});

test("classic boards keep four seats and fixed partnerships", () => {
  const room = createSharedTable();
  updateRoom(room, "host", {type: "join", name: "Host"});
  for (const type of ["add-seat", "remove-seat"])
    assert.throws(() => updateRoom(room, "host", {type, seat: 0}), /Finding Friends/);
  assert.throws(() => updateRoom(room, "host", {type: "configure-game", mode: "friends", players: 6}), /other board/);
  assert.equal(room.seats.length, 4);
});

test("a visitor can add and claim a seat only in a full Finding Friends lobby below six", () => {
  const room = createSharedTable(FRIENDS_TABLE_CODE, "friends");
  const join = (key, options = {}) => updateRoom(room, key, {type: "join", name: key, ...options});
  const expand = {addSeatIfFull: true};
  for (const key of ["leader", "a", "b"]) join(key, expand);
  assert.equal(room.seats.length, 3);
  const original = room.seats.map(s => s.key);
  for (const key of original) updateRoom(room, key, {type: "ready", ready: true});
  for (const key of ["fourth", "fifth", "sixth"]) {
    const index = room.seats.length;
    assert.equal(viewRoom(room, key, 0).canAddSeatAndJoin, true);
    assert.throws(() => join(key, {...expand, name:"   "}), /name/);
    assert.equal(room.seats.length, index);
    join(key, expand);
    join(key, expand);
    assert.equal(room.seats.length, index + 1);
    assert.equal(viewRoom(room, key, 0).you, index);
    assert.equal(viewRoom(room, key, 0).canAddSeatAndJoin, false);
  }
  assert.deepEqual(room.seats.slice(0,3).map(s => s.key), original);
  assert.equal(room.hostKey, "leader");
  assert(room.seats.every(s => !s.ready));
  assert.equal(viewRoom(room, "extra", 0).canJoin, false);
  assert.throws(() => join("extra", expand), /taken/);
  updateRoom(room, "fourth", {type: "leave"});
  join("replacement", expand);
  assert.equal(viewRoom(room, "replacement", 0).you, 3);
});

test("self-service seating preserves classic, solo, and in-progress hand counts", () => {
  for (const mode of ["classic", "friends"]) {
    const room = createSharedTable(mode === "friends" ? FRIENDS_TABLE_CODE : undefined, mode);
    for (let n = 0; n < room.seats.length; n++) updateRoom(room, String(n), {type: "join", name: "P"+n, seat: n});
    if (mode === "friends") {
      for (const s of room.seats) updateRoom(room, s.key, {type:"ready", ready:true});
      updateRoom(room, "0", {type:"start"});
    }
    assert.equal(viewRoom(room, "guest", 0).canAddSeatAndJoin, false);
    assert.throws(() => updateRoom(room, "guest", {type:"join", name:"Guest", addSeatIfFull:true}), /taken/);
    assert.equal(room.seats.length, mode === "classic" ? 4 : 3);
  }
  const solo = {...createSharedTable(FRIENDS_TABLE_CODE, "friends"), solo:true};
  assert.throws(() => updateRoom(solo, "guest", {type:"join", name:"Guest", addSeatIfFull:true}), /personal/);
});
