/**
 * The game's fixed numbers, read from config/game.json so the page, the Worker and the
 * Python tools share one copy. Named imports let the bundler drop every other field, so
 * the rest of the file (rate limits, model paths) never reaches the browser.
 */
import { maxMoves, timezone } from "../../../../config/game.json";

/** Words added or taken away in one game. Undo, reset and the middle-word marker are free. */
export const MAX_MOVES: number = maxMoves;

/** The day every puzzle and score is keyed by. The browser's own zone is never used. */
export const SCORE_TIMEZONE: string = timezone;
