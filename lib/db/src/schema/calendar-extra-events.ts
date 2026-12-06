import { pgTable, text, serial, timestamp, integer, jsonb, date } from "drizzle-orm/pg-core";
import { clubsTable } from "./clubs";
import { usersTable } from "./users";

export const calendarExtraEventsTable = pgTable("calendar_extra_events", {
  id: serial("id").primaryKey(),
  clubId: integer("club_id").notNull().references(() => clubsTable.id, { onDelete: "cascade" }),
  createdByUserId: integer("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  section: text("section").notNull(),
  category: text("category").notNull(),
  title: text("title").notNull(),
  dateFrom: date("date_from").notNull(),
  dateTo: date("date_to").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  frequency: text("frequency").notNull().default("everyday"),
  weekdays: jsonb("weekdays").$type<number[]>().notNull().default([]),
  targetMode: text("target_mode").notNull().default("all"),
  targetAudience: text("target_audience").notNull().default("all"),
  notifyStaff: integer("notify_staff").notNull().default(1),
  notifyParents: integer("notify_parents").notNull().default(0),
  locationName: text("location_name"),
  locationUrl: text("location_url"),
  notes: text("notes"),
  familyReplyDeadline: date("family_reply_deadline"),
  familyPrices: jsonb("family_prices").$type<Partial<Record<"athlete" | "adult" | "guestAdult" | "guestChild", number>>>(),
  attachmentName: text("attachment_name"),
  attachmentMimeType: text("attachment_mime_type"),
  attachmentData: text("attachment_data"),
  memberIds: jsonb("member_ids").$type<number[]>().notNull().default([]),
  teamIds: jsonb("team_ids").$type<number[]>().notNull().default([]),
  playerIds: jsonb("player_ids").$type<number[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
