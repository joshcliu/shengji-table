"use client";
import { useEffect, useRef, useState } from "react";
import { Card, SUIT_NAMES, TextContext } from "./playing-card";
import { cardName, SYMBOL, winner } from "../../lib/game/engine";
import { LANGUAGE_KEY, preferredLanguage, tableText, type TableLanguage } from "@/lib/table-language";
import { includesSelection, optionFor, pilotPositions, studyVersion } from "@/lib/move-pilot";

const sessionKey = "shengji-pilot/" + studyVersion;
const total = pilotPositions.length;
type Notice = "network" | "storage" | "other-tab" | "invalid" | null;

async function callPilot(token: string, submission?: {position: string; cards: number[]}) {
  const response = await fetch("/api/pilot", {
    method: submission ? "POST" : "GET", cache: "no-store",
    headers: { Authorization: "Bearer " + token, ...(submission ? {"Content-Type": "application/json"} : {}) },
    body: submission ? JSON.stringify({...submission, study: studyVersion}) : undefined,
  });
  const data = await response.json();
  if (!data || typeof data !== "object") throw new Error("Invalid pilot response");
  if (response.status === 400 && "error" in data && data.error === "move") return {error: "invalid" as const};
  if ((!response.ok && response.status !== 409) || !("next" in data) || typeof data.next !== "number" || !Number.isInteger(data.next) || data.next < 0 || data.next > total)
    throw new Error("Could not read pilot progress");
  return {next: Number(data.next), conflict: response.status === 409};
}

