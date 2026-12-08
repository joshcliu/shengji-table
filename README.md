# Shengji Table

A hosted four-player Shengji game for humans and bots, designed as the shared gameplay foundation for Joshua Liu and Jiarui Peng's 9.66 project.

## 9.66 paper and data

For *Hidden Hand Inference in ShengJi (Tractor)*, the [research results index](research/FINAL_RESULTS.md) links the held-out simulations, seven-position human pilot, Qwen comparison, and paper figures. The [archived-game analysis](research/ARCHIVED_MOVE_MODELS.md) includes the 685 anonymized decisions from 35 rounds, the saved predictions, and commands to reproduce the paper’s counts.

## Run locally

Requires Node 22.13+ (Node 22.16+ for the test command).

```sh
npm ci
npm run build
npm run db:local
npm run dev -- --port 5178
```

Open the URL printed by the dev server. The header switches between three independent tables. **Shared table** at `/` is four-player Shengji with fixed partners. **Finding Friends** at `/finding-friends` is a second multiplayer board. It starts with three seats. Before dealing, the leader can click **Add seat** on the board to add a bot (up to six seats), or click the minus on a bot to remove its seat. When every seat is occupied by a person and the lobby has fewer than six seats, a visitor can click **Add seat and join** to take a new seat immediately. Players take over bots when they join. Once the deal starts, arrivals can take an available bot seat. **Solo play** opens `/solo`, a personal table with one human and three bots. Click **Start solo game**. The same browser profile can resume that game or play at the shared table in another tab. Each browser profile gets its own solo table without a room code or login. Bots fill all four seats by default. Enter a name and click **Join game** to replace a random bot, or choose a specific bot seat to sit opposite your partner. The first human to join becomes the **room leader**. Every human, including the leader, must click **Ready** before a new game; bots count as ready automatically. Ready status is shown beside each name, and **Not ready** withdraws readiness. Only the leader can start a game or the next round. A new game requires all humans to be ready and connected; subsequent rounds of the same game do not require another ready-up. Joining, leaving, or completing a seat switch clears all human readiness so everyone can confirm the new lineup. Starting consumes readiness. A reset or a new match after someone passes Ace requires fresh readiness. The leader can pass the role to another connected player using **Pass leadership**, including during a game. Up to four humans can join, including during a round; late arrivals inherit their bot’s current hand. Before starting, any seated player can click **Sit here** on a bot to move immediately. **Request swap** on another player sends an invitation; only that player can **Accept swap** or **Decline**, and the requester can **Cancel request**. Neither player moves until acceptance. Pending requests are cleared when either person moves to a bot or leaves, or when a game starts or is reset. Each player can be involved in one request at a time; two separate pairs can arrange swaps independently. Requests persist across refreshes, and contain no player session keys in client responses. Partners sit opposite; the waiting table names your current partner. Switching preserves both players’ identities and leadership, and is locked once a game exists. End the game to rearrange seats again. The room leader can switch bot styles before starting. Each name on the table shows that player’s team level in parentheses, for example Joshua (2) or Jiarui (K). Each player receives one card every two seconds for 50 seconds. Anyone can flip a valid declaration during the deal or the final ten-second calling window.

Read [RULES.md](RULES.md) before playing. This is a full-deck variant, with live declarations during a timed deal and pair-priority following. Regional rule choices are documented rather than left implicit.

## Structure

- `lib/game/engine.ts`: deterministic cards, declarations, follow validation, tricks, scoring, levels, and bot policy. No UI or database dependency.
- `lib/inference/`: exact frequency, suit-only, and suit-plus-pair hidden-hand models, with reduced-hand scenario generation. See [research/README.md](research/README.md) for assumptions, API, and evaluation. The [sampling and search experiments](research/SEARCH.md) include a full-rule card-play runner. Use `npm run research:play -- 966 46 256` to inspect a trick decision.
- `lib/game/room.ts`: seats, leader permissions, state transitions, redacted player/spectator projections, replay export.
- `lib/rooms-server.ts`, `app/api/table/`, and `app/api/rooms/`: D1 persistence and optimistic concurrency. Every mutation includes the last observed version; conflicting moves return 409.
- `components/shengji-table.tsx`, `app/globals.css`: responsive React shared table, reconnect, turn controls, trick history, and downloads.
- `db/schema.ts`, `drizzle/`: rooms and completed-round archives.
- `tests/`: rule fixtures, 150 seeded playouts, permissions and information-boundary tests, and multi-client API integration.

