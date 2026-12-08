"use client";
import { createContext, useContext } from "react";
import { Check } from "lucide-react";
import { rank, rankName, suit, SYMBOL } from "../../lib/game/engine";
import { tableText, type TableText } from "@/lib/table-language";

export const TextContext = createContext<TableText>(tableText("en"));
export const SUIT_NAMES = {
  S: ["Spades", "黑桃"],
  H: ["Hearts", "红桃"],
  D: ["Diamonds", "方片"],
  C: ["Clubs", "梅花"],
} as const;
export function Card({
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
