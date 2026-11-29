import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceDeal, applyAction, beats, bidOptions, canCompletePlay, candidatePlays,
  face, newGame, points, shape, shuffledDeck, sideOf, validateFollow,
} from "../lib/game/engine.ts";
import { friendCount, tableSize } from "../lib/game/friends.ts";
import { createRoom, createSharedTable, fillBotSeats, SHARED_TABLE_CODE, FRIENDS_TABLE_CODE, updateRoom, tableBotAction, viewRoom } from "../lib/game/room.ts";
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

test("public boards keep their rules, and the friends lobby grows without displacing players", () => {
  const classic = createSharedTable();
  const friends = createSharedTable(FRIENDS_TABLE_CODE, "friends");
  const spectator = () => viewRoom(friends, "", 0);
  assert.equal(classic.seats.length, 4);
  assert.equal(friends.seats.length, 3);
  assert(friends.seats.every(p => p.kind === "heuristic"));
  for (let i = 0; i < 6; i++) {
    assert(spectator().canJoin);
    updateRoom(friends, "key" + i, {type: "join", name: "Player " + i, seat: i});
    assert.equal(friends.seats.length, Math.max(3, i + 1));
  }
  assert.equal(spectator().canJoin, false);
  assert.throws(() => updateRoom(friends, "extra", {type: "join", name: "Extra"}), /taken/);
  assert.throws(() => updateRoom(friends, "key0", {type: "configure-game", mode: "classic", players: 4}), /other board/);
  assert.equal(friends.seats.length, 6);
  updateRoom(classic, "key0", {type: "join", name: "Player 0"});
  assert.throws(() => updateRoom(classic, "key0", {type: "configure-game", mode: "friends", players: 6}), /other board/);
  updateRoom(friends, "key1", {type: "leave"});
  assert.deepEqual(friends.seats.map(p => p.key), ["key0", "key5", "key2", "key3", "key4"]);
  assert.equal(classic.seats.filter(p => p.kind === "human").length, 1);
});

test("automatic size locks at deal time, and a fixed lobby can switch back to automatic", () => {
  const room = createSharedTable(FRIENDS_TABLE_CODE, "friends");
  const act = (key, action) => updateRoom(room, key, action);
  act("host", {type: "join", name: "Host", seat: 0});
  act("host", {type: "configure-game", mode: "friends", players: 5});
  act("other", {type: "join", name: "Other", seat: 4});
  act("other", {type: "leave"});
  assert.equal(room.seats.length, 5);
  act("host", {type: "configure-game", mode: "friends", autoSize: true});
  assert.equal(room.seats.length, 3);
  for (const key of ["a", "b", "c"]) act(key, {type: "join", name: key});
  for (const key of ["host", "a", "b", "c"]) act(key, {type: "ready", ready: true});
  act("host", {type: "start"});
  assert.equal(viewRoom(room, "", 0).canJoin, false);
  act("a", {type: "leave"});
  assert.equal(room.seats.length, 4);
  assert.equal(viewRoom(room, "", 0).canJoin, true);
  act("late", {type: "join", name: "Late"});
  assert.equal(room.game.hands.length, 4);
  act("late", {type: "leave"});
  act("host", {type: "reset"});
  assert.equal(room.seats.length, 3);
  assert.deepEqual(new Set(room.seats.map(p => p.key)), new Set(["host", "b", "c"]));
});

test("an existing public friends board adopts automatic sizing without moving seats", () => {
  const room = createSharedTable(SHARED_TABLE_CODE, "friends");
  updateRoom(room, "host", {type: "join", name: "Host", seat: 2});
  updateRoom(room, "host", {type: "configure-game", mode: "friends", players: 5});
  delete room.autoSize;
  fillBotSeats(room);
  assert.equal(room.autoSize, true);
  assert.equal(room.seats.length, 5);
  assert.equal(viewRoom(room, "host", 0).you, 2);
});
