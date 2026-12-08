export type TableLanguage = "en" | "zh-CN";
export type TableText = (english: string, chinese: string) => string;
export const LANGUAGE_KEY = "shengji-language";

export function preferredLanguage(
  saved: string | null,
  browser: string,
): TableLanguage {
  if (saved === "en" || saved === "zh-CN") return saved;
  return /^zh(?:-|$)/i.test(browser) ? "zh-CN" : "en";
}

export function tableText(language: TableLanguage): TableText {
  return language === "en" ? (english) => english : (_, chinese) => chinese;
}

const botNames: Record<string, string> = {
  Cedar: "雪松",
  Pine: "青松",
  Bamboo: "青竹",
  Lotus: "荷花",
  Willow: "杨柳",
  Maple: "枫树",
};

export function seatName(
  player: { kind: string; name: string } | null | undefined,
  t: TableText,
) {
  if (!player) return t("Open seat", "空位");
  return player.kind === "human"
    ? player.name
    : t(player.name, botNames[player.name] ?? player.name);
}

// Existing rooms and older clients share the same English API messages.
const errors: Record<string, string> = {
  "Only the leader can change the game in the lobby.": "只有桌主能在开局前更改玩法。",
  "Select cards for the bottom.": "请选择要扣的底牌。",
  "Choose a valid game and table size.": "请选择有效的玩法和人数。",
  "Choose enough seats for everyone at the table.": "座位数不能少于已入座的玩家人数。",
  "All seats are taken by players.": "座位已满，你可以旁观。",
  "Finding Friends uses the heuristic bot.": "找朋友模式使用规则型机器人。",
  "Choose distinct non-trump friend calls.": "请选择不同的非主牌和次序。",
  "Follow with the required triples in the led suit.": "请跟足首家花色的三张同牌。",
  "Browser storage is required to preserve your seat. Enable it and reload.":
    "请启用浏览器存储并刷新页面，以便保留你的座位。",
  "Connection interrupted. Try again.": "连接中断，请重试。",
  "Failed to fetch": "连接中断，请重试。",
  "Load failed": "连接中断，请重试。",
  "Game database unavailable.": "暂时无法连接牌桌，请稍后重试。",
  "Your seat session is missing. Refresh the page.":
    "座位信息已失效，请刷新页面。",
  "Request too large.": "请求过大，请重试。",
  "Cross-site action rejected.": "请在牌桌页面内操作。",
  "Enter an eight-character room code.": "请输入八位房间码。",
  "Table not found. Check the room code.": "找不到牌桌，请检查房间码。",
  "Only seated players can export games.": "只有已入座的玩家可以导出牌局。",
  "Table updated. Please try again.": "牌桌状态已更新，请重试。",
  "Unable to update table.": "更新牌桌失败，请重试。",
  "Choose cards from your hand, each only once.":
    "请从手牌中选牌，每张只能选一次。",
  "Follow the led suit as far as your hand allows. Level cards and jokers belong to trump.":
    "请尽量跟足首家所出的花色。级牌和大小王都算主牌。",
  "A game requires the complete 108-card deck.": "开局需要完整的 108 张牌。",
  "This round has finished.": "本局已结束。",
  "Invalid seat.": "座位无效。",
  "Only the dealer can bury the bottom.": "只有庄家可以扣底。",
  "Wait for your turn.": "请等到轮到你时再出牌。",
  "Flip a valid declaration, or wait for the deal.":
    "可以亮主，也可以继续等发牌。",
  "Declare trump or pass.": "请亮主或选择跳过。",
  "Calling has closed. The dealer is taking the bottom.":
    "亮主已结束，庄家正在拿底牌。",
  "This declaration cannot overcall the current bid. Use a level card, level pair, or matching joker pair.":
    "这些牌不能反主。请用符合条件的级牌、级牌对子或王对。",
  "Select eight cards for the bottom.": "请选择八张牌扣底。",
  "Bury exactly eight cards.": "扣底必须正好八张。",
  "Choose a play.": "请选择要出的牌。",
  "A lead must be entirely one effective suit.":
    "首家只能出同一门牌，所有主牌算同一门。",
  "No legal bot action found.": "机器人暂时无法出牌，请重试。",
  "Enter your name.": "请输入昵称。",
  "Choose the other board to play that game.": "请切换到对应的牌桌。",
  "Only the leader can change seats in the Finding Friends lobby.": "只有桌主能在找朋友开局前增减座位。",
  "The table already has six seats.": "牌桌已满六个座位。",
  "Keep at least three seats.": "请至少保留三个座位。",
  "Choose a bot seat to remove.": "请选择一个机器人座位移除。",
  "All four seats are taken by players.": "四个座位都有人了，你可以旁观。",
  "That seat is unavailable.": "这个座位暂不可用。",
  "Join this table before playing.": "请先入座。",
  "Ready up before a new game starts.": "新比赛开始前才能准备。",
  "Choose ready or not ready.": "请选择准备或取消准备。",
  "End the current game before switching seats.": "请先结束比赛，再换座。",
  "Choose another seat at the table.": "请选择另一个座位。",
  "Resolve the pending seat swap before requesting another.":
    "请先处理已有的换座请求。",
  "That seat swap is no longer available.": "这次换座请求已失效。",
  "Only the invited player can accept or decline; only the requester can cancel.":
    "受邀玩家可以同意或拒绝，发起人可以撤回请求。",
  "Only the room leader can pass leadership.": "只有桌主可以转让桌主身份。",
  "Choose another seated player.": "请选择另一位已入座的玩家。",
  "Leadership can only be passed to another human player.":
    "只能把桌主身份转让给其他真人玩家。",
  "Choose a player who is connected.": "请选择一位在线玩家。",
  "Only the room leader can choose the table bots.": "只有桌主可以选择机器人。",
  "Choose the table bots before starting a round.": "请在开局前选择机器人。",
  "Choose Heuristic, V1, or V2.": "请选择规则型、V1 或 V2 机器人。",
  "Choose Heuristic or V1.": "请选择规则型或 V1 机器人。",
  "Only the room leader can change seats.": "只有桌主可以调整座位。",
  "Finish this round before changing seats.": "请先打完本局再换座。",
  "A human is already in that seat.": "这个座位已有玩家。",
  "The room leader must start a game first.": "请等桌主开局。",
  "Only the room leader can start the game.": "只有桌主可以开局。",
  "A round is already in progress.": "本局已经开始。",
  "Fill every seat with a player or bot.": "请先让四个座位都坐上玩家或机器人。",
  "Every player must be ready and connected before the leader can start.":
    "所有真人玩家都需在线并准备，桌主才能开局。",
  "The room leader has not started the game yet.": "桌主尚未开局。",
  "Your time is up. Autoplay is taking this turn.":
    "时间到，系统将代你操作一次。",
  "Unknown action.": "无法识别此操作。",
  "Only seated players can export a completed round.":
    "只有已入座的玩家可以导出已结束的牌局。",
  "Finish a round before exporting its hidden cards.":
    "本局结束后才能导出暗牌。",
};

export function tableError(message: string, t: TableText) {
  const bury = /^Bury exactly (\d+) cards\.$/.exec(message);
  if (bury) return t(message, `须扣 ${bury[1]} 张底牌。`);
  const count = /^Play (\d+) cards?\.$/.exec(message);
  if (count) return t(message, `本墩须出 ${count[1]} 张牌。`);
  const pairs = /^You must follow with (\d+) pairs? in the led suit\.$/.exec(
    message,
  );
  if (pairs) return t(message, `须跟首家花色的 ${pairs[1]} 对牌。`);
  return t(message, errors[message] ?? "操作未完成，请重试。");
}

export function followPrompt(
  suit: string,
  held: number,
  required: number,
  t: TableText,
) {
  if (held === 0)
    return t(
      `Out of ${suit}. Choose any ${required}.`,
      `已缺${suit}，任选 ${required} 张。`,
    );
  if (held < required)
    return t(
      `Play all ${held} of ${suit}, then choose ${required - held} more.`,
      `跟完 ${held} 张${suit}，再补 ${required - held} 张。`,
    );
  return t(
    `Follow ${suit} · select ${required}`,
    `跟${suit} · 选 ${required} 张`,
  );
}
