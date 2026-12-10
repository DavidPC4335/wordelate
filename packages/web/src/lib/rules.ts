/**
 * The game's fixed numbers, read from config/game.json so the page, the Worker and the
 * Python tools share one copy. Named imports let the bundler drop every other field, so
 * the rest of the file (rate limits, model paths) never reaches the browser.
 */
import { maxMoves, timeBonus, timezone } from "../../../../config/game.json";

/** Words added or taken away in one game. Undo, reset and the middle-word marker are free. */
export const MAX_MOVES: number = maxMoves;

/** The day every puzzle and score is keyed by. The browser's own zone is never used. */
export const SCORE_TIMEZONE: string = timezone;

/** The most a time bonus can add to one win. A bonus is always a whole number from 0 to this. */
export const TIME_BONUS_MAX: number = timeBonus.maxPoints;

/** One bonus point is lost for every this many seconds of average time per guess. */
export const TIME_BONUS_SECONDS_PER_POINT: number = timeBonus.secondsPerPoint;

/**
 * How far the page's own clock may run behind the Worker's before the Worker stops trusting it.
 * It covers the trip to the Worker and the nearest-word scan after the winning guess.
 */
export const TIME_BONUS_LATENCY_SLACK_MS: number = timeBonus.latencySlackMs;
