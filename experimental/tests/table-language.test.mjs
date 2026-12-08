import test from "node:test";
import assert from "node:assert/strict";
import {
  followPrompt,
  preferredLanguage,
  seatName,
  tableError,
  tableText,
} from "../lib/table-language.ts";

test("an explicit language survives a reload on a browser with another default", () => {
  assert.equal(preferredLanguage("en", "zh-Hans-CN"), "en");
  assert.equal(preferredLanguage("zh-CN", "en-US"), "zh-CN");
  assert.equal(preferredLanguage(null, "zh-TW"), "zh-CN");
  assert.equal(preferredLanguage("unrecognized", "fr-CA"), "en");
});

test("bot names localize even when a human uses the same nickname", () => {
  const zh = tableText("zh-CN");
  assert.equal(seatName({ kind: "human", name: "Pine" }, zh), "Pine");
  assert.equal(seatName({ kind: "v1", name: "Pine" }, zh), "青松");
  assert.equal(seatName(null, zh), "空位");
});

test("old and new room messages preserve the number of required cards and pairs", () => {
  const zh = tableText("zh-CN");
  assert.equal(tableError("Play 1 card.", zh), "本墩须出 1 张牌。");
  assert.equal(tableError("Play 10 cards.", zh), "本墩须出 10 张牌。");
  assert.equal(
    tableError("You must follow with 2 pairs in the led suit.", zh),
    "须跟首家花色的 2 对牌。",
  );
  assert.equal(
    tableError("Only the dealer can bury the bottom.", zh),
    "只有庄家可以扣底。",
  );
  assert.equal(
    tableError("Wait for your turn.", tableText("en")),
    "Wait for your turn.",
  );
});

test("follow guidance distinguishes a full suit, a short suit, and a void", () => {
  const zh = tableText("zh-CN");
  assert.equal(followPrompt("黑桃", 3, 2, zh), "跟黑桃 · 选 2 张");
  assert.equal(followPrompt("黑桃", 1, 2, zh), "跟完 1 张黑桃，再补 1 张。");
  assert.equal(followPrompt("黑桃", 0, 2, zh), "已缺黑桃，任选 2 张。");
});