## Verification

```sh
npm test
npm run typecheck
npm run build
SHENGJI_TEST_URL=http://127.0.0.1:5178 npm run test:api
```

`test:api` reads the shared table, then creates disposable local tables with four independent seat keys, plays a whole round, and verifies conflicts, hidden hands, archival, and next-round play. It also waits through a real one-minute timeout and races two clients to verify that only one automatic move is committed. It refuses non-local URLs and preserves the shared preview table.

## Multiplayer and persistence

The root URL always loads the same persistent table through `/api/table`; 256-bit browser-held capability keys claim player seats. Keys are not sent in URLs, stored in exports, or included in other players' views. Refreshing on the same browser restores its seat. Clearing browser storage loses that capability. Visitors can spectate without taking a seat; live hidden hands and the bottom are redacted server-side. Seated players can download finished replays and a separate research dataset of human rounds.

Updates poll every half second. A server clock reveals one card per player every two seconds; extra clients cannot speed it up. Cards still in the deck never enter a client response. A valid call during the final window extends it to at least ten seconds; simultaneous calls are serialized by database version checks. The deal and bot turns advance while a seated client is connected; a reconnect catches the deal clock up. A human who misses heartbeats for 15 seconds is shown as disconnected; a bot covers their turns and their seat stays reserved. If the leader disconnects, the table picks a new leader uniformly from the connected human players. Reconnecting restores the former leader’s seat while the new leader keeps the role. Reconnecting in the same browser stops bot coverage. If it is their turn, they receive the full time allowance. Heartbeats are stored separately from game versions; bot commits are guarded against a concurrent reconnect. **Leave seat** works mid-round and immediately gives the same hand to a bot. When the leader leaves, the table chooses a connected human. If everyone is away, leadership resumes when a human returns to the table. The manual Autoplay checkbox controls only the user’s own seat. Human turns have server-enforced limits: **five minutes to bury the bottom** and **one minute per card play**. At expiry, any connected seated client can advance the timed-out seat with one legal heuristic move; the seat stays human and receives the full allowance on its next turn. Reloading does not reset the deadline. Taking over the active bot gives the new human the full allowance for that phase. The shared dealing/calling windows stay unchanged. If every client is closed, overdue turns are processed when a player returns. Timeout events are saved in completed-round logs. Join/leave events record controller changes in the game log.

**Reset game** is available to every seated player and asks for confirmation. It ends the current game, keeps connected players, replaces disconnected players with bots, and returns to **Start game** at level 2. It is also available on the waiting table. Completed archives remain available; an abandoned partial round is not counted as a completed game.

D1 persists active rooms and completed rounds. The Export games button downloads all completed rounds for that room as JSON, with initial hands, original/final bottom, declaration history, timestamped actions, scores, and the exact rules version. The separate **Export human games** download includes completed and reset human rounds. It uses player IDs and tags manual moves, hints, and automatic play when those details are available. Three offline hidden-hand inference models are implemented for the proposal's reduced-hand profile; run `npm run research:inference` to compare them by exact enumeration. Live V1 uses the full-round card-play sampler described in [the search experiments](research/SEARCH.md).

All three bot styles and autoplay flip a legal longest suit if it leads the runner-up by at least three cards. To open or reinforce their own call, they can also flip a longest suit (including a tie) at least five cards ahead of their shortest suit. They count printed suits, including level cards, and prefer a matching level pair when legal. Jokers have no printed suit, so bots skip no-trump calls. The heuristic bot uses only its own hand and public game state. New tables default to current V2, which scores legal card plays on 64 sampled deals. The room leader can choose **Heuristic**, **V1**, or **V2 · Partnership** under **Table controls → Table bots** in the lobby or between rounds. V2 adds partner-aware card play and a new bury policy. See [V2 results and human comparisons](research/PARTNERSHIP.md) for held-out matches and reproducible commands. The setting follows replacement bots and disconnected-seat coverage. Suggestions and autoplay currently remain available, so these casual games should not yet be treated as a controlled human experiment. Experiment mode should disable assistance and assign conditions explicitly.

