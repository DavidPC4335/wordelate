/**
 * Scores, streaks and calendar days. No browser or Worker APIs, so the page and the
 * Worker share it. Saving these to the device lives in storage.ts.
 */
import { SCORE_TIMEZONE } from "./rules.js";

export { SCORE_TIMEZONE };

export const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type ScoreEntry = {
  puzzleId: string;
  moves: number;
  score: number;
  /** Calendar day in America/New_York, YYYY-MM-DD. */
  day: string;
};

export type StreakState = {
  count: number;
  /** Last America/New_York day that counted, or null before the first win. */
  lastDay: string | null;
};

/** 160 points, minus 10 for each word added or taken away. Undo and reset are free. Never below 0. */
export function scoreForMoves(moves: number): number {
  if (!Number.isFinite(moves) || moves <= 0) return 160;
  return Math.max(0, 160 - 10 * moves);
}

/** YYYY-MM-DD in the puzzle timezone. The browser zone is not used. */
export function calendarDay(date: Date, timeZone = SCORE_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) return "";
  return `${year}-${month}-${day}`;
}

function dayNumber(day: string): number | null {
  const match = DAY_RE.exec(day);
  const yearText = match?.[1];
  const monthText = match?.[2];
  const dateText = match?.[3];
  if (!yearText || !monthText || !dateText) return null;
  const year = Number(yearText);
  const month = Number(monthText);
  const date = Number(dateText);
  if (month < 1 || month > 12 || date < 1 || date > 31) return null;
  const utc = Date.UTC(year, month - 1, date);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== date
  ) {
    return null;
  }
  return utc;
}

function daysBetween(earlier: string, later: string): number | null {
  const start = dayNumber(earlier);
  const end = dayNumber(later);
  if (start == null || end == null) return null;
  return Math.round((end - start) / 86_400_000);
}

/**
 * One win counts per calendar day.
 * The next day increments. The same day holds. Any larger gap starts over at 1.
 */
export function nextStreak(state: StreakState, winDay: string): StreakState {
  if (state.lastDay === winDay) return { count: state.count, lastDay: state.lastDay };
  if (state.lastDay != null && daysBetween(state.lastDay, winDay) === 1) {
    return { count: state.count + 1, lastDay: winDay };
  }
  return { count: 1, lastDay: winDay };
}

/** Count still intact on `today`. A missed day reads as 0 and does not write storage. */
export function streakAsOf(state: StreakState, today: string): number {
  if (state.lastDay == null || state.count < 1) return 0;
  if (state.lastDay === today) return state.count;
  if (daysBetween(state.lastDay, today) === 1) return state.count;
  return 0;
}

export function totalScore(entries: readonly ScoreEntry[]): number {
  let total = 0;
  for (const entry of entries) total += entry.score;
  return total;
}
