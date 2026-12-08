import { env } from "cloudflare:workers";
import { cardName } from "../../../../lib/game/engine";
import { participantId } from "@/lib/game/human-dataset";
import { optionFor, pilotPositions, studyVersion } from "@/lib/move-pilot";

export const dynamic = "force-dynamic";
function reply(data: object, status = 200) {
  return Response.json(data, {status, headers: {"Cache-Control": "private, no-store", Vary: "Authorization"}});
}

async function handle(request: Request, save: boolean) {
  const auth = request.headers.get("authorization") ?? "";
  if (!/^Bearer [0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(auth)) return reply({error: "session"}, 401);
  const origin = request.headers.get("origin");
  if (save && origin && origin !== new URL(request.url).origin) return reply({error: "origin"}, 403);
  // The participant page always uses the default study. A simulated run must
  // opt in on both its URL and its submission, and has independent progress.
  const study = new URL(request.url).searchParams.get("study") ?? studyVersion;
  if (study !== studyVersion && study !== studyVersion + "-sol") return reply({error: "study"}, 400);
  const id = await participantId(study, auth.slice(7));
  const db = env.DB;
  if (!db) return reply({error: "unavailable"}, 503);
  const progress = async () => {
    const {results} = await db.prepare("SELECT position FROM pilot_moves WHERE study=? AND participant=?")
      .bind(study, id).all<{position: string}>();
    const done = new Set(results.map(row => row.position));
    const next = pilotPositions.findIndex(p => !done.has(p.id));
    return next < 0 ? pilotPositions.length : next;
  };
  if (!save) return reply({next: await progress()});
  if (!request.headers.get("content-type")?.includes("application/json")) return reply({error: "format"}, 415);
  if (Number(request.headers.get("content-length")) > 1024) return reply({error: "size"}, 413);
  const raw = await request.text();
  if (raw.length > 1024) return reply({error: "size"}, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return reply({error: "format"}, 400); }
  if (body?.study !== study) return reply({error: "version"}, 400);
  const index = pilotPositions.findIndex(p => p.id === body.position);
  if (index < 0) return reply({error: "position"}, 400);
  const position = pilotPositions[index];
  const option = optionFor(position, body.cards);
  if (option < 0) return reply({error: "move"}, 400);
  const next = await progress();
  if (index > next) return reply({error: "order", next}, 409);
  if (index === next) {
    await db.prepare(
      "INSERT INTO pilot_moves(study, participant, position, option_index, cards, played_at) VALUES(?,?,?,?,?,?) ON CONFLICT(study,participant,position) DO NOTHING"
    ).bind(study, id, position.id, option, position.legalMoves[option].map(cardName).join(" "), Date.now()).run();
  }
  // A retry of the same action is idempotent. A competing tab sees the first
  // submission stand, even when both writes passed the initial progress check.
  const saved = await db.prepare("SELECT option_index FROM pilot_moves WHERE study=? AND participant=? AND position=?")
    .bind(study, id, position.id).first<{option_index: number}>();
  if (!saved) throw new Error("Missing pilot move after save");
  return saved.option_index === option ? reply({next: await progress()}) : reply({error: "already-played", next: await progress()}, 409);
}
async function respond(request: Request, save: boolean) {
  try { return await handle(request, save); }
  catch { return reply({error: "unavailable"}, 503); }
}
export const GET = (request: Request) => respond(request, false);
export const POST = (request: Request) => respond(request, true);
