import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
export const rooms = sqliteTable("rooms", {
  code: text("code").primaryKey(),
  state: text("state").notNull(),
  version: integer("version").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
});

export const rounds = sqliteTable("rounds", {
  id: text("id").primaryKey(),
  roomCode: text("room_code").notNull(),
  payload: text("payload").notNull(),
  completedAt: integer("completed_at").notNull(),
});

export const playerPresence = sqliteTable(
  "player_presence",
  {
    roomCode: text("room_code").notNull(),
    playerKey: text("player_key").notNull(),
    lastSeen: integer("last_seen").notNull(),
  },
  (table) => [primaryKey({ columns: [table.roomCode, table.playerKey] })],
);

export const pilotMoves = sqliteTable(
  "pilot_moves",
  {
    study: text("study").notNull(),
    participant: text("participant").notNull(),
    position: text("position").notNull(),
    optionIndex: integer("option_index").notNull(),
    cards: text("cards").notNull(),
    playedAt: integer("played_at").notNull(),
  },
  table => [primaryKey({columns: [table.study, table.participant, table.position]})],
);
