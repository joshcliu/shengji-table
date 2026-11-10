# Shengji Table

A hosted four-player Shengji game for humans and bots, designed as the shared gameplay foundation for Joshua Liu and Jiarui Peng's 9.66 project.

## Run locally

Requires Node 22.13+ (Node 22.16+ for the test command).

```sh
npm ci
npm run build
npm run db:local
npm run dev -- --port 5178
```

Open the URL printed by the dev server. Create a table, copy its room link, and have other players join. The host can add heuristic or random bots to empty seats and deal when all four seats are occupied. The one-click practice option fills three bot seats.

Read [RULES.md](RULES.md) before playing. This is a full-deck variant, with turn-based post-deal declarations and pair-priority following. Regional rule choices are documented rather than left implicit.

## Structure

- `lib/game/engine.ts`: deterministic cards, declarations, follow validation, tricks, scoring, levels, and bot policy. No UI or database dependency.
- `lib/game/room.ts`: seats, host permissions, state transitions, redacted player/spectator projections, replay export.
- `lib/rooms-server.ts` and `app/api/rooms/`: D1 persistence and optimistic concurrency. Every mutation includes the last observed version; conflicting moves return 409.
- `app/page.tsx`, `app/globals.css`: responsive React card table, lobby, room links, reconnect, turn controls, trick history, and downloads.
- `db/schema.ts`, `drizzle/`: rooms and completed-round archives.
- `tests/`: rule fixtures, 150 seeded playouts, permissions and information-boundary tests, and multi-client API integration.

## Verification

```sh
npm test
npm run typecheck
npm run build
SHENGJI_TEST_URL=http://127.0.0.1:5178 npm run test:api
```

`test:api` creates a disposable local table with four independent seat keys, plays a whole round, and verifies conflicts, hidden hands, archival, and next-round play. Do not point it at a real player room.

## Multiplayer and persistence

Room links identify tables; 256-bit browser-held capability keys claim player seats. Keys are not sent in URLs, stored in exports, or included in other players' views. Refreshing on the same browser restores its seat. Clearing browser storage loses that capability. Players can spectate by room code; live hidden hands and the bottom are redacted server-side. Only seated players can export completed rounds.

Room updates poll about once per second. Bot turns advance while a seated client is connected. A disconnected human keeps their seat and the game waits for their return. There is no host takeover of another human's hand. Autoplay controls only the user's own seat.

D1 persists active rooms and completed rounds. The Export games button downloads all completed rounds for that room as JSON, with initial hands, original/final bottom, declaration history, timestamped actions, scores, and the exact rules version. No Bayesian inference or LLM calls are implemented yet.

The heuristic bot uses only its own hand and public game state. The random bot samples a constructed set of legal candidates, **not uniformly from every legal action**. Both are starter opponents; neither is a research-strength solver. Suggestions and autoplay currently remain available, so these casual games should not yet be treated as a controlled human experiment. Experiment mode should disable assistance and assign conditions explicitly.

## Hosting

The app uses React/Vinext, a Cloudflare Worker, and D1 through Sites. `.openai/hosting.json` identifies the hosted project and DB binding. Sites builds and provisions hosted migrations. Local migrations use a separate database under ignored `.wrangler/` state. The repository is portable source; a standalone Cloudflare deployment would need its own resource configuration.

The initial Site is owner-private. Its hosting audience must be shared before friends on other accounts can open hosted room links. Room permissions still apply after sharing. No external players have been invited automatically.

## Next experiments

1. Review the chosen rule profile with experienced players and add fixtures for their edge cases.
2. Add an unassisted experiment mode with explicit player consent and condition metadata.
3. Build constraint inference against replayed public observations; never hand initial hidden deals to agents.
4. Add a bot-provider interface for Python inference and LLM selection, then compare on matched deals.

AI assistance was used to implement this initial application and tests. Project authors should review the engine and document their use as required by the course. This README is engineering documentation, not a submitted project writeup.
