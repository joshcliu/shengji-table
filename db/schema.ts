import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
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
