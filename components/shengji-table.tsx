"use client";
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { usePathname } from "next/navigation";
import {
  Languages,
  Settings2,
  UserRound,
  UsersRound,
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
  Minus,
  RotateCcw,
  X,
  Zap,
} from "lucide-react";
import {
  canCompletePlay,
  cardName,
  DEAL_INTERVAL_MS,
  effectiveSuit,
  friendOptions,
  suggestedFriends,
  sideOf,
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
import {
  LANGUAGE_KEY,
  followPrompt,
  preferredLanguage,
  seatName,
  tableError,
  tableText,
  type TableLanguage,
  type TableText,
} from "@/lib/table-language";

import { friendCount, tableSize, type FriendChoice } from "@/lib/game/friends";

const TextContext = createContext<TableText>(tableText("en"));
const POS = ["south", "east", "north", "west"];
const FORMATIONS: Record<number, string[]> = {
  3: ["south", "east", "west"],
  4: POS,
  5: ["south", "east lower", "east upper", "west upper", "west lower"],
  6: ["south", "east lower", "east upper", "north", "west upper", "west lower"],
};
const SUIT_NAMES = {
  S: ["Spades", "黑桃"],
  H: ["Hearts", "红桃"],
  D: ["Diamonds", "方片"],
  C: ["Clubs", "梅花"],
} as const;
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
  const t = useContext(TextContext);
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
  const spokenName = s
    ? t(
        `${rankName(rank(c))} of ${SUIT_NAMES[s][0]}`,
        `${SUIT_NAMES[s][1]}${rankName(rank(c))}`,
      )
    : rank(c) === 16
      ? t("Big joker", "大王")
      : t("Small joker", "小王");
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
      aria-label={`${spokenName}${selected ? t(", selected", "，已选") : ""}`}
      aria-pressed={selected}
      disabled={available === false && !selected}
      onClick={onClick}
    >
      {content}
    </button>
  ) : (
    <span className={cls} aria-label={spokenName}>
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
function Rules({ close, solo, friends, players, callCount }: { close: () => void; solo: boolean; friends: boolean; players: number; callCount: number }) {
  const size = tableSize(players);
  const t = useContext(TextContext);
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
              panel.current?.querySelectorAll<HTMLElement>("button, summary");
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
        <button
          className="icon close"
          onClick={close}
          aria-label={t("Close guide", "关闭指南")}
        >
          <X size={20} />
        </button>
        <h2 id="rules-title">{t("How to play", "玩法指南")}</h2>
        {friends ? <>
          <p className="guide-intro">{callCount === 0 ? t("The dealer plays alone against the other two players.", "庄家独自对战另外两位玩家。") : t("The dealer calls cards to find partners. Watch which player plays the requested copy.", "庄家叫牌找朋友。留意是谁打出了指定的那一张。")}</p>
          <ol className="quick-start">
            <li><strong>{t("Deal and declare trump", "发牌与亮主")}</strong>
              <p>{t(`${players} players use ${size.decks} decks. Each gets ${size.hand} cards, with ${size.bottom} in the bottom. Flip level cards during the deal. More matching cards beat fewer; joker sets can call no trump.`, `${players} 人使用 ${size.decks} 副牌，每人 ${size.hand} 张，底牌 ${size.bottom} 张。发牌时可亮级牌，多张同牌可反少张，王对子或三张王可亮无主。`)}</p></li>
            {callCount === 0 ? <li>
              <strong>{t("Bury and lead", "扣底并领牌")}</strong>
              <p>{t("The dealer buries six cards and leads the first trick.", "庄家扣六张底牌后领出第一墩。")}</p>
            </li> : <li><strong>{t("Call your friends", "叫朋友")}</strong>
              <p>{t(`When burying, the dealer chooses ${callCount === 1 ? "one non-trump card" : "two non-trump cards"} and which copy of each counts. Whoever plays that occurrence joins the dealer. A buried call can go unanswered, and one player can fulfill multiple calls.`, `扣底时庄家指定 ${callCount} 个非主牌及其出场次序。打出指定那张牌的人成为庄家搭档。叫到的牌若在底牌里，该名额落空；一人可以应多个叫牌。`)}</p></li>}
            <li><strong>{t("Follow and score", "跟牌与计分")}</strong>
              <p>{t(`Follow suit and match triples and pairs as far as possible. Points stay with the trick winner.${callCount ? ' When a friend is revealed, their earlier points join the dealer’s side.' : ''} Attackers need ${size.target} to take over, then gain a level per ${size.target / 2} extra points. Levels belong to players; the next dealer is the next winning-side seat in play order.`, `尽量跟足首家花色、三张和对子。分牌归赢墩者。${callCount ? '亮明搭档后，此前所得分数也归入庄家方。' : ''}闲家满 ${size.target} 分上台，此后每多 ${size.target / 2} 分升一级。每人单独记级，下一庄按出牌顺序轮到获胜方的下一位。`)}</p></li>
          </ol>
        </> : <>
        <p className="guide-intro">
          {t(
            "You and the player opposite you are partners. Together, try to catch the 5s, 10s and kings. Those are the cards worth points.",
            "对面是你的搭档。两人合力抢分：5、10 和 K 是分牌，5 值 5 分，10 和 K 各值 10 分。",
          )}
        </p>
        <ol className="quick-start">
          <li>
            <strong>{t("Take a seat", "入座准备")}</strong>
            <p>
              {solo ? t("Your seat is reserved. Select Start solo game to deal to yourself and three bots.", "座位已为你保留。选择“开始单人游戏”，即可和三位机器人一起玩。") : t(
                "Enter a name and join. You can switch seats before you mark yourself ready. When everyone is ready, the room leader starts.",
                "输入昵称并入座。想和朋友搭档，可以在准备前换到对面。所有真人都准备后，由桌主开局。",
              )}
            </p>
          </li>
          <li>
            <strong>{t("Watch the deal", "发牌与亮主")}</strong>
            <p>
              {t(
                "A level card can set the trump suit. If you want to call, choose a highlighted option and flip it. You can also let the deal continue. The dealer then buries eight cards.",
                "发牌时可以用级牌亮主。想亮主就选中可亮的牌，再点「亮主」；也可以等发牌结束。随后庄家选八张牌扣底。",
              )}
            </p>
          </li>
          <li>
            <strong>{t("Play a trick", "跟牌抢分")}</strong>
            <p>
              {t(
                "The dealer leads. On your turn, pick highlighted cards and confirm with Play cards. Suggest a play selects a legal move for you to review. The winner collects the points and leads next.",
                "庄家先出。轮到你时选择高亮的牌，再点「出牌」。也可以点「推荐出牌」看看建议。赢墩的一方收走分牌，赢家领出下一墩。",
              )}
            </p>
          </li>
        </ol>
        <h3>{t("Table rules", "本桌规则")}</h3>
        {[
          [
            t("Dealing and declaring trump", "发牌与亮主"),
            t(
              `Two decks include four jokers. Each player gets 25 cards, one every ${DEAL_INTERVAL_MS / 1000} seconds. Call during the deal or the final ${FINAL_CALL_MS / 1000} seconds. In ascending order, a level single, level pair, small-joker pair, or big-joker pair can call. Only a stronger call can overcall. You can reinforce your single with its matching pair. Each call gives at least ${FINAL_CALL_MS / 1000} more seconds to respond. A joker pair calls no trump. If nobody calls, the bottom decides trump.`,
              `两副牌共 108 张，含四张王。每人每 ${DEAL_INTERVAL_MS / 1000} 秒摸一张，共 25 张。发牌中和发完后的 ${FINAL_CALL_MS / 1000} 秒内都可亮主。由弱到强依次是单张级牌、同花色级牌对、小王对、大王对，必须更强才能反主。可以用同花色级牌对加固自己的单亮。每次亮主后至少留 ${FINAL_CALL_MS / 1000} 秒反主。王对定无主，无人亮主则由底牌定主。`,
            ),
          ],
          [
            t("Following suit, pairs and tractors", "跟牌、对子与拖拉机"),
            t(
              "Level cards and jokers are always trumps, even in no trump. Follow as many cards of the led suit as you hold and as many pairs as the lead requires and your hand allows. Adjacent pairs in one suit form a tractor, skipping the level rank. Equal off-suit level pairs are not adjacent. Following pairs need not be consecutive, but beating a tractor requires a matching tractor.",
              "级牌和王始终算主牌，无主时也一样。首家出哪一门，就尽量跟足那一门；首家出对子时，有对必须尽量跟对。同一门中相邻的对子组成拖拉机，顺序跳过级牌。不同花色的副级牌同大，不能连对。跟拖拉机时对子可以不相连，要压过它则必须出相同长度的拖拉机。",
            ),
          ],
          [
            t("Throwing", "甩牌"),
            t(
              "You can lead several groups from one suit together. The table checks the other hands. If another player can beat part of the throw, only the weakest beatable single or pair is played. There is no point penalty.",
              "首家可以把同一门的多组牌一起甩出。系统会检查其他三家的手牌。若有人能压过其中一组，则只出能被压过的最小单张或对子，不扣分。",
            ),
          ],
          [
            t("Scoring and levels", "得分与升级"),
            t(
              "Attackers need 80 points to take over. If they win the last trick, multiply the buried points by twice the number of cards led. At 0, 5–35, or 40–75 attacking points, defenders advance 3, 2, or 1 levels. At 80 the attackers take over, then gain one level per additional 40. The first team past ace wins the match.",
              "闲家拿到 80 分即可上台。闲家赢末墩时，底分乘以末墩首家出牌张数的两倍。闲家得 0 分、5～35 分、40～75 分，庄家分别升三、二、一级。闲家到 80 分上台，此后每多 40 分升一级。先打过 A 的一方赢得比赛。",
            ),
          ],
          [
            t("Seats, bots and reconnecting", "座位、机器人与重连"),
            t(
              "Bots fill open seats, even mid-round. Before a game, swap with a bot immediately or ask a player to trade. Moving clears readiness. The first player is room leader and can pass leadership. A connected player takes over if the leader disconnects. Ready up for a new match only. Reconnect in the same browser to reclaim your seat. After about 15 seconds offline a bot covers for you. Leaving releases your seat.",
              "空位由机器人补上，牌局中也能加入并接手。开赛前可直接和机器人换座，和真人换座需对方同意。换座会清除准备状态。首位入座者为桌主，可以转让桌主身份；掉线后由在线玩家接任。只需在新比赛开始前准备。掉线约 15 秒后由机器人代打，用同一浏览器重连即可接手。主动离座会释放座位。",
            ),
          ],
          [
            t("Timers, resets and saved games", "限时、重置与牌局记录"),
            t(
              "You have five minutes to bury and one minute per play. On timeout the bot makes one move. Turn on autoplay for continuous help. Any seated player can reset to level 2. Connected players stay seated, disconnected seats return to bots, and finished rounds are kept. Seated players can export completed games. The research dataset includes finished and reset human rounds, with deals, moves, player IDs and automatic play marked. Spectators see public cards only.",
              "扣底限时五分钟，每次出牌限时一分钟。超时后机器人代操作一次；开启托管则会持续代打。任何入座玩家都能重置，从 2 重新开始。在线玩家保留座位，掉线座位交还机器人，已完成的牌局会保留。入座玩家可导出已完成的牌局。真人牌局数据集收录已结束或重置的牌局，含发牌、操作和玩家编号，并标记自动代打。旁观者只能看到已公开的牌。",
            ),
          ],
        ].map(([title, body]) => (
          <details className="guide-topic" key={title}>
            <summary>{title}</summary>
            <p>{body}</p>
          </details>
        ))}
        </>}
        <button className="primary" onClick={close}>
          {t("Back to the table", "返回牌桌")} <ArrowRight size={17} />
        </button>
      </section>
    </div>
  );
}
const BOARDS = {
  shared: { path: "/", endpoint: "/api/table", label: ["Shared table", "公共牌桌"], icon: UsersRound },
  friends: { path: "/finding-friends", endpoint: "/api/finding-friends", label: ["Finding Friends", "找朋友"], icon: Flag },
  solo: { path: "/solo", endpoint: "/api/solo", label: ["Solo play", "单人练习"], icon: UserRound },
} as const;
type Board = keyof typeof BOARDS;