Run `npm run research:pairs` for eight designed cases where pair constraints add information and three negative controls. [The comparison report](research/PAIR_COMPARISON.md) includes exact deal counts, probability examples, and expected Brier scores across every legal hidden deal under the uniform-deal reference assumption.

## Hosting

The app uses React/Vinext, a Cloudflare Worker, and D1 through Sites. `.openai/hosting.json` identifies the hosted project and DB binding. Sites builds and provisions hosted migrations. Local migrations use a separate database under ignored `.wrangler/` state. The repository is portable source; a standalone Cloudflare deployment would need its own resource configuration.

The hosted Site is public and supports anonymous play. Share its root URL. Historical room APIs and archives are retained for compatibility and isolated local testing; solo tables use a separate key-scoped endpoint and have their own games and exports.

During a trick, the strongest cards have a gold outline and one **Currently Winning** label. Player names remain at their seats, with a quieter **To play** / **Your turn** and countdown beneath the active player's details. This uses the engine's trick-winner rules, including trump, pairs, tractors, and ties. While the completed trick is still displayed, its winning cards are labeled **Won trick**; the next lead starts a fresh indicator. No hidden hands are needed to compute this display.

## Next experiments

1. Review the chosen rule profile with experienced players and add fixtures for their edge cases.
2. Add an unassisted experiment mode with explicit player consent and condition metadata.
3. Evaluate the full-rule card-play search on held-out deals and compare the effect of suit and pair evidence on move quality.
4. Add a bot-provider interface for Python inference and LLM selection, then compare on matched deals.

AI assistance was used to implement this initial application and tests. Project authors should review the engine and document their use as required by the course. This README is engineering documentation, not a submitted project writeup.

## Automatic site updates

Each production build embeds a unique release ID in both browser code and API response headers. Connected tabs check it during their normal table polling. A stable new release triggers an automatic page reload after any submitted move finishes, using a cache-busting URL. The browser seat key stays in localStorage and the game stays in D1. Selected cards, autoplay, name entry, and trick-history visibility are saved in sessionStorage and restored after reconnect; selections are restored only for the same seat, game, and phase, and only for cards still in the hand. Reload attempts have a 30-second cooldown to prevent rapid loops during a rollout. A sleeping or disconnected tab catches up when polling resumes. Tabs loaded before this feature was introduced need one initial refresh.

Verification: run `npm test` and `npm run typecheck`; to test an actual update locally, build with `SHENGJI_RELEASE_ID=local-update-a`, run the production preview, and select cards in an active game. Build again with `SHENGJI_RELEASE_ID=local-update-b` and restart the production preview, keeping `--live-reload=false`. Leave both browser tabs untouched. Confirm the open tab changes its `data-release` automatically and retains its seat, game, remaining hand, selection, and preferences. Never reset the production table for this check.

## Ending and restarting

Any seated player can use **Reset game** during a game or on the waiting table. Spectators cannot reset the table. Resetting returns to the waiting table at level 2, clears readiness, and keeps connected human seats and completed-round archives. Players whose last heartbeat is at least 15 seconds old are replaced with default bots; their old session no longer owns a seat, but they can join again normally. The same database guard used for bot turns prevents removing a player who reconnects before the reset commits. The legacy restart action also returns to this waiting table: it cannot bypass readiness or leader-only start. **Leave seat** explicitly releases the seat to a bot; losing the connection alone reserves the seat until the player reconnects or someone resets the table.

Presence uses the `player_presence` D1 table (migration `0002`). Heartbeats are refreshed by authenticated table polls and throttled to one timestamp write per two seconds. Bot coverage advances while another seated player is connected; when all clients are closed, there is no background game loop. `npm run test:presence` runs a real disconnect/reconnect/restart scenario on a disposable local table.
