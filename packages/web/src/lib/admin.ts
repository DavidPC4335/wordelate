import { SCHEDULE_EPOCH } from "./puzzles.js";
import type { Puzzle } from "./puzzles.js";
import type { CosmeticId } from "./rewards.js";
import { daysBetween, shiftDay } from "./standings.js";
import type { ScoreEntry } from "./storage.js";

/** The one account that is always an admin and the only one that can edit the admin list. */
export const SUPERADMIN_EMAIL = "daviddev4335@gmail.com";

export type AdminRole = "player" | "admin" | "super";

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

/** Lower case, or null when it is not a plain email address. */
export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length < 6 || email.length > 320 || !EMAIL.test(email)) return null;
  return email;
}

export function isSuperadmin(email: string): boolean {
  return email === SUPERADMIN_EMAIL;
}

/** Where a stack position falls on the calendar. Position 0 is the first scheduled day. */
export function dayForPosition(position: number): string {
  return shiftDay(SCHEDULE_EPOCH, position);
}

/** The stack position for a calendar day, or null when that day is before the schedule. */
export function positionForDay(day: string): number | null {
  const delta = daysBetween(SCHEDULE_EPOCH, day);
  if (delta == null || delta < 0) return null;
  return delta;
}

export type AdminPerson = {
  email: string;
  super: boolean;
  addedBy: string | null;
  createdAt: number | null;
};

export type QuestionSlot = {
  position: number;
  day: string;
  /** Today and every earlier day are frozen. */
  locked: boolean;
  puzzle: Puzzle;
};

export type AuditEntry = {
  at: number;
  actorEmail: string;
  action: string;
  detail: string;
};

export type AdminOverview = {
  role: Exclude<AdminRole, "player">;
  email: string;
  today: string;
  todayIndex: number;
  admins: AdminPerson[];
  questions: QuestionSlot[];
  scores: ScoreEntry[];
  unlocks: CosmeticId[];
  audit: AuditEntry[];
};

/* ---------- Top players ---------- */

/** The windows an admin can rank players over, in days. */
export const TOP_WINDOWS = [7, 30, 90] as const;
export type TopWindow = (typeof TOP_WINDOWS)[number];
/** How many cards the page shows, and how many players the endpoint sends when not asked. */
export const TOP_PLAYERS = 5;
/** The most players one request may ask for. */
export const TOP_PLAYERS_MAX = 20;
/** The page asks for this many, so a player left off the cards is replaced by the next one. */
export const TOP_PLAYERS_FETCH = 15;

/** How many players to send: the default when not given, null when it is not a whole number from 1 to the max. */
export function topLimitFrom(value: string | null): number | null {
  if (value === null) return TOP_PLAYERS;
  if (!/^\d{1,2}$/.test(value)) return null;
  const limit = Number(value);
  return limit >= 1 && limit <= TOP_PLAYERS_MAX ? limit : null;
}

export function topWindowFrom(value: unknown): TopWindow | null {
  const days = typeof value === "string" && /^\d{1,3}$/.test(value) ? Number(value) : value;
  return TOP_WINDOWS.find((window) => window === days) ?? null;
}

/**
 * One ranked player. Only what a card shows: no account id, email or full name.
 * The picture is the same link the public leaderboard shows, and only when the person allows it.
 */
export type TopPlayer = {
  place: number;
  name: string;
  picture: string | null;
  totalPoints: number;
  daysPlayed: number;
  bestDay: {
    day: string;
    score: number;
    moves: number;
    start: string;
    goal: string;
    steps: { op: "+" | "-"; word: string }[];
    /** The middle word and how many steps reached it, on a day that had one. */
    via?: string;
    viaAt?: number;
  };
};

export type TopPlayersView = {
  days: TopWindow;
  from: string;
  to: string;
  players: TopPlayer[];
};
