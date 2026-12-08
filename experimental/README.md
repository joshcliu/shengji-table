# Experimental table and bots

The full multiplayer game, alternative bot policies, and early pilot designs live here. The [paper results](../research/FINAL_RESULTS.md) and [shared rules engine](../lib/game/engine.ts) live at the repository root.

## Run the table locally

From this directory with Node.js 22.16 or later:

```sh
npm ci
npm run build
npm run db:local
npm run dev -- --port 5178
```

Open the URL printed by the server. The shared four-seat table is at `/`, Finding Friends at `/finding-friends`, personal games at `/solo`, and the seven-position move-choice pilot at `/pilot`. [Game rules](RULES.md) · [Hosting, storage and table operations](TABLE.md)

## Experiments

| Material | Contents |
| --- | --- |
| [Card-play search](research/SEARCH.md) | Search-budget sweeps, move selection, and trump-calling experiments |
| [Partnership bots](research/PARTNERSHIP.md) | V1 and V2 matchups, alternative bury policies, and held-out team comparisons |
| [Full-table benchmark results](research/results/final/full-table-policy-summary.csv) | Paired match outcomes by sampling budget. Regenerate with `python3 scripts/summarize-bot-matches.py`. |
| [Earlier probability questionnaire](research/PILOT.md) | Proposed 18-item task and scoring key. The paper used the [seven-position move-choice packet](../research/results/move-pilot.md). |
| [Original run records](original-run) | Historical verification outputs, logs, and checksums |

## Test locally

```sh
npm test
npm run typecheck
SHENGJI_TEST_URL=http://127.0.0.1:5178 npm run test:api
PILOT_TEST_URL=http://127.0.0.1:5178 node tests/pilot-api.test.mjs
```

Start a local table before running the API tests. The web package has its own lockfile. Its client, worker, and database migrations use this directory as their project root.
