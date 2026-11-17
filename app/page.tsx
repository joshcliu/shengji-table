"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  WifiOff,
  Download,
  Flag,
  HelpCircle,
  LoaderCircle,
  Plus,
  RotateCcw,
  X,
  Zap,
} from "lucide-react";
import {
  canCompletePlay,
  cardName,
  DEAL_INTERVAL_MS,
  effectiveSuit,
  face,
  FINAL_CALL_MS,
  rank,
  rankName,
  suit,
  SYMBOL,
  SUITS,
  winner,
} from "@/lib/game/engine";
import { RELEASE_ID, RELEASE_HEADER } from "@/lib/release";
import {
  RESUME_KEY,
  UPDATE_ATTEMPT_KEY,
  parseResume,
  resumeForView,
  canAutoUpdate,
  type UpdateResume,
} from "@/lib/client-updates";
import type { RoomView } from "@/lib/game/room";
const POS = ["south", "east", "north", "west"];
const SUIT_NAMES = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
function Card({
  card,
  selected = false,
  available,
  onClick,
  small = false,
  back = false,
}: {
  card?: number;
  selected?: boolean;
  available?: boolean;
  onClick?: () => void;
  small?: boolean;
  back?: boolean;
}) {
  if (back)
    return (
      <span
        className={`card card-back ${small ? "small" : ""}`}
        aria-hidden="true"
      >
        <span>升</span>
      </span>
    );
  const c = card!,
    s = suit(c),
    red = s === "H" || s === "D" || rank(c) === 16;
  const content = (
    <>
      <span className="card-corner">
        {rank(c) > 14 ? (rank(c) === 16 ? "大" : "小") : rankName(rank(c))}
        <i>{s ? SYMBOL[s] : "王"}</i>
      </span>
      <span className="card-pip">{s ? SYMBOL[s] : "♛"}</span>
      <span className="card-reverse">
        {rank(c) > 14 ? "王" : rankName(rank(c))}
      </span>
      {selected && (
        <span className="card-check">
          <Check size={12} />
        </span>
      )}
    </>
  );
  const cls = `card ${red ? "red" : ""} ${small ? "small" : ""} ${selected ? "selected" : ""} ${available ? "legal-card" : ""}`;
  return onClick ? (
    <button
      type="button"
      className={cls}
      aria-label={`${cardName(c)}${selected ? ", selected" : ""}`}
      aria-pressed={selected}
      disabled={available === false && !selected}
      onClick={onClick}
    >
      {content}
    </button>
  ) : (
    <span className={cls} aria-label={cardName(c)}>
      {content}
    </span>
  );
}
function MiniCards({ cards }: { cards: number[] }) {
  return (
    <div className="mini-cards">
      {cards.map((c) => (
        <Card key={c} card={c} small />
      ))}
    </div>
  );
}
function Rules({ close }: { close: () => void }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => previous?.focus();
  }, []);
  return (
    <div className="modal-backdrop" onClick={close}>
      <section
        ref={panel}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
          if (e.key === "Tab") {
            const items =
              panel.current?.querySelectorAll<HTMLButtonElement>("button");
            if (items?.length) {
              const first = items[0],
                last = items[items.length - 1];
              if (
                e.shiftKey &&
                (document.activeElement === first ||
                  document.activeElement === panel.current)
              ) {
                e.preventDefault();
                last.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
              }
            }
          }
        }}
        className="rules-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button className="icon close" onClick={close} aria-label="Close rules">
          <X size={20} />
        </button>
        <span className="eyebrow">THE TABLE RULES</span>
        <h2 id="rules-title">
          A familiar game.
          <br />
          One agreed set of rules.
        </h2>
        <p>
          Four players. Partners opposite. Two decks, including four jokers.
          Each player gets 25 cards; the dealer picks up and buries the
          eight-card bottom.
        </p>
        <dl>
          <dt>Declare trump</dt>
          <dd>
            Each player receives one card every {DEAL_INTERVAL_MS / 1000}{" "}
            seconds. Flip a valid declaration during the deal or the final{" "}
            {FINAL_CALL_MS / 1000}-second calling window. A level single is
            beaten by a level pair, then a small-joker pair, then a big-joker
            pair. Equal-strength bids cannot overcall. You may strengthen your
            own single with its matching pair. Each new call leaves at least{" "}
            {FINAL_CALL_MS / 1000} seconds to respond. With no calls, trump is
            selected from the bottom.
          </dd>
          <dt>Follow suit and pairs</dt>
          <dd>
            Level cards and jokers are always trumps, including in no-trump
            hands. Follow the effective suit as far as possible and supply as
            many pairs as the lead requires. This table uses pair-priority
            following: following tractors need not be consecutive, but only a
            matching consecutive tractor can win a tractor trick.
          </dd>
          <dt>Tractors and throws</dt>
          <dd>
            Consecutive identical pairs form tractors; the level rank is
            skipped. Equal off-suit level pairs are not consecutive. Mixed
            top-card throws are checked automatically against every other hand.
            A failed throw becomes its weakest beatable single or pair, without
            a points penalty.
          </dd>
          <dt>Points and levels</dt>
          <dd>
            Fives are 5 points; tens and kings are 10. Attackers need 80. If
            they win the final trick, bottom points are multiplied by twice the
            number of cards led. Defenders advance 3 / 2 / 1 levels at 0 / below
            40 / below 80 points. Attackers take over at 80 and advance one
            level per additional 40. First team past Ace wins.
          </dd>
          <dt>Play and reconnect</dt>
          <dd>
            Everyone with this link arrives at the same table. Bots fill every
            seat until a player joins and takes one over, even during a round.
            Before a game starts, use Sit here to switch with a bot immediately.
            Request swap invites another player to exchange seats; they must
            accept before either person moves. They can decline, or you can
            cancel the request. Partners sit opposite. End the game first if you
            want to rearrange an existing table. Refreshing on the same browser
            restores your seat. After about 15 seconds without a connection, a
            bot covers your turns while your seat stays reserved. Reconnecting
            gives you control again. Autoplay makes a legal move for your own
            seat; it never reveals another hand. Leaving returns your seat to a
            bot. The first human to join is the room leader. Only the leader can
            start games, and they can pass leadership to another connected
            player. If the leader disconnects, a random connected player becomes
            leader. Every human, including the leader, must click Ready before a
            new game. Between rounds of that game, the leader can start the next
            round without another ready-up. Bots are always ready. Seat changes
            clear everyone's ready status. Any seated player can reset the game,
            keeping connected players and saved rounds, replacing disconnected
            players with bots, and returning to the waiting table to ready up
            again at level 2. Reset also works on the waiting table. Each human
            gets five minutes to bury the bottom and one minute per card play.
            At expiry, the timer makes one legal move automatically. Each new
            turn receives its full time allowance.
          </dd>
          <dt>Saved games</dt>
          <dd>
            Moves, timestamps, declarations, deals, and bottom cards are saved
            with the table. Seated players can download completed rounds as
            JSON. Hidden cards are never included in live spectator views.
          </dd>
        </dl>
        <p className="muted">
          This is an initial research prototype. Review these house rules with
          your group before collecting evaluation data.
        </p>
        <button className="primary" onClick={close}>
          Back to the table <ArrowRight size={17} />
        </button>
      </section>
    </div>
  );
}
export default function Home() {
  const [room, setRoom] = useState<RoomView | null>(null),
    [name, setName] = useState(""),
    [selected, setSelected] = useState<number[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [rules, setRules] = useState(false),
    [resetPrompt, setResetPrompt] = useState(false),
    [leaderTarget, setLeaderTarget] = useState(""),
    [connected, setConnected] = useState(true),
    [showHistory, setShowHistory] = useState(false),
    [autoplay, setAutoplay] = useState(false),
    [serverRelease, setServerRelease] = useState(""),
    [updating, setUpdating] = useState(false);
  const key = useRef(""),
    roomRef = useRef<RoomView | null>(null),
    pending = useRef(false),
    lastVersion = useRef(-1),
    reloading = useRef(false),
    resume = useRef<UpdateResume | null>(null),
    lastUpdateAttempt = useRef(0),
    clientState = useRef({ selected, autoplay, name, showHistory });
  useEffect(() => {
    clientState.current = { selected, autoplay, name, showHistory };
  }, [selected, autoplay, name, showHistory]);
  const accept = useCallback((v: RoomView) => {
    if (reloading.current) return;
    if (roomRef.current?.code === v.code && v.version < lastVersion.current)
      return;
    const previous = roomRef.current;
    roomRef.current = v;
    setRoom(v);
    if (v.you < 0 || !v.game) setAutoplay(false);
    if (v.you < 0 || previous?.game?.id !== v.game?.id) setResetPrompt(false);
    if (!v.host) setLeaderTarget("");
    if (lastVersion.current !== v.version) {
      const wasCalling =
        previous?.game?.phase === "dealing" ||
        previous?.game?.phase === "calling";
      const stillCalling =
        v.game?.phase === "dealing" || v.game?.phase === "calling";
      if (
        (previous?.game?.phase !== v.game?.phase &&
          !(wasCalling && stillCalling)) ||
        previous?.game?.round !== v.game?.round ||
        (v.game?.phase === "play" &&
          (previous?.game?.turn !== v.game.turn ||
            previous?.game?.tricks.length !== v.game.tricks.length))
      )
        setSelected([]);
      else
        setSelected((cards) => cards.filter((c) => v.game?.hand.includes(c)));
      lastVersion.current = v.version;
    }
    if (resume.current) {
      const saved = resume.current;
      resume.current = null;
      const restored = resumeForView(saved, v);
      setSelected(restored.selected);
      setAutoplay(restored.autoplay);
      setName(saved.name);
      setShowHistory(saved.showHistory);
      try {
        sessionStorage.removeItem(RESUME_KEY);
      } catch {
        /* Seat remains in localStorage. */
      }
    }
    setConnected(true);
  }, []);
  const request = useCallback(
    async <T = RoomView,>(path: string, body?: unknown): Promise<T> => {
      const r = await fetch(path, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          "X-Seat-Key": key.current,
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
      const v = (await r.json()) as T & { error?: string };
      const release = r.headers.get(RELEASE_HEADER);
      if (r.ok && release && !reloading.current) setServerRelease(release);
      if (!r.ok)
        throw Object.assign(
          new Error(v.error || "Connection interrupted. Try again."),
          { status: r.status },
        );
      return v;
    },
    [],
  );
  useEffect(() => {
    try {
      let k = localStorage.getItem("shengji-seat-key");
      if (!k) {
        k = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("");
        localStorage.setItem("shengji-seat-key", k);
      }
      key.current = k;
      try {
        resume.current = parseResume(sessionStorage.getItem(RESUME_KEY));
        const attemptedAt = Number(sessionStorage.getItem(UPDATE_ATTEMPT_KEY));
        lastUpdateAttempt.current = Number.isFinite(attemptedAt)
          ? attemptedAt
          : 0;
      } catch {
        /* Reconnecting still works when session storage is unavailable. */
      }
      setName(localStorage.getItem("shengji-name") || "");
      history.replaceState(null, "", "/");
      request("/api/table")
        .then(accept)
        .catch(() => setConnected(false));
    } catch {
      setError(
        "Browser storage is required to preserve your seat. Enable it and reload.",
      );
    }
  }, [request, accept]);
  const act = useCallback(
    async (body: Record<string, unknown>, silent = false) => {
      if (reloading.current || pending.current || !roomRef.current) return;
      pending.current = true;
      if (!silent) setBusy(true);
      try {
        if (!silent) setError("");
        if (body.type === "join")
          localStorage.setItem("shengji-name", name.trim());
        const send = (version: number) =>
          request("/api/table", { ...body, version });
        let v: RoomView;
        try {
          v = await send(roomRef.current.version);
        } catch (e) {
          if (
            (e as Error & { status?: number }).status !== 409 ||
            silent ||
            [
              "transfer-leader",
              "switch-seat",
              "ready",
              "accept-seat-swap",
              "decline-seat-swap",
              "cancel-seat-swap",
              "play",
              "bury",
              "pass",
              "auto",
              "reset",
              "restart",
              "start",
            ].includes(String(body.type))
          )
            throw e;
          const latest = await request("/api/table");
          accept(latest);
          v = await send(latest.version);
        }
        accept(v);
        if (body.cards) setSelected([]);
        if (body.type === "reset" || body.type === "restart")
          setResetPrompt(false);
      } catch (e) {
        if (!silent) setError((e as Error).message);
        request("/api/table")
          .then(accept)
          .catch(() => setConnected(false));
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
    [request, accept, name],
  );
  useEffect(() => {
    let active = true;
    let polling = false;
    const timer = setInterval(async () => {
      if (reloading.current || pending.current || polling || !key.current)
        return;
      polling = true;
      try {
        const v = await request("/api/table");
        if (!active) return;
        accept(v);
        if ((v.needsPresenceSync || v.game?.needsTick) && v.you >= 0)
          await act({ type: "tick" }, true);
        if (
          autoplay &&
          v.you >= 0 &&
          (v.game?.phase === "dealing" ||
            v.game?.phase === "calling" ||
            v.game?.turn === v.you) &&
          v.game?.phase !== "complete"
        )
          await act({ type: "auto" }, true);
      } catch {
        if (active) setConnected(false);
      } finally {
        polling = false;
      }
    }, 500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [request, accept, act, autoplay]);
  useEffect(() => {
    if (!serverRelease || serverRelease === RELEASE_ID) return;
    // A stable release response avoids reacting to mixed responses during rollout.
    const detectedAt = Date.now();
    let navigation: ReturnType<typeof setTimeout> | undefined;
    const check = setInterval(() => {
      const view = roomRef.current;
      if (
        !view ||
        reloading.current ||
        Date.now() - detectedAt < 1500 ||
        !canAutoUpdate(
          serverRelease,
          RELEASE_ID,
          pending.current,
          lastUpdateAttempt.current,
        )
      )
        return;
      const now = Date.now();
      try {
        const state = clientState.current;
        sessionStorage.setItem(
          RESUME_KEY,
          JSON.stringify({
            ...state,
            savedAt: now,
            code: view.code,
            seat: view.you,
            gameId: view.game?.id ?? null,
            phase: view.game?.phase ?? null,
          } satisfies UpdateResume),
        );
        sessionStorage.setItem(UPDATE_ATTEMPT_KEY, String(now));
      } catch {
        // Do not interrupt an unfinished selection when it cannot be restored.
        if (clientState.current.selected.length || clientState.current.autoplay)
          return;
      }
      reloading.current = true;
      setUpdating(true);
      navigation = setTimeout(() => {
        const url = new URL(window.location.href);
        url.searchParams.set("release", serverRelease);
        window.location.replace(url.href);
      }, 200);
    }, 250);
    return () => {
      clearInterval(check);
      if (navigation) clearTimeout(navigation);
    };
  }, [serverRelease]);
  async function download() {
    try {
      const v = await request<{
        format: string;
        version: number;
        rounds: unknown[];
      }>("/api/table?export=all");
      const a = document.createElement("a");
      const u = URL.createObjectURL(
        new Blob([JSON.stringify(v, null, 2)], { type: "application/json" }),
      );
      a.href = u;
      a.download = "shengji-games.json";
      a.click();
      URL.revokeObjectURL(u);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const g = room?.game,
    you = room?.you ?? -1,
    anchor = you >= 0 ? you : 0,
    liveCalling = g?.phase === "dealing" || g?.phase === "calling",
    isCalling = liveCalling || g?.phase === "bidding",
    myTurn =
      !!g &&
      you >= 0 &&
      (liveCalling || g.turn === you) &&
      g.phase !== "complete";
  const canBury = !!g && g.phase === "bury" && you === g.dealer && myTurn;
  const leadershipTargets =
    room?.seats.flatMap((player, seat) =>
      player?.kind === "human" && !player.disconnected && seat !== you
        ? [{ name: player.name, seat }]
        : [],
    ) ?? [];
  const teamNames = [0, 1].map((team) =>
    [team, team + 2]
      .map((seat) => room?.seats[seat]?.name || "Open seat")
      .join(" + "),
  );
  const waitingForBury = g?.phase === "bury" && !canBury;
  const dealerName = room?.seats[g?.dealer ?? -1]?.name || "the dealer";
  const validCall = !!g?.bidOptions.some(
    (p) => p.length === selected.length && p.every((c) => selected.includes(c)),
  );
  const trump = g?.trump || { rank: 2, suit: "S" as const };
  const lead = g?.trick[0]?.cards ?? [];
  const canSubmitPlay =
    g?.phase === "play" &&
    myTurn &&
    selected.length > 0 &&
    (!lead.length || selected.length === lead.length) &&
    canCompletePlay(g.hand, selected, lead, trump);
  const canAddCard = (card: number) => {
    if (!g || !myTurn) return false;
    const staged = [...selected, card];
    if (isCalling)
      return g.bidOptions.some((bid) => staged.every((c) => bid.includes(c)));
    if (canBury) return staged.length <= 8;
    return g.phase === "play" && canCompletePlay(g.hand, staged, lead, trump);
  };
  const displayed = g
    ? g.trick.length
      ? g.trick
      : g.tricks.at(-1)?.plays || []
    : [];
  const winningSeat =
    g?.phase === "play" && displayed.length
      ? g.trick.length
        ? winner(g.trick, g.trump)
        : g.tricks.at(-1)!.winner
      : null;
  const winningLabel = g?.trick.length ? "Currently Winning" : "Won trick";
  const phaseText = !room
    ? "Connecting to the table…"
    : !g
      ? "Waiting for players"
      : g.phase === "dealing"
        ? `Dealing · ${g.dealt}/25 cards`
        : g.phase === "calling"
          ? `Final calls · ${g.callRemaining}s`
          : g.phase === "bidding"
            ? "Declare trump"
            : g.phase === "bury"
              ? canBury
                ? "Set the bottom"
                : `Waiting for ${dealerName} to bury`
              : g.phase === "complete"
                ? "Round complete"
                : myTurn
                  ? "Your turn"
                  : `${room.seats[g.turn]?.name} to play`;
  const handGroups = g
    ? ["T", ...SUITS]
        .map((s) => ({
          s,
          cards: g.hand.filter((c) => effectiveSuit(c, g.trump) === s),
        }))
        .filter((x) => x.cards.length)
    : [];
  const totalTaken = g?.points.reduce((a, b) => a + b, 0) || 0;
  return (
    <main className="app-shell" data-release={RELEASE_ID}>
      {updating && (
        <div className="update-overlay">
          <div className="update-notice" role="status">
            <LoaderCircle className="spin" size={18} />
            Updating… Your seat and game will reconnect automatically.
          </div>
        </div>
      )}
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">升</span>
          <span>
            shengji<span className="brand-light"> / table</span>
          </span>
        </div>
        <div className="top-center">
          <span className="live-dot" /> FOUR PLAYERS. ONE TABLE.
        </div>
        <button className="text-button" onClick={() => setRules(true)}>
          <HelpCircle size={17} /> How to play
        </button>
      </header>
      <div className={`workspace ${room ? "in-room" : ""}`}>
        <aside className="sidebar">
          <div className="sidebar-heading">
            <span className="eyebrow">升级 · TRACTOR</span>
            <h1>At the table.</h1>
            <p>One link, one table. Partners sit opposite.</p>
          </div>
          {!room ? (
            <section className="entry-panel" role="status">
              <LoaderCircle className="spin" size={20} />
              <p>
                {connected
                  ? "Opening the shared table…"
                  : "Connecting to the table. Retrying…"}
              </p>
            </section>
          ) : (
            <>
              <div
                className={`connection table-connection ${connected ? "" : "offline"}`}
              >
                <span className="live-dot" />
                {connected ? "Table connected" : "Reconnecting…"}
              </div>
              {you < 0 && (
                <section className="entry-panel">
                  <label htmlFor="join-name">Your name</label>
                  <input
                    id="join-name"
                    value={name}
                    maxLength={24}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Take a seat"
                  />
                  <button
                    className="primary"
                    disabled={
                      busy ||
                      !name.trim() ||
                      room.seats.every((s) => s?.kind === "human")
                    }
                    onClick={() => act({ type: "join", name })}
                  >
                    {room.seats.every((s) => s?.kind === "human")
                      ? "Table is full"
                      : "Join game"}{" "}
                    <ArrowRight size={17} />
                  </button>
                  <p className="join-help">
                    {room.seats.every((s) => s?.kind === "human")
                      ? "Four players are seated. You can watch the game."
                      : g && g.phase !== "complete"
                        ? "Take over a bot and continue with its current hand."
                        : "You’ll replace a bot. Friends can join whenever they’re ready."}
                  </p>
                </section>
              )}
              <section className="score-panel">
                <div className="section-label">
                  THE PARTNERSHIPS <Flag size={14} />
                </div>
                {[0, 1].map((team) => (
                  <div className={`team-row team-${team}`} key={team}>
                    <span className="team-dot" />
                    <div className="team-name">
                      <strong>{teamNames[team]}</strong>
                    </div>
                    <div className="level">
                      <small>LEVEL</small>
                      <strong>
                        {rankName(Math.min(g?.levels[team] || 2, 14))}
                      </strong>
                    </div>
                  </div>
                ))}
              </section>
              <section className="leader-panel" aria-label="Room leadership">
                <p>
                  <span className="label">ROOM LEADER</span>
                  <strong>
                    {room.leaderSeat >= 0
                      ? room.seats[room.leaderSeat]?.name
                      : "First player to join"}
                    {room.host ? " (you)" : ""}
                  </strong>
                </p>
                {room.host && leadershipTargets.length > 0 && (
                  <>
                    <label htmlFor="leader-target">Pass leadership to</label>
                    <div className="leader-transfer">
                      <select
                        id="leader-target"
                        value={leaderTarget}
                        disabled={busy}
                        onChange={(e) => setLeaderTarget(e.target.value)}
                      >
                        <option value="">Choose a player</option>
                        {leadershipTargets.map(({ name, seat }) => (
                          <option key={seat} value={seat}>
                            {name}
                          </option>
                        ))}
                      </select>
                      <button
                        className="secondary"
                        disabled={
                          busy ||
                          leaderTarget === "" ||
                          !leadershipTargets.some(
                            ({ seat }) => String(seat) === leaderTarget,
                          )
                        }
                        onClick={() =>
                          act({
                            type: "transfer-leader",
                            seat: Number(leaderTarget),
                          })
                        }
                      >
                        Pass leadership
                      </button>
                    </div>
                  </>
                )}
              </section>
              <section
                className="leader-panel bot-setting"
                aria-label="Table bots"
              >
                {room.host && (!g || g.phase === "complete") ? (
                  <>
                    <label className="label" htmlFor="table-bots">
                      Table bots
                    </label>
                    <select
                      id="table-bots"
                      value={room.botStyle}
                      disabled={busy}
                      onChange={(e) =>
                        act({ type: "set-bot-style", style: e.target.value })
                      }
                    >
                      <option value="v1">V1</option>
                      <option value="heuristic">Heuristic</option>
                    </select>
                  </>
                ) : (
                  <p>
                    <span className="label">Table bots</span>
                    <strong>
                      {room.botStyle === "heuristic" ? "Heuristic" : "V1"}
                    </strong>
                  </p>
                )}
              </section>
              <div className="sidebar-actions">
                {room.canExport && (
                  <button className="text-button" onClick={download}>
                    <Download size={16} /> Export games
                  </button>
                )}
                <button
                  className="text-button"
                  onClick={() => setShowHistory(!showHistory)}
                >
                  <RotateCcw size={16} />
                  {showHistory ? "Hide" : "Show"} trick history
                </button>
                {you >= 0 && (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => act({ type: "leave" })}
                  >
                    Leave seat · bot takes over
                  </button>
                )}
                {you >= 0 && !resetPrompt && (
                  <button
                    className="game-reset-button"
                    disabled={busy}
                    onClick={() => setResetPrompt(true)}
                  >
                    <RotateCcw size={16} /> Reset game
                  </button>
                )}
              </div>
              {you >= 0 && resetPrompt && (
                <section className="reset-confirmation" role="alert">
                  <strong>
                    {g ? "Reset this game?" : "Reset this table?"}
                  </strong>
                  <p>
                    {g ? "The unfinished hand will be discarded. " : ""}
                    Disconnected players will be replaced with bots. Connected
                    players keep their seats, and saved rounds stay. If the
                    leader is disconnected, you become leader. Everyone readies
                    up again before starting a fresh game at level 2.
                  </p>
                  <div>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => setResetPrompt(false)}
                    >
                      Cancel
                    </button>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => act({ type: "reset" })}
                    >
                      Reset game
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
          <div className="sidebar-footer">
            <span>SHENGJI TABLE</span>
            <span>01 / PLAY</span>
          </div>
        </aside>
        <section className="game-area">
          <div className="table-toolbar">
            <div>
              <span className="table-title">The shared table</span>
              <span className="mode-tag">
                {g ? `ROUND ${g.round}` : "FOUR-PLAYER SHENGJI"}
              </span>
            </div>
            <div className="trump-chip">
              {g && !isCalling ? (
                <>
                  <span>TRUMP</span>
                  <b
                    className={
                      trump.suit === "H" || trump.suit === "D" ? "red" : ""
                    }
                  >
                    {trump.suit ? SYMBOL[trump.suit] : "NT"}
                  </b>
                  <strong>{rankName(trump.rank)}</strong>
                </>
              ) : (
                <>
                  <span>108 CARDS</span>
                  <span className="chip-divider" />2 DECKS
                </>
              )}
            </div>
          </div>
          {!g &&
            room?.swapRequests?.map((swap) => {
              const other =
                room.seats[swap.incoming ? swap.fromSeat : swap.toSeat];
              return (
                <section
                  className="swap-request"
                  aria-label="Seat swap request"
                  key={swap.id}
                >
                  <div role="status">
                    <strong>
                      {swap.incoming
                        ? `${other?.name} wants to swap seats.`
                        : "Swap requested"}
                    </strong>
                    <p>
                      {swap.incoming
                        ? "Accept to exchange your seats before the game starts."
                        : `Waiting for ${other?.name} to accept.`}
                    </p>
                  </div>
                  <div className="swap-request-actions">
                    {swap.incoming ? (
                      <>
                        <button
                          className="secondary"
                          disabled={busy}
                          onClick={() =>
                            act({
                              type: "decline-seat-swap",
                              requestId: swap.id,
                            })
                          }
                        >
                          Decline
                        </button>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            act({
                              type: "accept-seat-swap",
                              requestId: swap.id,
                            })
                          }
                        >
                          Accept swap
                        </button>
                      </>
                    ) : (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          act({ type: "cancel-seat-swap", requestId: swap.id })
                        }
                      >
                        Cancel request
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          {room?.requiresReady && (
            <section className="ready-panel" aria-label="Player readiness">
              <div role="status">
                <strong>
                  {room.allReady
                    ? "Everyone is ready."
                    : "Ready for a new game?"}
                </strong>
                <p>
                  {
                    room.seats.filter((s) => s?.kind === "human" && s.ready)
                      .length
                  }
                  /{room.seats.filter((s) => s?.kind === "human").length}{" "}
                  players ready · Bots are always ready.
                  {room.allReady
                    ? " The room leader can start."
                    : " Every player must be ready and connected."}
                </p>
              </div>
              {you >= 0 && (
                <button
                  className={room.seats[you]?.ready ? "secondary" : "primary"}
                  disabled={busy}
                  aria-pressed={room.seats[you]?.ready ?? false}
                  onClick={() =>
                    act({ type: "ready", ready: !room.seats[you]?.ready })
                  }
                >
                  {room.seats[you]?.ready ? "Not ready" : "Ready"}
                </button>
              )}
            </section>
          )}
          <div className={`felt-table ${!room ? "preview-table" : ""}`}>
            <div className="felt-line" />
            <div className="table-watermark">
              升<br />
              <span>SHENGJI</span>
            </div>
            {[0, 1, 2, 3].map((seat) => {
              const relative = (seat - anchor + 4) % 4,
                player = room?.seats[seat],
                active =
                  !!g &&
                  !liveCalling &&
                  g.turn === seat &&
                  g.phase !== "complete",
                playerRole =
                  player?.kind === "human"
                    ? room?.leaderSeat === seat
                      ? "Room leader"
                      : g
                        ? ""
                        : "Player"
                    : player?.kind === "v1"
                      ? "V1 bot"
                      : player?.kind === "random"
                        ? "Random bot"
                        : "Heuristic bot",
                playerDetails = [
                  playerRole,
                  g
                    ? `${g.handCounts[seat]} ${g.handCounts[seat] === 1 ? "card" : "cards"}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ");
              return (
                <div
                  key={seat}
                  className={`seat ${POS[relative]} ${active ? "active" : ""} ${player?.disconnected ? "disconnected" : ""} ${active && g.turnRemaining !== null && g.turnRemaining <= 10 ? "urgent" : ""}`}
                  role="group"
                  aria-label={`${player?.name || "Open seat"}${player?.disconnected ? ", disconnected, bot covering" : ""}${active ? (g.phase === "bury" ? ", burying the bottom" : ", current turn") : ""}${seat === winningSeat ? (g?.trick.length ? ", currently winning the trick" : ", won the last trick") : ""}`}
                >
                  <div
                    className={`avatar ${player?.kind === "human" ? "human" : ""}`}
                  >
                    {player ? (
                      player.kind === "human" ? (
                        player.name.slice(0, 1).toUpperCase()
                      ) : (
                        <Zap size={18} />
                      )
                    ) : (
                      <Plus size={19} />
                    )}
                  </div>
                  <div className="seat-info">
                    <strong className="player-name">
                      <span className="player-name-text" title={player?.name}>
                        {player
                          ? player.name
                          : !room
                            ? ["You", "Opponent", "Your partner", "Opponent"][
                                seat
                              ]
                            : "Open seat"}
                      </span>
                      {player && (
                        <span className="player-level">
                          ({rankName(player.level)})
                        </span>
                      )}
                      {seat === you && <span className="you-tag">YOU</span>}
                    </strong>
                    {player?.disconnected && (
                      <span
                        className="seat-offline"
                        title="Seat reserved. Control returns when this player reconnects."
                      >
                        <WifiOff size={11} aria-hidden="true" />
                        <span>
                          Disconnected
                          <br />
                          <b>Bot covering</b>
                        </span>
                      </span>
                    )}
                    <span>
                      {player
                        ? playerDetails
                        : !room
                          ? "Ready when you are"
                          : "Invite a friend or add a bot"}
                    </span>
                    {active && (
                      <div className="seat-turn">
                        <span className="seat-turn-label">
                          {player?.disconnected
                            ? g.phase === "bury"
                              ? "Bot burying"
                              : "Bot playing"
                            : g.phase === "bury"
                              ? "Burying"
                              : g.phase === "bidding"
                                ? "Calling"
                                : seat === you
                                  ? "Your turn"
                                  : "To play"}
                        </span>
                        {g.turnRemaining !== null && (
                          <span
                            className={`turn-clock ${g.turnRemaining <= 10 ? "urgent" : ""}`}
                            role="timer"
                            aria-live="off"
                            aria-label={`${player?.name}: ${g.turnRemaining} seconds until autoplay`}
                            title="A legal move is played automatically when this timer reaches zero."
                          >
                            {g.turnRemaining === 0
                              ? "Auto…"
                              : `${Math.floor(g.turnRemaining / 60)}:${String(g.turnRemaining % 60).padStart(2, "0")}`}
                          </span>
                        )}
                      </div>
                    )}
                    {player && room?.requiresReady && (
                      <span
                        className={`seat-ready ${player.ready ? "is-ready" : ""}`}
                      >
                        {player.ready ? (
                          <Check size={11} aria-hidden="true" />
                        ) : (
                          <Clock3 size={11} aria-hidden="true" />
                        )}
                        {player.ready ? "Ready" : "Not ready"}
                      </span>
                    )}
                  </div>
                  {player && g?.dealer === seat && (
                    <span className="dealer-badge">庄</span>
                  )}
                  {room && you < 0 && player?.kind !== "human" && (
                    <div className="seat-controls">
                      <button
                        disabled={busy || !name.trim()}
                        aria-label={`Take seat ${seat + 1}`}
                        onClick={() => act({ type: "join", name, seat })}
                      >
                        Take seat
                      </button>
                    </div>
                  )}
                  {room && !g && you >= 0 && seat !== you && player && (
                    <div className="seat-controls">
                      <button
                        disabled={
                          busy ||
                          (player.kind === "human" &&
                            (player.swapPending ||
                              room.seats[you]?.swapPending))
                        }
                        aria-label={
                          player.kind === "human"
                            ? `Request seat swap with ${player.name}`
                            : `Switch to seat ${seat + 1}, swapping with ${player.name}`
                        }
                        onClick={() => act({ type: "switch-seat", seat })}
                      >
                        {player.kind === "human"
                          ? player.swapPending
                            ? "Swap pending"
                            : "Request swap"
                          : "Sit here"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {!room ? (
              <div className="table-welcome">
                <span className="welcome-suits">
                  ♠ <i>♥</i> ♣ <i>♦</i>
                </span>
                <h2>Opening the table.</h2>
                <p>
                  A game of partnership,
                  <br />
                  probability, and a little nerve.
                </p>
                <span className="table-pill">
                  <span className="live-dot" /> HUMANS & BOTS WELCOME
                </span>
              </div>
            ) : !g ? (
              <div className="table-welcome">
                <span className="eyebrow">THE TABLE IS YOURS</span>
                <h2>Ready to play.</h2>
                <p>
                  {you >= 0
                    ? "Switch seats to choose your partner."
                    : "Bots are ready. Friends can join anytime."}
                  <br />
                  {you >= 0
                    ? `Your partner is ${room.seats[(you + 2) % 4]?.name ?? "opposite you"}.`
                    : "Take a seat opposite your partner."}
                </p>
                {room.host ? (
                  <button
                    className="light-button"
                    disabled={busy || !room.canStart}
                    onClick={() => act({ type: "start" })}
                  >
                    Start game <ArrowRight size={16} />
                  </button>
                ) : (
                  <span className="table-pill">
                    {you < 0
                      ? "Enter your name and take a seat"
                      : room.allReady
                        ? "Waiting for the room leader to start"
                        : "Waiting for everyone to ready up"}
                  </span>
                )}
              </div>
            ) : g.phase === "complete" ? (
              <div className="table-welcome result">
                <span className="eyebrow">
                  {g.result?.matchWinner !== null
                    ? "MATCH COMPLETE"
                    : "ROUND COMPLETE"}
                </span>
                <h2>{teamNames[g.result!.winner]} win.</h2>
                <p>
                  {g.result!.points} attacking points · {g.result!.kittyBonus}{" "}
                  from the bottom
                  <br />
                  {g.result!.advance
                    ? `Up ${g.result!.advance} level${g.result!.advance === 1 ? "" : "s"}.`
                    : "A new team takes the lead."}
                </p>
                {room.host && (
                  <button
                    className="light-button"
                    disabled={busy || !room.canStart}
                    onClick={() => act({ type: "start" })}
                  >
                    {g.result?.matchWinner !== null
                      ? "New match"
                      : "Next round"}{" "}
                    <ArrowRight size={16} />
                  </button>
                )}
              </div>
            ) : isCalling ? (
              <div className="table-welcome bidding">
                <span className="eyebrow">
                  PLAYING {rankName(g.trump.rank)}s
                </span>
                <h2>
                  {g.bid
                    ? `${g.bid.suit ? SYMBOL[g.bid.suit] : "No-trump"} declared`
                    : "Call your suit."}
                </h2>
                {g.bid ? (
                  <>
                    <MiniCards cards={g.bid.cards} />
                    <p>
                      {room.seats[g.bid.seat]?.name}
                      {g.phase === "dealing"
                        ? ` · Dealing ${g.dealt}/25`
                        : g.phase === "calling"
                          ? ` · Final calls: ${g.callRemaining}s`
                          : ` · ${g.passes} of 3 passes`}
                    </p>
                  </>
                ) : (
                  <p>
                    {g.phase === "dealing"
                      ? `Dealing ${g.dealt}/25`
                      : g.phase === "calling"
                        ? `Final calls: ${g.callRemaining}s`
                        : "A level card calls its suit."}
                    <br />
                    Flip a valid call anytime. A matching pair can overcall.
                  </p>
                )}
              </div>
            ) : g.phase === "bury" ? (
              <div className="table-welcome">
                <span className="eyebrow">THE EIGHT-CARD BOTTOM</span>
                <h2>
                  {g.dealer === you ? "Make room." : "Setting the bottom."}
                </h2>
                <p>
                  {g.dealer === you
                    ? "Choose eight cards to bury."
                    : `${dealerName} is choosing eight cards to bury.`}
                  <br />
                  The last trick could bring them back.
                </p>
              </div>
            ) : (
              <div className="trick-zone">
                <div
                  className="table-score"
                  role="status"
                  aria-label={`${teamNames[1 - (g.dealer % 2)]} attacking points: ${g.points[1 - (g.dealer % 2)]} out of 80`}
                >
                  <span>ATTACKING POINTS</span>
                  <strong>
                    {g.points[1 - (g.dealer % 2)]}
                    <small> / 80</small>
                  </strong>
                  <span className="attacking-team">
                    {teamNames[1 - (g.dealer % 2)]}
                  </span>
                </div>
                {displayed.map((p) => (
                  <div
                    className={`trick-play ${POS[(p.seat - anchor + 4) % 4]} ${p.seat === winningSeat ? "winning-play" : ""}`}
                    key={p.seat}
                    role="group"
                    aria-label={`${room.seats[p.seat]?.name}'s play${p.seat === winningSeat ? `, ${winningLabel}` : ""}`}
                  >
                    <MiniCards cards={p.cards} />
                    {p.seat === winningSeat && (
                      <span className="trick-winning-badge" role="status">
                        {winningLabel}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="table-caption">
              <span>
                {g
                  ? `${g.tricks.length} TRICKS · ${totalTaken} POINTS TAKEN`
                  : "PARTNERS SIT OPPOSITE"}
              </span>
              <span>{g ? "LEVEL " + rankName(g.trump.rank) : "庄 · 升级"}</span>
            </div>
          </div>
          {g?.phase === "play" && !g.trick.length && (
            <div className="table-play-note" role="status">
              {!displayed.length
                ? myTurn
                  ? "Lead the first trick."
                  : "The dealer leads the first trick."
                : !g.trick.length && g.tricks.length > 0
                  ? `Last trick · ${g.tricks.at(-1)!.points} points`
                  : ""}
            </div>
          )}
          <section className="hand-panel">
            <div className="hand-heading">
              <div>
                <span className={`turn-light ${myTurn ? "on" : ""}`} />
                <strong>{phaseText}</strong>
                {g && (
                  <span className="hand-trump">
                    <span>Trump</span>
                    <b
                      className={
                        trump.suit === "H" || trump.suit === "D" ? "red" : ""
                      }
                    >
                      {isCalling && !g.bid
                        ? "Uncalled"
                        : trump.suit
                          ? `${SYMBOL[trump.suit]} ${SUIT_NAMES[trump.suit]}`
                          : "No trump"}
                    </b>
                    <span className="hand-level">
                      Level {rankName(trump.rank)}
                    </span>
                  </span>
                )}
                {g && (
                  <span className="hand-count">
                    {g.hand.length} cards in hand
                  </span>
                )}
              </div>
              {g && you >= 0 && g.phase !== "complete" && (
                <label className="autoplay">
                  <input
                    type="checkbox"
                    checked={autoplay}
                    onChange={(e) => setAutoplay(e.target.checked)}
                  />
                  Autoplay my seat
                </label>
              )}
            </div>
            {g && g.hand.length > 0 ? (
              <div className="hand-groups">
                {handGroups.map((group) => (
                  <div className="suit-group" key={group.s}>
                    <span className="suit-label">
                      {group.s === "T"
                        ? "TRUMP"
                        : SYMBOL[group.s as keyof typeof SYMBOL]}
                    </span>
                    <div className="hand-cards">
                      {group.cards.map((c) => (
                        <Card
                          key={c}
                          card={c}
                          selected={myTurn && selected.includes(c)}
                          available={myTurn ? canAddCard(c) : undefined}
                          onClick={
                            !myTurn
                              ? undefined
                              : () =>
                                  setSelected((s) =>
                                    s.includes(c)
                                      ? s.filter((x) => x !== c)
                                      : [...s, c],
                                  )
                          }
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-hand">
                {!room ? (
                  <>
                    <div className="sample-hand">
                      <Card card={24} />
                      <Card card={50} />
                      <Card card={102} />
                      <Card card={78} />
                    </div>
                    <p>
                      Your hand will appear here.
                      <br />
                      <span>Everyone joins this shared table.</span>
                    </p>
                  </>
                ) : g?.phase === "complete" ? (
                  <>
                    <MiniCards cards={g.kitty} />
                    <p>The bottom, revealed.</p>
                  </>
                ) : (
                  <p>
                    {you < 0
                      ? "Join the table to see your hand."
                      : g?.phase === "dealing"
                        ? "Your first card is on its way…"
                        : "Your cards will arrive when the room leader starts."}
                  </p>
                )}
              </div>
            )}
            {waitingForBury && you >= 0 && (
              <div className="hand-actions">
                <span className="selection-count">
                  Only {dealerName}, the dealer, can bury the bottom. You’ll
                  play after they finish.
                </span>
              </div>
            )}
            {g && you >= 0 && g.phase !== "complete" && !waitingForBury && (
              <div className="hand-actions">
                <span className="selection-count">
                  {selected.length
                    ? `${selected.length} selected`
                    : isCalling
                      ? "Select a level card or matching joker pair to flip"
                      : canBury
                        ? "Select eight cards from your 33-card hand to bury"
                        : "Select cards to play"}
                  {selected.length > 0 && (
                    <button onClick={() => setSelected([])}>Clear</button>
                  )}
                </span>
                <div className="action-buttons">
                  {isCalling ? (
                    <>
                      {!liveCalling && (
                        <button
                          className="secondary"
                          disabled={!myTurn || busy}
                          onClick={() => act({ type: "pass" })}
                        >
                          Pass
                        </button>
                      )}
                      <button
                        className="primary"
                        disabled={!myTurn || busy || !validCall}
                        onClick={() => act({ type: "bid", cards: selected })}
                      >
                        Flip to call <Flag size={16} />
                      </button>
                    </>
                  ) : g.phase === "bury" ? (
                    <button
                      className="primary"
                      disabled={!canBury || busy || selected.length !== 8}
                      onClick={() => act({ type: "bury", cards: selected })}
                    >
                      Bury {selected.length}/8 cards <ChevronDown size={16} />
                    </button>
                  ) : (
                    <>
                      <button
                        className="secondary"
                        disabled={!myTurn || busy}
                        onClick={() => setSelected(g.suggested)}
                      >
                        Suggest a play
                      </button>
                      <button
                        className="primary"
                        disabled={!canSubmitPlay || busy}
                        onClick={() => act({ type: "play", cards: selected })}
                      >
                        Play cards <ArrowRight size={16} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
            {g && isCalling && myTurn && (
              <div className="bid-hints">
                <span>
                  {g.bidOptions.length
                    ? "Valid calls — select one, then flip"
                    : "No valid call yet. Keep watching the deal."}
                </span>
                {g.bidOptions
                  .filter(
                    (p, i, a) =>
                      a.findIndex(
                        (x) =>
                          face(x[0]) === face(p[0]) && x.length === p.length,
                      ) === i,
                  )
                  .map((p, i) => (
                    <button key={i} onClick={() => setSelected(p)}>
                      {p.map(cardName).join(" ")}
                    </button>
                  ))}
              </div>
            )}
          </section>
          {error && (
            <div className="error-banner" role="alert">
              {error}
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <X size={16} />
              </button>
            </div>
          )}
          {showHistory && g && (
            <section className="history-panel">
              <div className="section-label">
                TRICK HISTORY <span>{g.tricks.length} completed</span>
              </div>
              {g.tricks.length === 0 ? (
                <p>No completed tricks yet.</p>
              ) : (
                [...g.tricks].reverse().map((t, i) => (
                  <div className="history-trick" key={i}>
                    <strong>
                      #{g.tricks.length - i} · {room?.seats[t.winner]?.name} +
                      {t.points}
                    </strong>
                    <div>
                      {t.plays.map((p) => (
                        <p key={p.seat}>
                          <span>{room?.seats[p.seat]?.name}</span>
                          {p.cards.map(cardName).join("  ")}
                        </p>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </section>
          )}
          <footer className="game-footer">
            <span>Built for play. Ready for exploration.</span>
            <button onClick={() => setRules(true)}>
              Table rules <ArrowUpRight size={12} />
            </button>
          </footer>
        </section>
      </div>
      {rules && <Rules close={() => setRules(false)} />}
    </main>
  );
}