export default function MovePilot() {
  const [language, setLanguage] = useState<TableLanguage>("en");
  const [index, setIndex] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const token = useRef("");
  const heading = useRef<HTMLHeadingElement>(null);
  const t = tableText(language);

  useEffect(() => {
    let live = true;
    let saved: string | null = null;
    try {
      setLanguage(preferredLanguage(localStorage.getItem(LANGUAGE_KEY), navigator.language));
      saved = localStorage.getItem(sessionKey);
    } catch { setNotice("storage"); }
    if (saved) {
      token.current = saved;
      setBusy(true);
      callPilot(saved).then(r => { if (live && r.next !== undefined) setIndex(r.next); })
        .catch(() => { if (live) setNotice("network"); })
        .finally(() => { if (live) setBusy(false); });
    }
    return () => { live = false; };
  }, []);
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  useEffect(() => {
    if (index !== null) {
      heading.current?.focus({preventScroll: true});
      window.scrollTo(0, 0);
    }
  }, [index]);

  function changeLanguage() {
    const next = language === "en" ? "zh-CN" : "en";
    setLanguage(next);
    try { localStorage.setItem(LANGUAGE_KEY, next); } catch { /* Session only. */ }
  }
  async function start() {
    setNotice(null);
    setBusy(true);
    try {
      const existing = localStorage.getItem(sessionKey);
      token.current = existing || crypto.randomUUID();
      if (!existing) localStorage.setItem(sessionKey, token.current);
    } catch {
      setNotice("storage");
      setBusy(false);
      return;
    }
    try {
      const result = await callPilot(token.current);
      if (result.next !== undefined) setIndex(result.next);
    } catch { setNotice("network"); }
    finally { setBusy(false); }
  }

  const position = index === null ? undefined : pilotPositions[index];
  async function play() {
    if (!position || busy || optionFor(position, selected) < 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await callPilot(token.current, {position: position.id, cards: selected});
      if (result.next === undefined) { setNotice("invalid"); return; }
      setSelected([]);
      setIndex(result.next);
      if (result.conflict) setNotice("other-tab");
    } catch { setNotice("network"); }
    finally { setBusy(false); }
  }
  const o = position?.observation;
  const completed = o?.history.filter(trick => trick.length === 4) ?? [];
  const last = o?.history.at(-1) ?? [];
  const current = last.length < 4 ? last : [];
  const required = current[0]?.cards.length;
  const role = (seat: number) => seat === o?.observer ? t("You", "你")
    : o && seat === (o.observer + 2) % 4 ? t("Partner", "搭档") : t("Opponent", "对手");
  const seatLabel = (seat: number) => t("Seat " + seat, seat + " 号位");
  const noticeText = notice === "network" ? t("Couldn’t confirm the save or connection. Try again to resume from the last saved move.", "暂时无法确认连接或保存状态。请重试以继续。")
    : notice === "storage" ? t("Enable browser storage to save and resume your moves, then try again.", "请启用浏览器存储后重试，以便保存并继续作答。")
    : notice === "other-tab" ? t("Your progress was updated in another tab. Showing your saved place.", "其他标签页已提交出牌，现已同步进度。")
    : notice === "invalid" ? t("Select a legal play from your hand.", "请从手牌中选择合法的出牌。") : "";

  return <TextContext.Provider value={t}><main className="move-pilot">
    <header className="pilot-nav"><span className="pilot-brand"><span className="brand-mark" aria-hidden="true">升</span> {t("Shengji", "升级")}</span>
      <button type="button" onClick={changeLanguage} lang={language === "en" ? "zh-CN" : "en"}>{language === "en" ? "简体中文" : "English"}</button></header>
    <div className="pilot-wrap">
    {noticeText && <p className="pilot-notice" role="alert">{noticeText}</p>}
    {index === null ? <section className="pilot-intro">
      <p className="pilot-label">{t("9.66 · Card-play study", "9.66 · 出牌研究")}</p>
      <h1>{t("Play the next move.", "下一手，你怎么出？")}</h1>
      <p>{t("Take one turn in each of seven short Shengji deals. Use your hand and the cards already played to win points for your partnership.", "在七个独立的升级短局中各出一次牌。根据手牌和已出的牌，为你和搭档争取更多分数。")}</p>
      <p>{t("Joshua and Jiarui will use your moves for their 9.66 project. Each submitted play is saved under a random participant ID. You can stop at any time and resume in this browser.", "Joshua 和 Jiarui 将在 9.66 项目中使用你的出牌记录。每次提交都会以随机编号保存。你可以随时停止，并在同一浏览器继续。")}</p>
      <button className="pilot-action" disabled={busy} onClick={start}>{busy ? t("Opening…", "正在加载…") : t("Start or resume", "开始或继续")}</button>
    </section> : index === total ? <section className="pilot-intro">
      <p className="pilot-label">{t("7 of 7 saved", "已保存 7 / 7")}</p>
      <h1 ref={heading} tabIndex={-1}>{t("Thanks for playing.", "感谢参与。")}</h1>
      <p>{t("Your seven moves have been recorded. You can close this page.", "你的七次出牌均已记录，可以关闭此页面。")}</p>
    </section> : o && position && <>
      <div className="pilot-heading"><div><p className="pilot-label">{t("Position", "局面")} {index + 1} / {total}</p>
        <h1 ref={heading} tabIndex={-1}>{current.length ? t("Follow the trick.", "轮到你跟牌。") : t("Lead the trick.", "轮到你领牌。")}</h1></div>
        <div className="pilot-trump">{t("Trump", "主牌")} <strong>{o.trump.suit && SYMBOL[o.trump.suit]} {o.trump.suit && t(SUIT_NAMES[o.trump.suit][0], SUIT_NAMES[o.trump.suit][1])}</strong> · {t("Level 2", "打 2")}</div></div>

      <section className="pilot-felt" aria-label={t("Current trick", "当前牌墩")}>
        <div className="pilot-felt-middle">{t("Trick", "第")} {completed.length + 1}{t("", " 墩")}</div>
        {[0, 1, 2, 3].map(offset => {
          const seat = (o.observer + offset) % 4;
          const played = current.find(p => p.seat === seat);
          return <div key={seat} className={"pilot-seat ps-" + offset}>
            <div><b>{role(seat)}</b> · {seatLabel(seat)}</div>
            <small>{t(o.handSizes[seat] + " in hand", "剩 " + o.handSizes[seat] + " 张")}</small>
            {played && <div className="pilot-trick-cards">{played.cards.map(c => <Card key={c} card={c} small />)}</div>}
          </div>;
        })}
      </section>

      <section className="pilot-hand">
        <div><h2>{t("Your hand", "你的手牌")}</h2><p>{required ? t("Select " + required + (required === 1 ? " card." : " cards."), "请选择 " + required + " 张牌。") : t("Lead a single card or a matching pair.", "可领出单张或一对相同的牌。")}</p></div>
        <div className="pilot-hand-cards">{[...o.hand].sort((a,b) => a-b).map(c => {
          const chosen = selected.includes(c);
          const next = chosen ? selected.filter(card => card !== c) : [...selected, c];
          const available = chosen || position.legalMoves.some(move => includesSelection(move, next));
          return <span key={c} inert={busy}><Card card={c} selected={chosen} available={available}
            onClick={() => { if (!busy) setSelected(next); }} /></span>;
        })}</div>
        <button className="pilot-action" onClick={play} disabled={busy || optionFor(position, selected) < 0}>
          {busy ? t("Saving…", "保存中…") : t("Play", "出牌") + (selected.length ? " " + selected.map(cardName).join(" ") : "")}</button>
      </section>

      <section className="pilot-history"><h2>{t("Play history", "出牌顺序")}</h2>
        {o.history.map((trick, i) => <div key={i} className="pilot-trick">
          <strong>{t("Trick ", "第 ")}{i+1}{t("", " 墩")}</strong>
          <ol>{trick.map(p => <li key={p.seat}><span>{seatLabel(p.seat)}</span> <b>{p.cards.map(cardName).join(" ")}</b></li>)}</ol>
          <small>{trick.length === 4 ? t("Won by seat " + winner(trick,o.trump),winner(trick,o.trump)+" 号位赢墩") : t("In play", "进行中")}</small>
        </div>)}</section>
      <details className="pilot-rules"><summary>{t("Rules and full deck", "规则和完整牌组")}</summary>
        <p>{t("Four cards per seat. Seats 0 and 2 play together, as do 1 and 3. Play proceeds in seat order. Follow the led suit as far as possible, including a matching pair when required. There is no bottom. Fives score 5 points, tens and kings score 10.", "每人四张牌。0 和 2 号位搭档，1 和 3 号位搭档，按座位顺序出牌。尽量跟足首家花色；首家出对子时，有同花色对子必须跟对。本局无底牌。5 值 5 分，10 和 K 各值 10 分。")}</p>
        <p>{[...o.deck].sort((a,b) => a-b).map(cardName).join(" · ")}</p>
      </details>
    </>}
    </div>
  </main></TextContext.Provider>;
}
