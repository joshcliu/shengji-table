"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  Flag,
  HelpCircle,
  LoaderCircle,
  Plus,
  RotateCcw,
  Shuffle,
  Spade,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  cardName,
  effectiveSuit,
  face,
  rank,
  rankName,
  shape,
  suit,
  SYMBOL,
  SUITS,
  type Trump,
} from "@/lib/game/engine";
import type { RoomView } from "@/lib/game/room";
const POS = ["south", "east", "north", "west"];
const TEAM = ["Jade", "Amber"];
function Card({
  card,
  selected = false,
  onClick,
  small = false,
  back = false,
}: {
  card?: number;
  selected?: boolean;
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
  const cls = `card ${red ? "red" : ""} ${small ? "small" : ""} ${selected ? "selected" : ""}`;
  return onClick ? (
    <button
      type="button"
      className={cls}
      aria-label={`${cardName(c)}${selected ? ", selected" : ""}`}
      aria-pressed={selected}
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
            We deal the hand at once, then hold a turn-based declaration round.
            A level single is beaten by a level pair, then a small-joker pair,
            then a big-joker pair. Equal-strength bids cannot overcall. Three
            passes after a bid close bidding. With no bids, trump is selected
            from the bottom.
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
            Share the room link before dealing. Fill empty seats with humans or
            bots. Refreshing on the same browser restores your seat. Autoplay
            makes a legal move for your own seat; it never reveals another hand.
          </dd>
          <dt>Saved games</dt>
          <dd>
            Moves, timestamps, declarations, deals, and bottom cards are saved
            with the room. Seated players can download completed rounds as JSON.
            Hidden cards are never included in live spectator views.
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
    [code, setCode] = useState(""),
    [selected, setSelected] = useState<number[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [rules, setRules] = useState(false),
    [copied, setCopied] = useState(false),
    [connected, setConnected] = useState(true),
    [showHistory, setShowHistory] = useState(false),
    [autoplay, setAutoplay] = useState(false);
  const key = useRef(""),
    roomRef = useRef<RoomView | null>(null),
    pending = useRef(false),
    lastVersion = useRef(-1);
  const accept = useCallback((v: RoomView) => {
    if (roomRef.current?.code === v.code && v.version < lastVersion.current)
      return;
    roomRef.current = v;
    setRoom(v);
    if (lastVersion.current !== v.version) {
      setSelected([]);
      lastVersion.current = v.version;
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
      if (!r.ok)
        throw new Error(v.error || "Connection interrupted. Try again.");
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
      setName(localStorage.getItem("shengji-name") || "");
      const c = new URLSearchParams(location.search).get("room");
      if (c) {
        setCode(c.toUpperCase());
        request(`/api/rooms/${c.toUpperCase()}`)
          .then(accept)
          .catch((e) => setError(e.message));
      }
    } catch {
      setError(
        "Browser storage is required to preserve your seat. Enable it and reload.",
      );
    }
  }, [request, accept]);
  const act = useCallback(
    async (body: Record<string, unknown>, silent = false) => {
      if (pending.current || !roomRef.current) return;
      pending.current = true;
      if (!silent) setBusy(true);
      try {
        if (!silent) setError("");
        const current = roomRef.current;
        accept(
          await request(`/api/rooms/${current.code}`, {
            ...body,
            version: current.version,
          }),
        );
      } catch (e) {
        if (!silent) setError((e as Error).message);
        const c = roomRef.current?.code;
        if (c)
          request(`/api/rooms/${c}`)
            .then(accept)
            .catch(() => setConnected(false));
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
    [request, accept],
  );
  useEffect(() => {
    if (!room?.code) return;
    let active = true;
    const timer = setInterval(async () => {
      if (pending.current) return;
      try {
        const v = await request(`/api/rooms/${room.code}`);
        if (!active) return;
        accept(v);
        if (v.game?.botTurn && v.you >= 0) await act({ type: "tick" }, true);
        else if (
          autoplay &&
          v.you >= 0 &&
          v.game?.turn === v.you &&
          v.game?.phase !== "complete"
        )
          await act({ type: "auto" }, true);
      } catch {
        setConnected(false);
      }
    }, 1100);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [room?.code, request, accept, act, autoplay]);
  const remember = () => {
    localStorage.setItem("shengji-name", name.trim());
  };
  async function create(practice = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      remember();
      let v = await request("/api/rooms", { name });
      if (practice) {
        for (let seat = 1; seat < 4; seat++)
          v = await request(`/api/rooms/${v.code}`, {
            type: "bot",
            seat,
            style: "heuristic",
            version: v.version,
          });
        v = await request(`/api/rooms/${v.code}`, {
          type: "start",
          version: v.version,
        });
      }
      accept(v);
      history.replaceState(null, "", `?room=${v.code}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function join() {
    setBusy(true);
    setError("");
    try {
      remember();
      const c = code.trim().toUpperCase();
      let v = await request(`/api/rooms/${c}`);
      v = await request(`/api/rooms/${c}`, {
        type: "join",
        name,
        version: v.version,
      });
      accept(v);
      history.replaceState(null, "", `?room=${c}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        `${location.origin}/?room=${room!.code}`,
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Copy the room link from your address bar.");
    }
  }
  async function download() {
    try {
      const v = await request<{
        format: string;
        version: number;
        rounds: unknown[];
      }>(`/api/rooms/${room!.code}?export=all`);
      const a = document.createElement("a");
      const u = URL.createObjectURL(
        new Blob([JSON.stringify(v, null, 2)], { type: "application/json" }),
      );
      a.href = u;
      a.download = `shengji-${room!.code}-games.json`;
      a.click();
      URL.revokeObjectURL(u);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function home() {
    setRoom(null);
    roomRef.current = null;
    setAutoplay(false);
    setSelected([]);
    setError("");
    lastVersion.current = -1;
    history.replaceState(null, "", "/");
  }
  const g = room?.game,
    you = room?.you ?? -1,
    anchor = you >= 0 ? you : 0,
    myTurn = !!g && g.turn === you && g.phase !== "complete";
  const trump = g?.trump || { rank: 2, suit: "S" as const };
  const displayed = g
    ? g.trick.length
      ? g.trick
      : g.tricks.at(-1)?.plays || []
    : [];
  const phaseText = !room
    ? "Your next game starts here"
    : !g
      ? "Waiting for players"
      : g.phase === "bidding"
        ? "Declare trump"
        : g.phase === "bury"
          ? "Set the bottom"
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
    <main className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={home}>
          <span className="brand-mark">升</span>
          <span>
            shengji<span className="brand-light"> / table</span>
          </span>
        </button>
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
            <h1>{room ? "At the table." : "Good company.\nBetter cards."}</h1>
            <p>
              {room
                ? "Partners across the table. Play the hand together."
                : "Bring your friends, take on the bots, and make your next move."}
            </p>
          </div>
          {!room ? (
            <>
              <section className="entry-panel">
                <label htmlFor="name">Your name</label>
                <input
                  id="name"
                  maxLength={24}
                  placeholder="What should we call you?"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <button
                  className="primary"
                  disabled={busy || !name.trim()}
                  onClick={() => create(true)}
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={18} />
                  ) : (
                    <Zap size={18} />
                  )}{" "}
                  Play against bots <ArrowUpRight size={17} />
                </button>
                <button
                  className="secondary"
                  disabled={busy || !name.trim()}
                  onClick={() => create()}
                >
                  <Users size={18} /> Create a table
                </button>
                <div className="divider">
                  <span>or take a seat</span>
                </div>
                <label htmlFor="code">Room code</label>
                <div className="join-row">
                  <input
                    id="code"
                    maxLength={8}
                    placeholder="ABCDEFGH"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    onKeyDown={(e) => e.key === "Enter" && join()}
                  />
                  <button
                    className="icon solid"
                    aria-label="Join table"
                    disabled={busy || !name.trim() || code.length !== 8}
                    onClick={join}
                  >
                    <ArrowRight size={18} />
                  </button>
                </div>
              </section>
              <div className="small-note">
                <span className="note-icon">
                  <Spade size={18} />
                </span>
                <p>
                  <strong>Your table, your mix.</strong>
                  <br />
                  Play with 1–4 humans. Bots can fill the rest.
                </p>
              </div>
            </>
          ) : (
            <>
              <section className="room-panel">
                <span className="label">ROOM CODE</span>
                <button className="room-code" onClick={copy}>
                  {room.code}
                  {copied ? <Check size={18} /> : <Copy size={17} />}
                </button>
                <button className="secondary" onClick={copy}>
                  <Users size={16} />
                  {copied ? "Link copied" : "Invite friends"}
                </button>
                <div className={`connection ${connected ? "" : "offline"}`}>
                  <span className="live-dot" />
                  {connected ? "Table connected" : "Reconnecting…"}
                </div>
              </section>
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
                      (!!g && g.phase !== "complete") ||
                      room.seats.every(Boolean)
                    }
                    onClick={() => act({ type: "join", name })}
                  >
                    Join this table <ArrowRight size={17} />
                  </button>
                </section>
              )}
              <section className="score-panel">
                <div className="section-label">
                  THE PARTNERSHIPS <Flag size={14} />
                </div>
                {[0, 1].map((team) => (
                  <div className={`team-row team-${team}`} key={team}>
                    <span className="team-dot" />
                    <div>
                      <strong>{TEAM[team]}</strong>
                      <small>
                        {[team, team + 2]
                          .map((s) => room.seats[s]?.name || "Open seat")
                          .join(" + ")}
                      </small>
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
              {g && (
                <section className="round-panel">
                  <div>
                    <span className="label">ATTACKING POINTS</span>
                    <strong>
                      {g.result?.points ?? g.points[1 - (g.dealer % 2)]}
                      <small> / 80</small>
                    </strong>
                  </div>
                  <div className="score-track">
                    <span
                      style={{
                        width: `${Math.min(100, ((g.result?.points ?? g.points[1 - (g.dealer % 2)]) / 80) * 100)}%`,
                      }}
                    />
                  </div>
                  <p>
                    {TEAM[1 - (g.dealer % 2)]} needs 80 points to take over.
                  </p>
                </section>
              )}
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
                {you >= 0 && (!g || g.phase === "complete") && (
                  <button
                    className="text-button"
                    onClick={() => act({ type: "leave" })}
                  >
                    Leave seat
                  </button>
                )}
                <button className="text-button muted" onClick={home}>
                  Back to lobby <ArrowUpRight size={15} />
                </button>
              </div>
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
              <span className="table-title">
                {room ? "Table " + room.code : "The practice table"}
              </span>
              <span className="mode-tag">
                {g ? `ROUND ${g.round}` : "FOUR-PLAYER SHENGJI"}
              </span>
            </div>
            <div className="trump-chip">
              {g && g.phase !== "bidding" ? (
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
          <div className={`felt-table ${!room ? "preview-table" : ""}`}>
            <div className="felt-line" />
            <div className="table-watermark">
              升<br />
              <span>SHENGJI</span>
            </div>
            {[0, 1, 2, 3].map((seat) => {
              const relative = (seat - anchor + 4) % 4,
                player = room?.seats[seat],
                active = !!g && g.turn === seat && g.phase !== "complete";
              return (
                <div
                  key={seat}
                  className={`seat ${POS[relative]} ${active ? "active" : ""}`}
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
                    <strong>
                      {player
                        ? player.name
                        : !room
                          ? ["You", "Opponent", "Your partner", "Opponent"][
                              seat
                            ]
                          : "Open seat"}
                      {seat === you && <span className="you-tag">YOU</span>}
                    </strong>
                    <span>
                      {player
                        ? `${player.kind === "human" ? "Player" : player.kind === "random" ? "Random bot" : "Heuristic bot"}${g ? " · " + g.handCounts[seat] + " cards" : ""}`
                        : !room
                          ? "Ready when you are"
                          : "Invite a friend or add a bot"}
                    </span>
                  </div>
                  {player && g?.dealer === seat && (
                    <span className="dealer-badge">庄</span>
                  )}
                  {room &&
                    you < 0 &&
                    !player &&
                    (!g || g.phase === "complete") && (
                      <div className="seat-controls">
                        <button
                          disabled={busy || !name.trim()}
                          onClick={() => act({ type: "join", name, seat })}
                        >
                          Take seat
                        </button>
                      </div>
                    )}
                  {room?.host && !player && (!g || g.phase === "complete") && (
                    <div className="seat-controls">
                      <button
                        onClick={() =>
                          act({ type: "bot", seat, style: "heuristic" })
                        }
                        disabled={busy}
                      >
                        + Bot
                      </button>
                      <button
                        title="Add a random bot"
                        onClick={() =>
                          act({ type: "bot", seat, style: "random" })
                        }
                        disabled={busy}
                      >
                        <Shuffle size={12} />
                      </button>
                    </div>
                  )}
                  {room?.host &&
                    player?.kind !== "human" &&
                    player &&
                    (!g || g.phase === "complete") && (
                      <button
                        className="remove-bot"
                        aria-label={`Remove bot from seat ${seat + 1}`}
                        onClick={() => act({ type: "remove", seat })}
                      >
                        <X size={12} />
                      </button>
                    )}
                </div>
              );
            })}
            {!room ? (
              <div className="table-welcome">
                <span className="welcome-suits">
                  ♠ <i>♥</i> ♣ <i>♦</i>
                </span>
                <h2>Take your seat.</h2>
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
                <h2>Room for four.</h2>
                <p>
                  Share the link with friends,
                  <br />
                  or fill the open seats with bots.
                </p>
                {room.host ? (
                  <button
                    className="light-button"
                    disabled={busy || room.seats.some((s) => !s)}
                    onClick={() => act({ type: "start" })}
                  >
                    Deal the cards <ArrowRight size={16} />
                  </button>
                ) : (
                  <span className="table-pill">
                    Waiting for the host to deal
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
                <h2>{TEAM[g.result!.winner]} wins.</h2>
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
                    disabled={busy}
                    onClick={() => act({ type: "start" })}
                  >
                    {g.result?.matchWinner !== null
                      ? "New match"
                      : "Next round"}{" "}
                    <ArrowRight size={16} />
                  </button>
                )}
              </div>
            ) : g.phase === "bidding" ? (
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
                      {room.seats[g.bid.seat]?.name} · {g.passes} of 3 passes
                    </p>
                  </>
                ) : (
                  <p>
                    A level card calls its suit.
                    <br />A pair can overcall a single.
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
                    : "The dealer is choosing eight cards to bury."}
                  <br />
                  The last trick could bring them back.
                </p>
              </div>
            ) : (
              <div className="trick-zone">
                {displayed.map((p) => (
                  <div
                    className={`trick-play ${POS[(p.seat - anchor + 4) % 4]}`}
                    key={p.seat}
                  >
                    <MiniCards cards={p.cards} />
                    <small>{room.seats[p.seat]?.name}</small>
                  </div>
                ))}
                {!displayed.length && (
                  <div className="trick-empty">
                    {myTurn
                      ? "Lead the first trick."
                      : "The dealer leads the first trick."}
                  </div>
                )}
                {!g.trick.length && g.tricks.length > 0 && (
                  <div className="trick-result">
                    {room.seats[g.tricks.at(-1)!.winner]?.name} takes{" "}
                    {g.tricks.at(-1)!.points} points
                  </div>
                )}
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
          <section className="hand-panel">
            <div className="hand-heading">
              <div>
                <span className={`turn-light ${myTurn ? "on" : ""}`} />
                <strong>{phaseText}</strong>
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
                          selected={selected.includes(c)}
                          onClick={() =>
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
                      <span>Create a table or jump into a game with bots.</span>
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
                      : "Your cards will arrive when the host deals."}
                  </p>
                )}
              </div>
            )}
            {g && you >= 0 && g.phase !== "complete" && (
              <div className="hand-actions">
                <span className="selection-count">
                  {selected.length
                    ? `${selected.length} selected`
                    : "Select cards to play"}
                  {selected.length > 0 && (
                    <button onClick={() => setSelected([])}>Clear</button>
                  )}
                </span>
                <div className="action-buttons">
                  {g.phase === "bidding" ? (
                    <>
                      <button
                        className="secondary"
                        disabled={!myTurn || busy}
                        onClick={() => act({ type: "pass" })}
                      >
                        Pass
                      </button>
                      <button
                        className="primary"
                        disabled={!myTurn || busy || !selected.length}
                        onClick={() => act({ type: "bid", cards: selected })}
                      >
                        Declare <Flag size={16} />
                      </button>
                    </>
                  ) : g.phase === "bury" ? (
                    <button
                      className="primary"
                      disabled={!myTurn || busy || selected.length !== 8}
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
                        disabled={!myTurn || busy || !selected.length}
                        onClick={() => act({ type: "play", cards: selected })}
                      >
                        Play cards <ArrowRight size={16} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
            {g?.phase === "bidding" && myTurn && g.bidOptions.length > 0 && (
              <div className="bid-hints">
                <span>Possible declarations</span>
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