export default function ShengjiTable({ initialBoard = "shared" }: { initialBoard?: Board }) {
  const pathname = usePathname()?.replace(/\/$/, "");
  const board: Board = pathname == null ? initialBoard : pathname === BOARDS.friends.path ? "friends" : pathname === BOARDS.solo.path ? "solo" : "shared";
  const [rules, setRules] = useState(false);
  function switchTable(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const destination = event.currentTarget.pathname;
    if (destination !== location.pathname) history.pushState(null, "", destination);
  }
  const [language, setLanguage] = useState<TableLanguage>("en");
  const t = tableText(language);
  useEffect(() => {
    let saved = null;
    try {
      saved = localStorage.getItem(LANGUAGE_KEY);
    } catch {
      /* Use the browser language. */
    }
    setLanguage(preferredLanguage(saved, navigator.language));
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = BOARDS[board].label[language === "en" ? 0 : 1] + (language === "en" ? " · Shengji" : " · 升级");
  }, [language, board]);
  function changeLanguage() {
    const next = language === "en" ? "zh-CN" : "en";
    setLanguage(next);
    try {
      localStorage.setItem(LANGUAGE_KEY, next);
    } catch {
      /* Applies for this visit. */
    }
  }
  return (
    <TextContext.Provider value={t}>
      <main className="app-shell" data-release={RELEASE_ID}>
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark">升</span>
            <span>
              {t("Shengji", "升级")}
              <span className="brand-light">{t(" / table", " / 牌桌")}</span>
            </span>
          </div>
          <nav className="table-picker" data-board={board} aria-label={t("Choose a table", "选择牌桌")}>
            {Object.entries(BOARDS).map(([id, { path, label, icon: Icon }]) => (
              <a key={id} href={path} onClick={switchTable} aria-current={board === id ? "page" : undefined}>
                <Icon size={16} aria-hidden="true" /> {t(label[0], label[1])}
              </a>
            ))}
          </nav>
          <nav
            className="table-nav"
            aria-label={t("Table navigation", "牌桌导航")}
          >
            <button className="text-button" onClick={() => setRules(true)}>
              <HelpCircle size={17} /> {t("How to play", "玩法指南")}
            </button>
            <button
              className="language-button"
              onClick={changeLanguage}
              lang={language === "en" ? "zh-CN" : "en"}
            >
              <Languages size={15} /> {language === "en" ? "简体中文" : "English"}
            </button>
          </nav>
        </header>
        <Table key={board} board={board} rules={rules} setRules={setRules} />
      </main>
    </TextContext.Provider>
  );
}

