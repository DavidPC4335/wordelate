/**
 * Scores, streaks and calendar days. No browser or Worker APIs, so the page and the
 * Worker share it. Saving these to the device lives in storage.ts.
 */
import { SCORE_TIMEZONE, TIME_BONUS_MAX, TIME_BONUS_SECONDS_PER_POINT } from "./rules.js";

export { SCORE_TIMEZONE, TIME_BONUS_MAX, TIME_BONUS_SECONDS_PER_POINT };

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

/** The time bonus is always a whole number from 0 to TIME_BONUS_MAX, whatever goes in. */
export function clampBonus(bonus: number, max = TIME_BONUS_MAX): number {
  if (!Number.isFinite(bonus)) return 0;
  return Math.min(max, Math.max(0, Math.floor(bonus)));
}

/**
 * Time bonus for an average time per guess. One point is lost for every `secondsPerPoint`
 * of average, counted from the bonus that would reach 0 at (max + 1) × secondsPerPoint.
 * With the defaults that is 9 points under 3 s, 8 under 4.5 s, down to 0 at 15 s or more.
 * A missing or broken average earns nothing.
 */
export function timeBonusFor(
  averageMs: number,
  options: { max?: number; secondsPerPoint?: number } = {},
): number {
  const max = options.max ?? TIME_BONUS_MAX;
  const step = options.secondsPerPoint ?? TIME_BONUS_SECONDS_PER_POINT;
  if (!Number.isFinite(averageMs) || averageMs < 0 || !(step > 0)) return 0;
  const lost = Math.floor(averageMs / 1000 / step);
  return clampBonus(max + 1 - lost, max);
}

/** The average time per guess. Words added or taken away are guesses; undo and reset are not. */
export function averageGuessMs(elapsedMs: number, guesses: number): number {
  if (!Number.isFinite(elapsedMs) || !Number.isFinite(guesses) || guesses < 1) return Number.POSITIVE_INFINITY;
  return Math.max(0, elapsedMs) / Math.floor(guesses);
}

/** The bonus for a whole game: time from Begin to the last guess, shared across every guess. */
export function timeBonusForPlay(elapsedMs: number, guesses: number): number {
  return timeBonusFor(averageGuessMs(elapsedMs, guesses));
}

/** Points for a win: the move points plus a time bonus held to 0–TIME_BONUS_MAX. */
export function scoreForWin(moves: number, bonus: number): number {
  return scoreForMoves(moves) + clampBonus(bonus);
}

/** The time bonus inside a stored score, or null when the score cannot come from these moves. */
export function bonusInScore(score: number, moves: number): number | null {
  if (!Number.isInteger(score) || !Number.isInteger(moves)) return null;
  const bonus = score - scoreForMoves(moves);
  return bonus >= 0 && bonus <= TIME_BONUS_MAX ? bonus : null;
}

/**
 * How long until the projected bonus drops a point, given the time so far and the guesses made.
 * Null once it is already 0. Used by the countdown between turns.
 */
export function msUntilBonusDrops(elapsedMs: number, guessesSoFar: number): number | null {
  const next = Math.max(1, Math.floor(guessesSoFar) + 1);
  const bonus = timeBonusForPlay(elapsedMs, next);
  if (bonus <= 0) return null;
  // From `bonus` the next point goes once the average reaches (max + 2 - bonus) steps.
  const limitAverage = (TIME_BONUS_MAX + 2 - bonus) * TIME_BONUS_SECONDS_PER_POINT * 1000;
  return Math.max(0, limitAverage * next - elapsedMs);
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
