import { RELEASE_ID, RELEASE_HEADER } from "./release";
import { env } from "cloudflare:workers";
import {
  createRoom,
  createSharedTable,
  fillBotSeats,
  SHARED_TABLE_CODE,
  CLASSIC_TABLE_CODE,
  FRIENDS_TABLE_CODE,
  updateRoom,
  viewRoom,
  exportRound,
  researchLineup,
  seatFor,
  type Room,
  type RoomAction,
  type Presence,
  isDisconnected,
  DISCONNECT_AFTER_MS,
} from "./game/room";
import {
  participantId,
  roundArchive,
  hadHuman,
  humanRound,
} from "./game/human-dataset";
function db() {
  if (!env.DB) throw new Error("Game database unavailable.");
  return env.DB;
}
// Heartbeats live outside the versioned game state so polling never conflicts with a move.
async function observePresence(
  room: Room,
  key: string,
  now: number,
): Promise<Presence> {
  const humanKeys = room.seats.flatMap((s) =>
    s?.kind === "human" && s.key ? [s.key] : [],
  );
  if (!humanKeys.length) return {};
  const statements = [
    db()
      .prepare(
        `INSERT OR IGNORE INTO player_presence (room_code,player_key,last_seen) VALUES ${humanKeys.map(() => "(?,?,?)").join(",")}`,
      )
      .bind(...humanKeys.flatMap((k) => [room.code, k, now])),
  ];
  if (humanKeys.includes(key))
    statements.push(
      db()
        .prepare(
          "UPDATE player_presence SET last_seen=? WHERE room_code=? AND player_key=? AND last_seen<=?",
        )
        .bind(now, room.code, key, now - 2000),
    );
  statements.push(
    db()
      .prepare(
        `SELECT player_key,last_seen FROM player_presence WHERE room_code=? AND player_key IN (${humanKeys.map(() => "?").join(",")})`,
      )
      .bind(room.code, ...humanKeys),
  );
  const result = await db().batch<{ player_key: string; last_seen: number }>(
    statements,
  );
  return Object.fromEntries(
    result.at(-1)!.results.map((row) => [row.player_key, row.last_seen]),
  );
}
export function response(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", [RELEASE_HEADER]: RELEASE_ID },
  });
}
export function keyOf(request: Request) {
  const key = request.headers.get("X-Seat-Key") || "";
  if (!/^[a-f0-9]{64}$/.test(key))
    throw new Error("Your seat session is missing. Refresh the page.");
  return key;
}
export async function bodyOf(request: Request) {
  if (Number(request.headers.get("content-length") || 0) > 8192)
    throw new Error("Request too large.");
  const text = await request.text();
  if (text.length > 8192) throw new Error("Request too large.");
  return JSON.parse(text);
}
export function checkOrigin(request: Request) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin)
    throw new Error("Cross-site action rejected.");
}
export async function create(request: Request) {
  checkOrigin(request);
  const key = keyOf(request),
    { name } = await bodyOf(request);
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code = [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
  const room = createRoom(code, name, key);
  await db()
    .prepare(
      "INSERT INTO rooms (code,state,version,updated_at) VALUES (?,?,0,?)",
    )
    .bind(code, JSON.stringify(room), Date.now())
    .run();
  const now = Date.now(),
    presence = await observePresence(room, key, now);
  return response(viewRoom(room, key, 0, now, presence), 201);
}
// Only /api/solo can select this target. The public room-code route takes strings.
export const SOLO_TABLE = Symbol("solo");
export const PUBLIC_CLASSIC = Symbol("public classic");
export const PUBLIC_FRIENDS = Symbol("public friends");
type TableTarget = string | typeof SOLO_TABLE | typeof PUBLIC_CLASSIC | typeof PUBLIC_FRIENDS;
type RoomRow = { state: string; version: number };
async function read(request: Request, target: TableTarget) {
  let code: string;
  let row: RoomRow | null = null;
  const publicBoard = target === PUBLIC_CLASSIC || target === PUBLIC_FRIENDS;
  if (publicBoard) {
    // Keep the original shared row (including its seats and archives) on the board
    // matching its saved rules. Only the other board needs a new room.
    const mode = target === PUBLIC_FRIENDS ? "friends" : "classic";
    const resolved = await db().prepare(
      `SELECT board.code, r.state, r.version FROM
       (SELECT CASE WHEN COALESCE((SELECT json_extract(state, '$.mode') FROM rooms WHERE code=?), 'classic')=?
                    THEN ? ELSE ? END AS code) AS board
       LEFT JOIN rooms r ON r.code=board.code`
    ).bind(SHARED_TABLE_CODE, mode, SHARED_TABLE_CODE, mode === "friends" ? FRIENDS_TABLE_CODE : CLASSIC_TABLE_CODE)
     .first<{ code: string; state: string | null; version: number | null }>();
    if (!resolved) throw new Error("Game database unavailable.");
    code = resolved.code;
    if (resolved.state !== null && resolved.version !== null)
      row = {state: resolved.state, version: resolved.version};
  } else if (target === SOLO_TABLE) {
    const digest = await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode("shengji-solo:" + keyOf(request)),
    );
    code = "solo-" + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  } else if (/^[A-Z2-9]{8}$/.test(target)) {
    code = target;
  } else {
    throw new Error("Enter an eight-character room code.");
  }
  if (!publicBoard) row = await db()
    .prepare("SELECT state,version FROM rooms WHERE code = ?")
    .bind(code)
    .first<RoomRow>();
  if (!row && (publicBoard || code === SHARED_TABLE_CODE || target === SOLO_TABLE)) {
    // A fixed primary key plus INSERT OR IGNORE makes simultaneous first visits safe.
    const table = target === SOLO_TABLE
      ? { ...createRoom(code, "You", keyOf(request)), solo: true }
      : createSharedTable(code, target === PUBLIC_FRIENDS ? "friends" : "classic");
    await db()
      .prepare(
        "INSERT OR IGNORE INTO rooms (code,state,version,updated_at) VALUES (?,?,0,?)",
      )
      .bind(code, JSON.stringify(table), Date.now())
      .run();
    row = await db()
      .prepare("SELECT state,version FROM rooms WHERE code = ?")
      .bind(code)
      .first<RoomRow>();
  }
  if (!row) throw new Error("Table not found. Check the room code.");
  return {
    room: fillBotSeats(JSON.parse(row.state) as Room),
    version: row.version,
  };
}
export async function get(request: Request, target: TableTarget) {
  const { room, version } = await read(request, target);
  const code = room.code;
  const key = request.headers.get("X-Seat-Key") || "";
  const query = new URL(request.url).searchParams;
  if (query.get("export") === "human") {
    if (seatFor(room, key) < 0)
      throw new Error("Only seated players can export games.");
    const cursor = query.get("after") ?? "";
    const page = await db()
      .prepare(
        "SELECT id,payload,completed_at FROM rounds WHERE room_code=? AND id>? ORDER BY id LIMIT 25",
      )
      .bind(code, cursor)
      .all<{ id: string; payload: string; completed_at: number }>();
    const rows = page.results.slice(0, 24);
    return response({
      format: "shengji-human-games",
      version: 1,
      rounds: rows
        .map((row) =>
          humanRound(JSON.parse(row.payload), row.id, row.completed_at),
        )
        .filter(Boolean),
      nextCursor: page.results.length > 24 ? rows[rows.length - 1].id : null,
    });
  }
  if (query.get("export") === "all") {
    if (seatFor(room, key) < 0)
      throw new Error("Only seated players can export games.");
    const rows = await db()
      .prepare(
        "SELECT payload FROM rounds WHERE room_code=? AND json_extract(payload, '$.status') IS NOT 'reset' ORDER BY completed_at",
      )
      .bind(code)
      .all<{ payload: string }>();
    return response({
      format: "shengji-table-archive",
      version: 1,
      rounds: rows.results.map((r) => JSON.parse(r.payload)),
    });
  }
  if (new URL(request.url).searchParams.get("export") === "1")
    return response(exportRound(room, key));
  const now = Date.now(),
    presence = await observePresence(room, key, now);
  return response(viewRoom(room, key, version, now, presence));
}
export async function post(request: Request, target: TableTarget) {
  checkOrigin(request);
  const key = keyOf(request),
    body = await bodyOf(request),
    { room, version } = await read(request, target);
  const code = room.code;
  if (body.version !== version)
    return response({ error: "Table updated. Please try again." }, 409);
  const now = Date.now(),
    presence = await observePresence(room, key, now);
  // Any committed action can hand leadership off. Retry if someone came back
  // after the presence snapshot used to pick the next leader.
  const offlineKeys = room.seats.flatMap((s) =>
    s?.key && isDisconnected(s, presence, now) ? [s.key] : [],
  );
  const before = JSON.stringify(room);
  // Backfill the currently observed lineup in a game already underway at deployment.
  // Do not infer who controlled earlier moves from today's seats.
  await Promise.all(
    room.seats.map(async (p) => {
      if (p?.kind === "human" && p.key && !p.participant)
        p.participant = await participantId(code, p.key);
    }),
  );
  if (
    room.game &&
    room.game.phase !== "complete" &&
    room.game.events.findLast((e) => e.release)?.release !== RELEASE_ID
  )
    room.game.events.push({
      type: "lineup",
      at: now,
      lineup: researchLineup(room),
      release: RELEASE_ID,
    });
  const oldGame = room.game;
  const previousPhase = oldGame?.phase;
  // Reset can release occupied seats. Capture their identities before it runs.
  let archive: ReturnType<typeof roundArchive> | undefined;
  if (
    oldGame &&
    previousPhase !== "complete" &&
    (body.type === "reset" || body.type === "restart")
  ) {
    const ended = roundArchive(room, oldGame, "reset");
    if (hadHuman(ended)) archive = ended;
  }
  updateRoom(room, key, body as RoomAction, now, presence);
  if (body.type === "join") {
    const p = room.seats[seatFor(room, key)];
    if (p?.kind === "human" && !p.participant) {
      p.participant = await participantId(code, key);
      const last = room.game?.events.at(-1);
      if (last?.type === "seat-change" && last.at === now)
        last.lineup = researchLineup(room);
    }
  }
  if (room.game && room.game !== oldGame)
    room.game.events[0].release = RELEASE_ID;
  const after = JSON.stringify(room);
  if (before === after)
    return response(viewRoom(room, key, version, now, presence));
  const update = db()
    .prepare(
      "UPDATE rooms SET state=?, version=version+1, updated_at=? WHERE code=? AND version=?" +
        (offlineKeys.length
          ? ` AND NOT EXISTS (SELECT 1 FROM player_presence WHERE room_code=? AND player_key IN (${offlineKeys.map(() => "?").join(",")}) AND last_seen>?)`
          : ""),
    )
    .bind(
      after,
      now,
      code,
      version,
      ...(offlineKeys.length
        ? [code, ...offlineKeys, now - DISCONNECT_AFTER_MS]
        : []),
    );
  const statements = [update];
  if (room.game?.phase === "complete" && previousPhase !== "complete")
    archive = roundArchive(room, room.game, "completed");
  if (archive)
    statements.push(
      db()
        .prepare(
          "INSERT OR IGNORE INTO rounds (id,room_code,payload,completed_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM rooms WHERE code=? AND version=? AND state=?)",
        )
        .bind(
          code + "-" + archive.game.events[0].at,
          code,
          JSON.stringify(archive),
          now,
          code,
          version + 1,
          after,
        ),
    );
  const [result] = await db().batch(statements);
  if (result.meta.changes !== 1)
    return response({ error: "Table updated. Please try again." }, 409);
  return response(viewRoom(room, key, version + 1, now, presence));
}
export function failure(error: unknown) {
  return response(
    {
      error: error instanceof Error ? error.message : "Unable to update table.",
    },
    400,
  );
}
