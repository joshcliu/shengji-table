import { RELEASE_ID, RELEASE_HEADER } from "./release";
import { env } from "cloudflare:workers";
import {
  createRoom,
  createSharedTable,
  fillBotSeats,
  SHARED_TABLE_CODE,
  updateRoom,
  viewRoom,
  exportRound,
  seatFor,
  type Room,
  type RoomAction,
} from "./game/room";
function db() {
  if (!env.DB) throw new Error("Game database unavailable.");
  return env.DB;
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
  return response(viewRoom(room, key, 0), 201);
}
export async function read(code: string) {
  if (!/^[A-Z2-9]{8}$/.test(code))
    throw new Error("Enter an eight-character room code.");
  let row = await db()
    .prepare("SELECT state,version FROM rooms WHERE code = ?")
    .bind(code)
    .first<{ state: string; version: number }>();
  if (!row && code === SHARED_TABLE_CODE) {
    // A fixed primary key plus INSERT OR IGNORE makes simultaneous first visits safe.
    const table = createSharedTable();
    await db()
      .prepare(
        "INSERT OR IGNORE INTO rooms (code,state,version,updated_at) VALUES (?,?,0,?)",
      )
      .bind(code, JSON.stringify(table), Date.now())
      .run();
    row = await db()
      .prepare("SELECT state,version FROM rooms WHERE code = ?")
      .bind(code)
      .first<{ state: string; version: number }>();
  }
  if (!row) throw new Error("Table not found. Check the room code.");
  return {
    room: fillBotSeats(JSON.parse(row.state) as Room),
    version: row.version,
  };
}
export async function get(request: Request, code: string) {
  const { room, version } = await read(code);
  const key = request.headers.get("X-Seat-Key") || "";
  if (new URL(request.url).searchParams.get("export") === "all") {
    if (seatFor(room, key) < 0)
      throw new Error("Only seated players can export games.");
    const rows = await db()
      .prepare(
        "SELECT payload FROM rounds WHERE room_code=? ORDER BY completed_at",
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
  return response(viewRoom(room, key, version));
}
export async function post(request: Request, code: string) {
  checkOrigin(request);
  const key = keyOf(request),
    body = await bodyOf(request),
    { room, version } = await read(code);
  if (body.version !== version)
    return response({ error: "Table updated. Please try again." }, 409);
  const before = JSON.stringify(room);
  updateRoom(room, key, body as RoomAction);
  const after = JSON.stringify(room);
  if (before === after) return response(viewRoom(room, key, version));
  const update = db()
    .prepare(
      "UPDATE rooms SET state=?, version=version+1, updated_at=? WHERE code=? AND version=?",
    )
    .bind(after, Date.now(), code, version);
  const statements = [update];
  if (
    room.game?.phase === "complete" &&
    JSON.parse(before).game?.phase !== "complete"
  ) {
    statements.push(
      db()
        .prepare(
          "INSERT OR IGNORE INTO rounds (id,room_code,payload,completed_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM rooms WHERE code=? AND version=?)",
        )
        .bind(
          code + "-" + room.game.events[0].at,
          code,
          JSON.stringify(exportRound(room, key)),
          Date.now(),
          code,
          version + 1,
        ),
    );
  }
  const [result] = await db().batch(statements);
  if (result.meta.changes !== 1)
    return response({ error: "Table updated. Please try again." }, 409);
  return response(viewRoom(room, key, version + 1));
}
export function failure(error: unknown) {
  return response(
    {
      error: error instanceof Error ? error.message : "Unable to update table.",
    },
    400,
  );
}