function Table({ board, rules, setRules }: { board: Board; rules: boolean; setRules: (open: boolean) => void }) {
  const t = useContext(TextContext);
  const solo = board === "solo";
  const endpoint = BOARDS[board].endpoint;
  const resumeKey = board === "shared" ? RESUME_KEY : RESUME_KEY + "-" + board;
  const [room, setRoom] = useState<RoomView | null>(null),
    [name, setName] = useState(""),
    [selected, setSelected] = useState<number[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [friendDraft, setFriendDraft] = useState<{ game: number; calls: FriendChoice[] } | null>(null),
    [resetPrompt, setResetPrompt] = useState(false),
    [leaderTarget, setLeaderTarget] = useState(""),
    [connected, setConnected] = useState(true),
    [showHistory, setShowHistory] = useState(false),
    [trickReview, setTrickReview] = useState<{ duration: number } | null>(null),
    [autoplay, setAutoplay] = useState(false),
    [serverRelease, setServerRelease] = useState(""),
    [updating, setUpdating] = useState(false);
  const key = useRef(""),
    roomRef = useRef<RoomView | null>(null),
    connection = useRef<AbortController | null>(null),
    opening = useRef(true),
    hintedTurn = useRef(""),
    pending = useRef(false),
    lastVersion = useRef(-1),
    reloading = useRef(false),
    resume = useRef<UpdateResume | null>(null),
    lastUpdateAttempt = useRef(0),
    clientState = useRef({ selected, autoplay, name, showHistory });
  useEffect(() => {
    clientState.current = { selected, autoplay, name, showHistory };
  }, [selected, autoplay, name, showHistory]);
  useEffect(() => {
    if (!trickReview) return;
    const timer = setTimeout(() => {
      setTrickReview((active) => active === trickReview ? null : active);
    }, trickReview.duration);
    return () => clearTimeout(timer);
  }, [trickReview]);
  const saveResume = useCallback(() => {
    const view = roomRef.current;
    if (!view) return;
    const state = clientState.current;
    sessionStorage.setItem(
      resumeKey,
      JSON.stringify({
        ...state,
        savedAt: Date.now(),
        code: view.code,
        seat: view.you,
        gameId: view.game?.id ?? null,
        phase: view.game?.phase ?? null,
        ...(view.game?.phase === "play" && {
          trickNumber: view.game.tricks.length,
          trickSize: view.game.trick.length,
        }),
      } satisfies UpdateResume),
    );
  }, [resumeKey]);
  const accept = useCallback((v: RoomView) => {
    if (reloading.current || connection.current?.signal.aborted) return;
    if (roomRef.current?.code === v.code && v.version < lastVersion.current)
      return;
    const previous = roomRef.current;
    if (
      previous?.game?.id !== v.game?.id ||
      previous?.game?.tricks.length !== v.game?.tricks.length
    ) {
      const remaining = v.game?.trickDisplayRemainingMs ?? 0;
      setTrickReview(remaining > 0 ? { duration: remaining } : null);
    }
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
        sessionStorage.removeItem(resumeKey);
      } catch {
        /* Seat remains in localStorage. */
      }
    }
    setConnected(true);
  }, [resumeKey]);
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
        // An already submitted move belongs to its original table and may finish.
        signal: body ? undefined : connection.current?.signal,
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
    let active = true;
    const controller = new AbortController();
    connection.current = controller;
    opening.current = true;
    function getSeatKey() {
      const stored = localStorage.getItem("shengji-seat-key");
      if (stored) return stored;
      const created = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      localStorage.setItem("shengji-seat-key", created);
      return created;
    }
    async function connect() {
      try {
        // Two tabs can open different tables on a browser's first visit.
        const seatKey = navigator.locks
          ? await navigator.locks.request("shengji-seat-key", getSeatKey)
          : getSeatKey();
        if (!active) return;
        key.current = seatKey;
        try {
          resume.current = parseResume(sessionStorage.getItem(resumeKey));
          const attemptedAt = Number(sessionStorage.getItem(UPDATE_ATTEMPT_KEY));
          lastUpdateAttempt.current = Number.isFinite(attemptedAt) ? attemptedAt : 0;
        } catch {
          /* Reconnecting still works when session storage is unavailable. */
        }
        setName(localStorage.getItem("shengji-name") || "");
        if (location.search)
          history.replaceState(null, "", location.pathname + location.hash);
      } catch {
        if (active) setError("Browser storage is required to preserve your seat. Enable it and reload.");
        return;
      }
      try {
        const view = await request(endpoint);
        if (active) accept(view);
      } catch {
        if (active) setConnected(false);
      } finally {
        if (active) opening.current = false;
      }
    }
    void connect();
    return () => {
      active = false;
      controller.abort();
      try {
        if (!reloading.current) saveResume();
      } catch {
        /* Gameplay still reconnects if session storage is unavailable. */
      }
    };
  }, [request, accept, endpoint, resumeKey, saveResume]);
  const act = useCallback(
    async (body: Record<string, unknown>, silent = false) => {
      if (connection.current?.signal.aborted || reloading.current || pending.current || !roomRef.current) return;
      pending.current = true;
      if (!silent) setBusy(true);
      try {
        if (!silent) setError("");
        if (body.type === "join")
          localStorage.setItem("shengji-name", name.trim());
        const send = (version: number) =>
          request(endpoint, { ...body, version });
        let v: RoomView;
        try {
          v = await send(roomRef.current.version);
        } catch (e) {
          if (
            connection.current?.signal.aborted ||
            (e as Error & { status?: number }).status !== 409 ||
            silent ||
            [
              "configure-game",
              "add-seat",
              "remove-seat",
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
          const latest = await request(endpoint);
          accept(latest);
          if (connection.current?.signal.aborted) return;
          v = await send(latest.version);
        }
        accept(v);
        if (body.cards) setSelected([]);
        if (body.type === "reset" || body.type === "restart")
          setResetPrompt(false);
      } catch (e) {
        if (connection.current?.signal.aborted) return;
        if (!silent) setError((e as Error).message);
        request(endpoint)
          .then(accept)
          .catch(() => setConnected(false));
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
    [request, accept, name, endpoint],
  );
  useEffect(() => {
    let active = true;
    let polling = false;
    const timer = setInterval(async () => {
      if (opening.current || reloading.current || pending.current || polling || !key.current)
        return;
      polling = true;
      try {
        const v = await request(endpoint);
        if (!active) return;
        accept(v);
        if ((v.needsPresenceSync || v.game?.needsTick) && v.you >= 0)
          await act({ type: "tick" }, true);
        if (
          active && autoplay &&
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
  }, [request, accept, act, autoplay, endpoint]);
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
        saveResume();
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
  }, [serverRelease, saveResume]);
  async function download(humanGames = false) {
    try {
      type Archive = {
        format: string;
        version: number;
        rounds: unknown[];
        nextCursor?: string | null;
      };
      const v = await request<Archive>(
        endpoint + (humanGames ? "?export=human" : "?export=all"),
      );
      while (v.nextCursor) {
        const page = await request<Archive>(
          endpoint + "?export=human&after=" + encodeURIComponent(v.nextCursor),
        );
        v.rounds.push(...page.rounds);
        v.nextCursor = page.nextCursor;
      }
      delete v.nextCursor;
      const a = document.createElement("a");
      const u = URL.createObjectURL(
        new Blob([JSON.stringify(v, null, 2)], { type: "application/json" }),
      );
      a.href = u;
      a.download = humanGames
        ? "shengji-human-games.json"
        : "shengji-games.json";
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
  const turnId = g
    ? [room?.code, g.id, you, g.tricks.length, g.trick.length].join("/")
    : "";
  function suggest() {
    if (!g) return;
    hintedTurn.current = turnId;
    try {
      localStorage.setItem("shengji-hint-turn", turnId);
    } catch {
      /* Keep the in-memory marker when browser storage is unavailable. */
    }
    setSelected(g.suggested);
  }
  function consultedHint() {
    if (hintedTurn.current === turnId) return true;
    try {
      return localStorage.getItem("shengji-hint-turn") === turnId;
    } catch {
      return undefined;
    }
  }
  const canBury = !!g && g.phase === "bury" && you === g.dealer && myTurn;
  const nameAt = (seat: number) =>
    solo && seat === you ? t("You", "你") : seatName(room?.seats[seat], t);
  const leadershipTargets =
    room?.seats.flatMap((player, seat) =>
      player?.kind === "human" && !player.disconnected && seat !== you
        ? [{ name: player.name, seat }]
        : [],
    ) ?? [];
  const friends = board === "friends" || room?.mode === "friends";
  const players = room?.seats.length ?? (board === "friends" ? 3 : 4);
  // Calls already announced in a saved round remain in force through scoring.
  const callCount = g?.friends?.calls.length || friendCount(players);
  const dealerAlone = friends && callCount === 0;
  const canEditSeats = friends && room?.host && !g;
  const addAndJoinLabel = t("Add seat and join", "加座并入座");
  const size = tableSize(players);
  const position = (seat: number) => FORMATIONS[players][(seat - anchor + players) % players];
  const attackSide = g ? 1 - sideOf(g, g.dealer) : 1;
  const teamNames = [0, 1].map((team) =>
    (room?.seats.flatMap((_, seat) => (g ? sideOf(g, seat) : seat % 2) === team ? [nameAt(seat)] : []) ?? []).join(" + "),
  );
  const calls = g?.friends && canBury && callCount > 0
    ? friendDraft?.game === g.id ? friendDraft.calls : suggestedFriends(g.hand, g.trump, players)
    : [];
  const duplicateCalls = new Set(calls.map((c) => c.face + "/" + c.occurrence)).size !== calls.length;
  function editCall(index: number, change: Partial<FriendChoice>) {
    if (g) setFriendDraft({ game: g.id, calls: calls.map((c, i) => i === index ? { ...c, ...change } : c) });
  }
  const waitingForBury = g?.phase === "bury" && !canBury;
  const dealerName = g ? nameAt(g.dealer) : t("the dealer", "庄家");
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
    if (canBury) return staged.length <= size.bottom;
    return g.phase === "play" && canCompletePlay(g.hand, staged, lead, trump);
  };
  const completedTrick = trickReview ? g?.tricks.at(-1) : undefined;
  const displayed = completedTrick?.plays ?? g?.trick ?? [];
  const winningSeat = completedTrick?.winner ??
    (g?.trick.length ? winner(g.trick, g.trump) : null);
  const winningLabel = completedTrick
    ? t("Won trick", "赢得此墩")
    : t("Currently Winning", "暂时领先");
  const phaseText = !room
    ? t("Connecting to the table…", "正在连接牌桌…")
    : !g
      ? t("Waiting for players", "等待玩家")
      : g.phase === "dealing"
        ? t(`Dealing · ${g.dealt}/${size.hand} cards`, `发牌中 · ${g.dealt}/${size.hand} 张`)
        : g.phase === "calling"
          ? t(
              `Final calls · ${g.callRemaining}s`,
              `最后亮主 · ${g.callRemaining} 秒`,
            )
          : g.phase === "bidding"
            ? t("Declare trump", "亮主")
            : g.phase === "bury"
              ? canBury
                ? t("Set the bottom", "扣底")
                : t(
                    `Waiting for ${dealerName} to bury`,
                    `等待${dealerName}扣底`,
                  )
              : g.phase === "complete"
                ? t("Round complete", "本局结束")
                : myTurn
                  ? t("Your turn", "轮到你了")
                  : t(`${nameAt(g.turn)} to play`, `轮到${nameAt(g.turn)}出牌`);
  const handGroups = g
    ? ["T", ...SUITS]
        .map((s) => ({
          s,
          cards: g.hand.filter((c) => effectiveSuit(c, g.trump) === s),
        }))
        .filter((x) => x.cards.length)
    : [];
  const ledSuit = lead.length ? effectiveSuit(lead[0], trump) : null;
  const ledSuitName =
    ledSuit === "T"
      ? t("trump", "主牌")
      : ledSuit
        ? SYMBOL[ledSuit as keyof typeof SYMBOL]
        : "";
  const following =
    handGroups.find((group) => group.s === ledSuit)?.cards.length ?? 0;
  const handStage = isCalling
    ? 0
    : g?.phase === "bury"
      ? 1
      : g?.phase === "play"
        ? 2
        : 3;
  const totalTaken = g?.points.reduce((a, b) => a + b, 0) || 0;
  return (
    <>
      {rules && <Rules solo={solo} friends={friends} players={players} callCount={callCount} close={() => setRules(false)} />}
      {updating && (
        <div className="update-overlay">
          <div className="update-notice" role="status">
            <LoaderCircle className="spin" size={18} />
            {t(
              "Updating… Your seat and game will reconnect automatically.",
              "正在更新… 即将自动回到你的座位和当前牌局。",
            )}
          </div>
        </div>
      )}

      <div className="workspace in-room">
        <aside className="sidebar">
          <div className="sidebar-heading">
            <h1>
              {board === "friends" ? t("Finding Friends", "找朋友") : solo ? t("Your solo table", "单人牌桌") : you < 0
                ? t("Join the table", "加入牌桌")
                : t("Your table", "我的牌桌")}
            </h1>
            <p>
              {dealerAlone ? t("The dealer plays alone against the other two players.", "庄家独自对战另外两位玩家。") : friends ? t("Called cards reveal the dealer’s partners.", "打出指定牌的玩家成为庄家搭档。") : solo ? t("Play with one bot partner and two bot opponents.", "和一位机器人搭档，对战两位机器人。") : t(
                "Partners sit opposite. Bots fill the open seats.",
                "对面是你的搭档，空位由机器人补上。",
              )}
            </p>
          </div>
          {room && (
            <>
              <div
                className={`connection table-connection ${connected ? "" : "offline"}`}
              >
                <span className="live-dot" />
                {connected
                  ? t("Table connected", "已连接牌桌")
                  : t("Reconnecting…", "正在重连…")}
              </div>
              {you < 0 && (
                <form
                  id="join-table"
                  className="entry-panel"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (
                      !busy &&
                      name.trim() &&
                      room.canJoin
                    )
                      act({ type: "join", name, addSeatIfFull: room.canAddSeatAndJoin });
                  }}
                >
                  <label htmlFor="join-name">
                    {t("Your name", "你的昵称")}
                  </label>
                  <input
                    id="join-name"
                    required
                    pattern={".*\\S.*"}
                    value={name}
                    maxLength={24}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("Your nickname", "输入昵称")}
                    autoComplete="nickname"
                  />
                  <button
                    className="primary"
                    disabled={
                      busy ||
                      !name.trim() ||
                      !room.canJoin
                    }
                    type="submit"
                  >
                    {!room.canJoin
                      ? t("Table is full", "座位已满")
                      : room.canAddSeatAndJoin ? addAndJoinLabel : t("Join game", "入座")}{" "}
                    <ArrowRight size={17} />
                  </button>
                  <p className="join-help">
                    {room.canAddSeatAndJoin
                      ? t("Join in a new seat. Everyone already seated keeps their place.", "加座即可加入，已入座的玩家保留原位。")
                      : !room.canJoin
                        ? t("All seats are taken. You can watch the game.", "座位已满，你可以在这里旁观。")
                      : g && g.phase !== "complete"
                        ? t(
                            "Take over a bot and continue with its current hand.",
                            "入座后，你将接手机器人当前的手牌。",
                          )
                        : t(
                            "You’ll replace a bot. Friends can join whenever they’re ready.",
                            "你将接替一个机器人，朋友也可以随后加入。",
                          )}
                  </p>
                  <p className="join-help">
                    {t(
                      "Human games are recorded for research. Seated players can export deals and moves after a round ends or is reset. The dataset uses player IDs.",
                      "有真人参与的牌局将用于研究。入座玩家可在结束或重置后导出发牌和操作记录；数据集以玩家编号标识。",
                    )}
                  </p>
                </form>
              )}
              {dealerAlone ? null : friends ? <section className="score-panel friends-calls" aria-label={t("Friend calls", "叫朋友牌")}>
                <div className="section-label">{t("Friend calls", "叫朋友牌")} <Flag size={14} /></div>
                {g?.friends?.calls.length ? g.friends.calls.map((c) => <div className="friend-call" key={c.face + "/" + c.occurrence}>
                  <strong>{cardName(c.face * 2)} <small>{t(`copy ${c.occurrence}`, `第 ${c.occurrence} 张`)}</small></strong>
                  <span>{c.seat !== null ? nameAt(c.seat) : g.phase === "complete" ? t("Unclaimed", "无人应叫") : t("Unrevealed", "待揭晓")}</span>
                </div>) : <p>{t("The dealer calls friends when burying the bottom.", "庄家扣底时指定朋友牌。")}</p>}
              </section> : (
              <section className="score-panel">
                <div className="section-label">
                  {t("THE PARTNERSHIPS", "搭档与级数")} <Flag size={14} />
                </div>
                {[0, 1].map((team) => (
                  <div className={`team-row team-${team}`} key={team}>
                    <span className="team-dot" />
                    <div className="team-name">
                      <strong>{teamNames[team]}</strong>
                    </div>
                    <div className="level">
                      <small>{t("LEVEL", "级数")}</small>
                      <strong>
                        {rankName(Math.min(g?.levels[team] || 2, 14))}
                      </strong>
                    </div>
                  </div>
                ))}
              </section>
              )}
              <details className="table-settings">
                <summary>
                  <Settings2 size={16} />
                  {t("Table controls", "牌桌管理")}
                  <ChevronDown size={15} />
                </summary>
                <section
                  className="leader-panel"
                  aria-label={t("Room leadership", "桌主设置")}
                >
                  <p>
                    <span className="label">{t("ROOM LEADER", "桌主")}</span>
                    <strong>
                      {room.leaderSeat >= 0
                        ? nameAt(room.leaderSeat)
                        : t("First player to join", "首位入座的玩家")}
                      {room.host ? t(" (you)", "（你）") : ""}
                    </strong>
                  </p>
                  {room.host && leadershipTargets.length > 0 && (
                    <>
                      <label htmlFor="leader-target">
                        {t("Pass leadership to", "转让桌主给")}
                      </label>
                      <div className="leader-transfer">
                        <select
                          id="leader-target"
                          value={leaderTarget}
                          disabled={busy}
                          onChange={(e) => setLeaderTarget(e.target.value)}
                        >
                          <option value="">
                            {t("Choose a player", "选择玩家")}
                          </option>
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
                          {t("Pass leadership", "转让桌主")}
                        </button>
                      </div>
                    </>
                  )}
                </section>
                <section
                  className="leader-panel bot-setting"
                  aria-label={t("Table bots", "本桌机器人")}
                >
                  {!friends && room.host && (!g || g.phase === "complete") ? (
                    <>
                      <label className="label" htmlFor="table-bots">
                        {t("Table bots", "本桌机器人")}
                      </label>
                      <select
                        id="table-bots"
                        value={room.botStyle}
                        disabled={busy}
                        onChange={(e) =>
                          act({
                            type: "set-bot-style",
                            style: e.target.value,
                          })
                        }
                      >
                        <option value="v1">V1</option>
                        <option value="v2">
                          {t("V2 · Partnership", "V2 · 搭档策略")}
                        </option>
                        <option value="heuristic">
                          {t("Heuristic", "规则型")}
                        </option>
                      </select>
                    </>
                  ) : (
                    <p>
                      <span className="label">
                        {t("Table bots", "本桌机器人")}
                      </span>
                      <strong>
                        {room.botStyle === "heuristic"
                          ? t("Heuristic", "规则型")
                          : room.botStyle === "v2"
                            ? t("V2 · Partnership", "V2 · 搭档策略")
                            : "V1"}
                      </strong>
                    </p>
                  )}
                </section>
                {you >= 0 && room.participant && (
                  <p className="join-help">
                    {t("My research ID", "我的研究编号")}{" "}
                    <code>{room.participant}</code>
                  </p>
                )}
                <div className="sidebar-actions">
                  {you >= 0 && (
                    <button
                      className="text-button"
                      onClick={() => download(true)}
                    >
                      <Download size={16} />{" "}
                      {t("Export human games", "导出真人牌局")}
                    </button>
                  )}
                  {room.canExport && (
                    <button className="text-button" onClick={() => download()}>
                      <Download size={16} /> {t("Export games", "导出牌局")}
                    </button>
                  )}
                  {!solo && you >= 0 && (
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() => act({ type: "leave" })}
                    >
                      {t("Leave seat · bot takes over", "离座并交由机器人接手")}
                    </button>
                  )}
                  {you >= 0 && !resetPrompt && (
                    <button
                      className="game-reset-button"
                      disabled={busy}
                      onClick={() => setResetPrompt(true)}
                    >
                      <RotateCcw size={16} /> {t("Reset game", "重置比赛")}
                    </button>
                  )}
                </div>
                {you >= 0 && resetPrompt && (
                  <section className="reset-confirmation" role="alert">
                    <strong>
                      {g
                        ? t("Reset this game?", "重置这场比赛？")
                        : t("Reset this table?", "重置牌桌？")}
                    </strong>
                    <p>
                      {g
                        ? t(
                            "The hand will end and be recorded as interrupted. ",
                            "本局将结束，并记为中断牌局。",
                          )
                        : ""}
                      {t(
                        "Connected players keep their seats. Bots replace disconnected players. Finished rounds stay saved. Everyone readies up again at level 2.",
                        "在线玩家保留座位，掉线玩家由机器人替换。已完成的牌局会保留，所有人重新准备，从 2 开始。",
                      )}
                    </p>
                    <div>
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => setResetPrompt(false)}
                      >
                        {t("Cancel", "取消")}
                      </button>
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => act({ type: "reset" })}
                      >
                        {t("Reset game", "重置比赛")}
                      </button>
                    </div>
                  </section>
                )}
              </details>
              {g && (
                <a
                  className="history-link"
                  href="#trick-history"
                  onClick={() => setShowHistory(true)}
                >
                  <RotateCcw size={15} />
                  {t("Trick history", "出牌记录")}
                </a>
              )}
            </>
          )}
        </aside>
        <section className="game-area">
          <div className="table-toolbar">
            <div>
              <span className="table-title">
                {solo ? t("Your solo table", "单人牌桌") : board === "friends" ? t("Finding Friends table", "找朋友牌桌") : t("The shared table", "公共牌桌")}
              </span>
              <span className="mode-tag">
                {g
                  ? t(`Round ${g.round}`, `第 ${g.round} 局`)
                  : friends ? t("Finding Friends", "找朋友") : t("FOUR-PLAYER SHENGJI", "四人升级")}
              </span>
            </div>
            {g && you >= 0 && g.phase !== "complete" && (
              <a className="jump-hand" href="#your-hand">
                {t("Go to my hand", "查看手牌")} ↓
              </a>
            )}
            <div className="trump-chip">
              {g && !isCalling ? (
                <>
                  <span>{t("TRUMP", "主牌")}</span>
                  <b
                    className={
                      trump.suit === "H" || trump.suit === "D" ? "red" : ""
                    }
                  >
                    {trump.suit ? SYMBOL[trump.suit] : t("NT", "无主")}
                  </b>
                  <strong>{rankName(trump.rank)}</strong>
                </>
              ) : (
                <>
                  <span>{t(`${size.decks * 54} CARDS`, `${size.decks * 54} 张`)}</span>
                  <span className="chip-divider" />
                  {t(`${size.decks} DECKS`, `${size.decks} 副牌`)}
                </>
              )}
            </div>
          </div>
          {g && (
            <ol
              className="round-progress"
              aria-label={t("Round progress", "本局进度")}
            >
              {[
                t("Deal & call", "发牌亮主"),
                t("Bury", "庄家扣底"),
                t("Play tricks", "出牌"),
                t("Score", "结算"),
              ].map((label, i) => (
                <li
                  key={i}
                  className={i < handStage ? "done" : undefined}
                  aria-current={i === handStage ? "step" : undefined}
                >
                  {i < handStage ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <span className="progress-dot" />
                  )}
                  {label}
                </li>
              ))}
            </ol>
          )}
          {!g &&
            room?.swapRequests?.map((swap) => {
              const other = nameAt(swap.incoming ? swap.fromSeat : swap.toSeat);
              return (
                <section
                  className="swap-request"
                  aria-label={t("Seat swap request", "换座请求")}
                  key={swap.id}
                >
                  <div role="status">
                    <strong>
                      {swap.incoming
                        ? t(
                            `${other} wants to swap seats.`,
                            `${other}想和你换座。`,
                          )
                        : t("Swap requested", "已请求换座")}
                    </strong>
                    <p>
                      {swap.incoming
                        ? t(
                            "Accept to exchange your seats before the game starts.",
                            "同意后，你们会在开局前交换座位。",
                          )
                        : t(
                            `Waiting for ${other} to accept.`,
                            `等待${other}同意。`,
                          )}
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
                          {t("Decline", "拒绝")}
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
                          {t("Accept swap", "同意换座")}
                        </button>
                      </>
                    ) : (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          act({
                            type: "cancel-seat-swap",
                            requestId: swap.id,
                          })
                        }
                      >
                        {t("Cancel request", "撤回请求")}
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          {room?.host && !g && solo && (
            <section className="game-setup" aria-label={t("Game setup", "开局设置")}>
              <label>{t("Game mode", "玩法")}
                <select aria-label={t("Game mode", "玩法")} value={room.mode} disabled={busy}
                  onChange={(e) => act({ type: "configure-game", mode: e.target.value, players: 4 })}>
                  <option value="classic" disabled={room.seats.filter((p) => p?.kind === "human").length > 4}>{t("Fixed partners", "固定搭档")}</option>
                  <option value="friends">{t("Finding Friends", "找朋友")}</option>
                </select>
              </label>
            </section>
          )}
          {solo && room && !g && (
            <section className="ready-panel">
              <div>
                <strong>{t(`${players - 1} bots are ready.`, `${players - 1} 位机器人已就位。`)}</strong>
                <p>{t("Return here in the same browser to resume. Rounds are recorded for research.", "在同一浏览器中可返回续玩。牌局将记录用于研究。")}</p>
              </div>
              <button className="primary" disabled={busy || !room.canStart} onClick={() => act({ type: "start" })}>
                {t("Start solo game", "开始单人游戏")} <ArrowRight size={16} />
              </button>
            </section>
          )}
          {room?.requiresReady && you >= 0 && (
            <section
              className="ready-panel"
              aria-label={t("Player readiness", "玩家准备状态")}
            >
              <div role="status">
                <strong>
                  {room.allReady
                    ? t("Everyone is ready.", "全员已准备")
                    : room.seats[you]?.ready
                      ? t("Waiting for the other players", "等待其他玩家准备")
                      : t("Ready to play?", "准备好了吗？")}
                </strong>
                <p>
                  {
                    room.seats.filter((s) => s?.kind === "human" && s.ready)
                      .length
                  }
                  /{room.seats.filter((s) => s?.kind === "human").length}{" "}
                  {t(
                    "players ready · Bots are always ready.",
                    "人已准备 · 机器人自动准备。",
                  )}
                  {room.allReady
                    ? t(" The room leader can start.", "桌主可以开始了。")
                    : t(
                        " Every player must be ready and connected.",
                        "所有真人玩家都需在线并准备。",
                      )}
                </p>
              </div>
              <div className="ready-actions">
                {room.host && room.canStart && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => act({ type: "start" })}
                  >
                    {g ? t("New match", "新比赛") : t("Start game", "开始比赛")}{" "}
                    <ArrowRight size={16} />
                  </button>
                )}
                <button
                  className={room.seats[you]?.ready ? "secondary" : "primary"}
                  disabled={busy}
                  aria-pressed={room.seats[you]?.ready ?? false}
                  onClick={() =>
                    act({ type: "ready", ready: !room.seats[you]?.ready })
                  }
                >
                  {room.seats[you]?.ready
                    ? t("Cancel ready", "取消准备")
                    : t("Ready", "准备")}
                </button>
              </div>
            </section>
          )}
          <div className="felt-table" data-players={players}>
            <div className="felt-line" />
            <div className="table-watermark">
              升<br />
              <span>{t("SHENGJI", "升级")}</span>
            </div>
            {room && room.seats.map((player, seat) => {
              const active =
                  !!g &&
                  !liveCalling &&
                  g.turn === seat &&
                  g.phase !== "complete",
                playerRole =
                  player?.kind === "human"
                    ? room?.leaderSeat === seat
                      ? t("Room leader", "桌主")
                      : g
                        ? ""
                        : t("Player", "玩家")
                    : player?.kind === "v2"
                      ? t("V2 bot", "V2 机器人")
                      : player?.kind === "v1"
                        ? t("V1 bot", "V1 机器人")
                        : player?.kind === "random"
                          ? t("Random bot", "随机机器人")
                          : t("Heuristic bot", "规则型机器人"),
                playerDetails = [
                  playerRole,
                  g
                    ? t(
                        `${g.handCounts[seat]} ${g.handCounts[seat] === 1 ? "card" : "cards"}`,
                        `${g.handCounts[seat]} 张手牌`,
                      )
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ");
              return (
                <div
                  key={seat}
                  className={`seat ${position(seat)} ${active ? "active" : ""} ${player?.disconnected ? "disconnected" : ""} ${active && g.turnRemaining !== null && g.turnRemaining <= 10 ? "urgent" : ""}`}
                  role="group"
                  aria-label={[
                    nameAt(seat),
                    player?.disconnected &&
                      t("disconnected, bot covering", "已掉线，机器人代打"),
                    active &&
                      (g.phase === "bury"
                        ? t("burying the bottom", "正在扣底")
                        : t("current turn", "当前回合")),
                    seat === winningSeat && winningLabel,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  {canEditSeats && players > 3 && player && player.kind !== "human" ? (
                    <button
                      type="button"
                      className="avatar remove-seat"
                      disabled={busy}
                      aria-label={t(`Remove seat ${seat + 1}, ${nameAt(seat)}`, `移除 ${seat + 1} 号座位（${nameAt(seat)}）`)}
                      title={t(`Remove ${nameAt(seat)}’s seat`, `移除${nameAt(seat)}的座位`)}
                      onClick={() => act({ type: "remove-seat", seat })}
                    ><Minus size={18} aria-hidden="true" /></button>
                  ) : (
                    <div className={`avatar ${player?.kind === "human" ? "human" : ""}`}>
                      {player?.kind === "human" ? player.name.slice(0, 1).toUpperCase()
                        : player ? <Zap size={18} /> : <Plus size={19} />}
                    </div>
                  )}
                  <div className="seat-info">
                    <strong className="player-name">
                      <span
                        className="player-name-text"
                        title={player ? nameAt(seat) : undefined}
                      >
                        {player ? nameAt(seat) : t("Open seat", "空位")}
                      </span>
                      {player && (
                        <span className="player-level">
                          ({rankName(player.level)})
                        </span>
                      )}
                      {seat === you && (
                        <span className="you-tag">{t("YOU", "你")}</span>
                      )}
                    </strong>
                    {g?.friends?.calls.some((c) => c.seat === seat) && seat !== g.dealer && <span className="friend-badge">{t("Friend", "搭档")}</span>}
                    {player?.disconnected && (
                      <span
                        className="seat-offline"
                        title={t(
                          "Seat reserved. Control returns when this player reconnects.",
                          "已保留座位，重连后可继续操作。",
                        )}
                      >
                        <WifiOff size={11} aria-hidden="true" />
                        <span>
                          {t("Disconnected", "已掉线")}
                          <br />
                          <b>{t("Bot covering", "机器人代打")}</b>
                        </span>
                      </span>
                    )}
                    <span>
                      {player
                        ? playerDetails
                        : t("Invite a friend or add a bot", "可邀请朋友入座")}
                    </span>
                    {active && (
                      <div className="seat-turn">
                        <span className="seat-turn-label">
                          {player?.disconnected
                            ? g.phase === "bury"
                              ? t("Bot burying", "机器人扣底中")
                              : t("Bot playing", "机器人出牌中")
                            : g.phase === "bury"
                              ? t("Burying", "扣底中")
                              : g.phase === "bidding"
                                ? t("Calling", "亮主中")
                                : seat === you
                                  ? t("Your turn", "轮到你了")
                                  : t("To play", "待出牌")}
                        </span>
                        {g.turnRemaining !== null && (
                          <span
                            className={`turn-clock ${g.turnRemaining <= 10 ? "urgent" : ""}`}
                            role="timer"
                            aria-live="off"
                            aria-label={t(
                              `${nameAt(seat)}: ${g.turnRemaining} seconds until autoplay`,
                              `${nameAt(seat)}还有 ${g.turnRemaining} 秒，超时后自动代打`,
                            )}
                            title={t(
                              "A legal move is played automatically when this timer reaches zero.",
                              "倒计时结束后系统将代为操作一次。",
                            )}
                          >
                            {g.turnRemaining === 0
                              ? t("Auto…", "代打中…")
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
                        {player.ready
                          ? t("Ready", "已准备")
                          : t("Not ready", "未准备")}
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
                        aria-label={t(
                          `Take seat ${seat + 1}`,
                          `坐到 ${seat + 1} 号位`,
                        )}
                        onClick={() => act({ type: "join", name, seat })}
                      >
                        {t("Take seat", "入座")}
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
                            ? t(
                                `Request seat swap with ${nameAt(seat)}`,
                                `请求和${nameAt(seat)}换座`,
                              )
                            : t(
                                `Switch to seat ${seat + 1}, swapping with ${nameAt(seat)}`,
                                `和${nameAt(seat)}换到 ${seat + 1} 号位`,
                              )
                        }
                        onClick={() => act({ type: "switch-seat", seat })}
                      >
                        {player.kind === "human"
                          ? player.swapPending
                            ? t("Swap pending", "等待回应")
                            : t("Request swap", "请求换座")
                          : t("Sit here", "坐这里")}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {!room ? (
              <div className="table-loading" role="status">
                <LoaderCircle className="spin" size={18} aria-hidden="true" />
                {connected
                  ? t("Opening the table…", "正在打开牌桌…")
                  : t("Reconnecting…", "正在重新连接牌桌…")}
              </div>
            ) : !g ? (
              <div className="table-welcome">
                <h2>
                  {friends ? t("Finding Friends", "找朋友") : you >= 0
                    ? t("Your partner", "你的搭档")
                    : t("Choose a seat", "选择座位")}
                </h2>
                <p>
                  {friends ? t(`${players} players · ${size.decks} decks`, `${players} 人 · ${size.decks} 副牌`) : you >= 0
                    ? nameAt((you + 2) % 4)
                    : t(
                        "Bots are ready. Friends can join anytime.",
                        "机器人已就位，朋友可随时加入。",
                      )}
                  <br />
                  {dealerAlone ? t("One dealer against two attackers.", "一位庄家对战两位闲家。") : friends ? t("Partners are revealed during play.", "搭档将在出牌时揭晓。") : you >= 0
                    ? t(
                        "Switch seats before the game to change partners.",
                        "开赛前可通过换座选择搭档。",
                      )
                    : t(
                        "Take a seat opposite your partner.",
                        "坐在朋友对面即可成为搭档。",
                      )}
                </p>
                {canEditSeats && players < 6 && (
                  <button type="button" className="light-button board-add-seat" disabled={busy}
                    onClick={() => act({ type: "add-seat" })}>
                    <Plus size={15} aria-hidden="true" /> {t("Add seat", "加座")}
                  </button>
                )}
                {room.canAddSeatAndJoin ? (
                  <button type="submit" form="join-table" className="light-button board-add-seat join-shortcut" disabled={busy}>
                    <Plus size={15} aria-hidden="true" /> {addAndJoinLabel}
                  </button>
                ) : you < 0 && room.canJoin && (
                  <a className="light-button join-shortcut" href="#join-name">
                    {t("Choose a nickname to join", "输入昵称入座")}{" "}
                    <ArrowRight size={15} />
                  </a>
                )}
              </div>
            ) : g.phase === "complete" && !completedTrick ? (
              <div className="table-welcome result">
                <span className="eyebrow">
                  {g.result?.matchWinner !== null
                    ? t("MATCH COMPLETE", "比赛结束")
                    : t("ROUND COMPLETE", "本局结束")}
                </span>
                <h2>
                  {t(
                    `${teamNames[g.result!.winner]} win.`,
                    `${teamNames[g.result!.winner]} 获胜`,
                  )}
                </h2>
                <p>
                  {t(
                    `${g.result!.points} attacking points · ${g.result!.kittyBonus} from the bottom`,
                    `闲家得 ${g.result!.points} 分，含底分 ${g.result!.kittyBonus} 分`,
                  )}
                  <br />
                  {g.result!.advance
                    ? t(
                        `Up ${g.result!.advance} level${g.result!.advance === 1 ? "" : "s"}.`,
                        `升 ${g.result!.advance} 级。`,
                      )
                    : t("A new team takes the lead.", "闲家上台。")}
                </p>
                {room.host && !room.requiresReady && (
                  <button
                    className="light-button"
                    disabled={busy || !room.canStart}
                    onClick={() => act({ type: "start" })}
                  >
                    {g.result?.matchWinner != null ? t("New match", "新比赛") : t("Next round", "下一局")} <ArrowRight size={16} />
                  </button>
                )}
              </div>
            ) : isCalling ? (
              <div className="table-welcome bidding">
                <span className="eyebrow">
                  {t(
                    `Playing ${rankName(g.trump.rank)}s`,
                    `本局打 ${rankName(g.trump.rank)}`,
                  )}
                </span>
                <h2>
                  {g.bid
                    ? t(
                        `${g.bid.suit ? SYMBOL[g.bid.suit] : "No-trump"} declared`,
                        g.bid.suit
                          ? `已亮主 ${SYMBOL[g.bid.suit]}`
                          : "已亮无主",
                      )
                    : t("Call your suit.", "亮主")}
                </h2>
                {g.bid ? (
                  <>
                    <MiniCards cards={g.bid.cards} />
                    <p>
                      {nameAt(g.bid.seat)}
                      {g.phase === "dealing"
                        ? t(` · Dealing ${g.dealt}/${size.hand}`, ` · 发牌 ${g.dealt}/${size.hand}`)
                        : g.phase === "calling"
                          ? t(
                              ` · Final calls: ${g.callRemaining}s`,
                              ` · 最后亮主 ${g.callRemaining} 秒`,
                            )
                          : t(
                              ` · ${g.passes} of 3 passes`,
                              ` · 已有 ${g.passes}/3 家跳过`,
                            )}
                    </p>
                  </>
                ) : (
                  <p>
                    {g.phase === "dealing"
                      ? t(`Dealing ${g.dealt}/${size.hand}`, `发牌 ${g.dealt}/${size.hand}`)
                      : g.phase === "calling"
                        ? t(
                            `Final calls: ${g.callRemaining}s`,
                            `最后亮主 ${g.callRemaining} 秒`,
                          )
                        : t(
                            "A level card calls its suit.",
                            "可以用级牌亮出主花色。",
                          )}
                    <br />
                    {t(
                      "Flip a valid call anytime. A matching pair can overcall.",
                      "发牌时可随时亮主，同花色级牌对可反单亮。",
                    )}
                  </p>
                )}
              </div>
            ) : g.phase === "bury" ? (
              <div className="table-welcome">
                <span className="eyebrow">
                  {t("THE BOTTOM", "底牌")}
                </span>
                <h2>
                  {g.dealer === you
                    ? t("Make room.", "请扣底")
                    : t("Setting the bottom.", "庄家扣底中")}
                </h2>
                <p>
                  {g.dealer === you
                    ? t(`Choose ${size.bottom} cards to bury.`, `请选择 ${size.bottom} 张手牌扣底。`)
                    : t(
                        `${dealerName} is choosing ${size.bottom} cards to bury.`,
                        `${dealerName}正在选 ${size.bottom} 张牌扣底。`,
                      )}
                  <br />
                  {t(
                    "The last trick could bring them back.",
                    "闲家赢末墩即可抠底得分。",
                  )}
                </p>
              </div>
            ) : (
              <div className="trick-zone">
                <div
                  className="table-score"
                  role="status"
                  aria-label={t(
                    `${teamNames[attackSide]} attacking points: ${g.points[attackSide]} out of ${size.target}`,
                    `闲家 ${teamNames[attackSide]} 已得 ${g.points[attackSide]} 分，目标 ${size.target} 分`,
                  )}
                >
                  <span>{t("ATTACKING POINTS", "闲家得分")}</span>
                  <strong>
                    {g.points[attackSide]}
                    <small> / {size.target}</small>
                  </strong>
                  <span className="attacking-team">
                    {teamNames[attackSide]}
                  </span>
                </div>
                {displayed.map((p) => (
                  <div
                    className={`trick-play ${position(p.seat)} ${p.seat === winningSeat ? "winning-play" : ""}`}
                    key={`${g.tricks.length - (completedTrick ? 1 : 0)}-${p.seat}`}
                    data-completed={completedTrick ? true : undefined}
                    style={trickReview ? { animationDelay: `${trickReview.duration - 180}ms` } : undefined}
                    role="group"
                    aria-label={
                      t(
                        `${nameAt(p.seat)}\u2019s play`,
                        `${nameAt(p.seat)}出的牌`,
                      ) + (p.seat === winningSeat ? ` · ${winningLabel}` : "")
                    }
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
                  ? t(
                      `${g.tricks.length} TRICKS · ${totalTaken} POINTS TAKEN`,
                      `已打 ${g.tricks.length} 墩 · 已收 ${totalTaken} 分`,
                    )
                  : friends ? t("FINDING FRIENDS", "找朋友") : t("PARTNERS SIT OPPOSITE", "对家是搭档")}
              </span>
              <span>
                {g
                  ? t("Level ", "级牌 ") + rankName(g.trump.rank)
                  : "庄 · 升级"}
              </span>
            </div>
          </div>
          {g?.phase === "play" && (completedTrick || !g.trick.length) && (
            <div className="table-play-note" role="status">
              {completedTrick
                ? t(`Last trick · ${completedTrick.points} points`, `上一墩 · ${completedTrick.points} 分`)
                : g.tricks.length === 0
                  ? myTurn
                    ? t("Lead the first trick.", "请领出第一墩。")
                    : t("The dealer leads the first trick.", "庄家领出第一墩。")
                  : myTurn
                    ? t("Your lead.", "请领牌。")
                    : t(`${nameAt(g.turn)} leads next.`, `下一墩由${nameAt(g.turn)}领牌。`)}
            </div>
          )}
          {room && <section className="hand-panel" id="your-hand" tabIndex={-1}>
            <div className="hand-heading">
              <div>
                <span className={`turn-light ${myTurn ? "on" : ""}`} />
                <strong>{phaseText}</strong>
                {g && (
                  <span className="hand-trump">
                    <span>{t("Trump", "主牌")}</span>
                    <b
                      className={
                        trump.suit === "H" || trump.suit === "D" ? "red" : ""
                      }
                    >
                      {isCalling && !g.bid
                        ? t("Uncalled", "尚未亮主")
                        : trump.suit
                          ? `${SYMBOL[trump.suit]} ${t(SUIT_NAMES[trump.suit][0], SUIT_NAMES[trump.suit][1])}`
                          : t("No trump", "无主")}
                    </b>
                    <span className="hand-level">
                      {t("Level", "级牌")} {rankName(trump.rank)}
                    </span>
                  </span>
                )}
                {g && (
                  <span className="hand-count">
                    {t(
                      `${g.hand.length} cards in hand`,
                      `手牌 ${g.hand.length} 张`,
                    )}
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
                  {t("Autoplay my seat", "自动托管")}
                </label>
              )}
            </div>
            {g && g.hand.length > 0 ? (
              <div className="hand-groups">
                {handGroups.map((group) => (
                  <div className="suit-group" key={group.s}>
                    <span className="suit-label">
                      {group.s === "T"
                        ? t("TRUMP", "主牌")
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
                {g?.phase === "complete" ? (
                  <>
                    <MiniCards cards={g.kitty} />
                    <p>{t("The bottom, revealed.", "本局底牌")}</p>
                  </>
                ) : (
                  <p>
                    {you < 0
                      ? t(
                          "Join the table to see your hand.",
                          "入座后即可查看你的手牌。",
                        )
                      : g?.phase === "dealing"
                        ? t("Your first card is on its way…", "正在发第一张牌…")
                        : t(
                            "Your cards will arrive when the room leader starts.",
                            "桌主开局后开始发牌。",
                          )}
                  </p>
                )}
              </div>
            )}
            {calls.length > 0 && canBury && g && <fieldset className="friend-picker">
              <legend>{t("Call your friends", "指定朋友牌")}</legend>
              {calls.map((c, i) => <div key={i}>
                <label>{t(`Friend ${i + 1}`, `朋友 ${i + 1}`)}
                  <select aria-label={t(`Friend ${i + 1}`, `朋友 ${i + 1}`)} value={c.face} onChange={(e) => editCall(i, { face: Number(e.target.value) })}>
                    {friendOptions(g.trump).map((f) => <option key={f} value={f}>{cardName(f * 2)}</option>)}
                  </select>
                </label>
                <label>{t("Copy played", "第几张打出")}
                  <select aria-label={t(`Copy played for friend ${i + 1}`, `朋友 ${i + 1} 的出牌次序`)} value={c.occurrence} onChange={(e) => editCall(i, { occurrence: Number(e.target.value) })}>
                    {Array.from({ length: size.decks }, (_, n) => <option key={n} value={n + 1}>{n + 1}</option>)}
                  </select>
                </label>
              </div>)}
              {duplicateCalls && <p role="status">{t("Choose a different card or copy for each call.", "每个叫牌请选择不同的牌或次序。")}</p>}
            </fieldset>}
            {waitingForBury && you >= 0 && (
              <div className="hand-actions">
                <span className="selection-count">
                  {t(
                    `${dealerName} is burying the bottom. The dealer leads next.`,
                    `庄家${dealerName}正在扣底，扣完后由庄家先出。`,
                  )}
                </span>
              </div>
            )}
            {g && you >= 0 && g.phase !== "complete" && !waitingForBury && (
              <div className="hand-actions">
                <span className="selection-count">
                  {selected.length
                    ? t(
                        `${selected.length} selected`,
                        `已选 ${selected.length} 张`,
                      )
                    : isCalling
                      ? t(
                          "Select a level card or matching joker pair to flip",
                          "选择可亮的级牌或王对",
                        )
                      : canBury
                        ? t(
                            `Select ${size.bottom} cards to bury`,
                            `请选择 ${size.bottom} 张牌扣底`,
                          )
                        : !myTurn
                          ? t("Waiting for your turn", "等待轮到你")
                          : lead.length
                            ? followPrompt(
                                ledSuitName,
                                following,
                                lead.length,
                                t,
                              )
                            : t(
                                "Lead with one suit. Choose highlighted cards, then play.",
                                "请选同一门的高亮牌，再点「出牌」。",
                              )}
                  {selected.length > 0 && (
                    <button onClick={() => setSelected([])}>
                      {t("Clear", "清空")}
                    </button>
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
                          {t("Pass", "跳过")}
                        </button>
                      )}
                      <button
                        className="primary"
                        disabled={!myTurn || busy || !validCall}
                        onClick={() => act({ type: "bid", cards: selected })}
                      >
                        {t("Flip to call", "亮主")} <Flag size={16} />
                      </button>
                    </>
                  ) : g.phase === "bury" ? (
                    <button
                      className="primary"
                      disabled={!canBury || busy || duplicateCalls || selected.length !== size.bottom}
                      onClick={() => act({ type: "bury", cards: selected, ...(calls.length > 0 && { calls }) })}
                    >
                      {t(
                        `Bury ${selected.length}/${size.bottom} cards`,
                        `扣底 ${selected.length}/${size.bottom} 张`,
                      )}{" "}
                      <ChevronDown size={16} />
                    </button>
                  ) : (
                    <>
                      <button
                        className="secondary"
                        disabled={!myTurn || busy}
                        title={t(
                          "Select a suggested move. You still choose when to play it.",
                          "选中推荐的牌，由你确认是否出牌。",
                        )}
                        onClick={suggest}
                      >
                        {t("Suggest a play", "推荐出牌")}
                      </button>
                      <button
                        className="primary"
                        disabled={!canSubmitPlay || busy}
                        onClick={() =>
                          act({
                            type: "play",
                            cards: selected,
                            hintConsulted: consultedHint(),
                          })
                        }
                      >
                        {t("Play cards", "出牌")} <ArrowRight size={16} />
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
                    ? t(
                        "Valid calls — select one, then flip",
                        "可亮的牌 · 选一组，再点「亮主」",
                      )
                    : t(
                        "No valid call yet. Keep watching the deal.",
                        "还没有可亮的牌，等待发牌即可。",
                      )}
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
          </section>}
          {error && (
            <div className="error-banner" role="alert">
              {tableError(error, t)}
              <button
                aria-label={t("Dismiss error", "关闭提示")}
                onClick={() => setError("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {showHistory && g && (
            <section className="history-panel" id="trick-history">
              <button
                className="text-button history-close"
                onClick={() => setShowHistory(false)}
              >
                {t("Hide history", "收起记录")}
              </button>
              <div className="section-label">
                {t("Trick history", "出牌记录")}{" "}
                <span>
                  {t(
                    `${g.tricks.length} completed`,
                    `已完成 ${g.tricks.length} 墩`,
                  )}
                </span>
              </div>
              {g.tricks.length === 0 ? (
                <p>{t("No completed tricks yet.", "尚无已完成的牌墩。")}</p>
              ) : (
                [...g.tricks].reverse().map((t, i) => (
                  <div className="history-trick" key={i}>
                    <strong>
                      #{g.tricks.length - i} · {nameAt(t.winner)} +{t.points}
                    </strong>
                    <div>
                      {t.plays.map((p) => (
                        <p key={p.seat}>
                          <span>{nameAt(p.seat)}</span>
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
            <button onClick={() => setRules(true)}>
              {t("Table rules", "牌桌规则")} <ArrowUpRight size={12} />
            </button>
          </footer>
        </section>
      </div>
    </>
  );
}
