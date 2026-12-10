import { isVariant, replay } from "@wordelate/game-math";
import type { Move, ReplaySuccess, VectorFor } from "@wordelate/game-math";
import { MAX_MOVES } from "./rules.js";

export { MAX_MOVES };

export type AppliedStep = { op: "+" | "-"; word: string };

export type PlayInput = {
  start: Float32Array;
  goal: Float32Array;
  startWord: string;
  goalWord: string;
  moves: readonly Move[];
  vectorFor: VectorFor;
  banned: readonly string[];
  maxMoves: number;
  viaWord?: string;
};

export type CommitResult =
  | { ok: true; moves: Move[]; result: ReplaySuccess }
  | { ok: false; error: string };

export function formatPercent(similarity: number): string {
  const shown = similarity * 100;
  if (Math.abs(shown - Math.round(shown)) < 0.05) return String(Math.round(shown));
  return shown.toFixed(1);
}

/** The fullest the meter reads before a win, so 100% always means solved. */
export const METER_CAP_BEFORE_WIN = 0.99;

/**
 * Meter value. 0 is the leg's starting similarity and 1 is the puzzle's threshold, so 74%
 * similar against a 75% threshold reads almost full. With no threshold above the start,
 * the top is the target word itself. Only a win fills it; until then it stops at 99%.
 */
export function progressTowardGoal(input: {
  similarity: number;
  startSimilarity: number;
  won: boolean;
  /** The similarity that counts as there. Leave out to measure all the way to the target. */
  threshold?: number;
}): number {
  if (input.won) return 1;
  const threshold = input.threshold;
  const top =
    threshold !== undefined && Number.isFinite(threshold) && threshold - input.startSimilarity > 1e-6 ? threshold : 1;
  const span = top - input.startSimilarity;
  if (!(span > 1e-6)) return 0;
  const raw = (input.similarity - input.startSimilarity) / span;
  if (!Number.isFinite(raw)) return 0;
  return Math.min(METER_CAP_BEFORE_WIN, Math.max(0, raw));
}

/** Public game address. The share sheet attaches this so the link sits in the message. */
export const WORD_ELATE_URL = "https://wordelate.com/";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** "Nov 20th" for a YYYY-MM-DD day. Anything else comes back unchanged. */
export function shareDate(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const month = MONTHS[Number(match?.[2]) - 1];
  const date = Number(match?.[3]);
  if (!match || !month || !(date >= 1 && date <= 31)) return day;
  return `${month} ${ordinal(date)}`;
}

/**
 * The share message. A win leads with the day and the points, then says how it went.
 * An unfinished game leads with the puzzle and how far along it is.
 * It never includes the equation, so sharing never gives today's answer away.
 */
export function shareText(input: {
  /** The calendar day this puzzle belongs to, as YYYY-MM-DD. */
  day: string;
  start: string;
  goal: string;
  /** The middle word, on puzzles that have one. */
  via?: string | null;
  movesUsed: number;
  similarity: number;
  won: boolean;
  points: number;
  /** The time bonus inside `points`, on a timed win. */
  timeBonus?: number | null;
  par: number | null;
  streak: number;
  practice: boolean;
}): string {
  const title = `Wordelate ${shareDate(input.day)}${input.practice ? " (practice)" : ""}`;
  const moves = `${input.movesUsed} ${input.movesUsed === 1 ? "move" : "moves"}`;
  const lines: string[] = [];
  if (input.won) {
    lines.push(`${title}: ${input.points} ${input.points === 1 ? "point" : "points"}!`);
    const par = input.par ? ` (par ${input.par})` : "";
    const streak = !input.practice && input.streak >= 2 ? ` ${input.streak} day streak.` : "";
    const route = input.via ? `${input.start} via ${input.via} to ${input.goal}` : `${input.start} to ${input.goal}`;
    const time = input.timeBonus != null && input.timeBonus > 0 ? ` +${input.timeBonus} time bonus.` : "";
    lines.push(`I got from ${route} in ${moves}${par}.${time}${streak}`);
  } else {
    const pair = input.via ? `${input.start}→${input.via}→${input.goal}` : `${input.start}→${input.goal}`;
    lines.push(`${title}: ${pair}`);
    lines.push(`${formatPercent(input.similarity)}% of the way there in ${input.movesUsed}/${MAX_MOVES} moves.`);
  }
  return lines.join("\n");
}

/** Clipboard text. The share sheet sends the same words and attaches the link itself. */
export function shareMessage(text: string): string {
  return `${text}\n\n${WORD_ELATE_URL}`;
}

/** Rich paste: the same words with "Wordelate" as a link, plus the graph when a picture is available. */
export function shareHtml(text: string, imageSrc: string | null): string {
  const link = `<a href="${escapeHtml(WORD_ELATE_URL)}">Wordelate</a>`;
  const lines = escapeHtml(text).replace(/^Wordelate/, link).replaceAll("\n", "<br>");
  if (!imageSrc) return `<p>${lines}</p>`;
  return `<p>${lines}</p><img src="${escapeHtml(imageSrc)}" alt="Graph">`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Hide a label this close to the start word or any single operand. Not shown. */
export const LABEL_NEAR_DUPLICATE_CUTOFF = 0.7;

/** At or above this similarity to the goal, show three labels instead of one. Not shown. */
export const LABEL_WARM_SIMILARITY = 0.45;

/**
 * Win only after at least one applied move, when the primary "You are here"
 * word is the goal, an accepted alternate, or an inflection of either
 * (airplanes counts as airplane). Similarity is displayed on the meter and
 * never grants a win. Zero applied moves is never a win.
 */
export function countsAsWin(input: {
  similarity: number;
  hereWord: string | null;
  goalWord: string;
  movesUsed: number;
  acceptedWords?: readonly string[];
}): boolean {
  if (input.movesUsed < 1) return false;
  const here = input.hereWord?.trim().toLowerCase() ?? "";
  if (here.length === 0) return false;
  const goal = input.goalWord.trim().toLowerCase();
  if (isVariant(here, goal)) return true;
  const accepted = input.acceptedWords ?? [];
  return accepted.some((word) => isVariant(here, word));
}

/**
 * With no operands left on the equation, the position is the start word's vector.
 * Report that word even if a neighbor would otherwise win the scan.
 */
export function hereAtPosition(input: {
  startWord: string;
  equationWords: readonly string[];
  nearest: string | null;
}): string | null {
  if (input.equationWords.length === 0) {
    const start = input.startWord.trim();
    return start.length > 0 ? start : null;
  }
  return input.nearest;
}

/**
 * Once the position counts as a win, the goal is "You are here" even if
 * another vocab word is slightly closer. Callers keep a fresh start as the
 * start word instead of using this substitution.
 */
export function hereLabel(won: boolean, goal: string, nearest: string | null): string | null {
  if (won) return goal;
  return nearest;
}

export function appliedSteps(moves: readonly Move[]): AppliedStep[] {
  const stack: AppliedStep[] = [];
  // Reset clears back to the middle word once it is reached, never past it.
  let floor = 0;
  for (const move of moves) {
    if (move.op === "via") {
      floor = stack.length;
      continue;
    }
    if (move.op === "undo") {
      if (stack.length > floor) stack.pop();
      continue;
    }
    if (move.op === "reset") {
      stack.length = Math.min(stack.length, floor);
      continue;
    }
    const top = stack[stack.length - 1];
    const typed = move.word?.trim().toLowerCase() ?? "";
    // Typing the opposite of the last step takes it back, as replay does.
    if (top && stack.length > floor && top.word === typed && top.op !== move.op) {
      stack.pop();
      continue;
    }
    const word = move.word?.trim().toLowerCase() ?? "";
    if ((move.op === "+" || move.op === "-") && word.length > 0) {
      stack.push({ op: move.op, word });
    }
  }
  return stack;
}

/**
 * "apple + x − y". With a middle word, it sits after the step that reached it:
 * "apple + x → tree − y". `via.at` counts equation steps, not moves.
 */
export function formatEquation(
  start: string,
  steps: readonly AppliedStep[],
  via?: { word: string; at: number } | null,
): string {
  let text = start;
  steps.forEach((step, index) => {
    if (via && index === via.at) text += ` → ${via.word}`;
    const sign = step.op === "+" ? "+" : "−";
    text += ` ${sign} ${step.word}`;
  });
  return text;
}

/** Where the player is headed now: the middle word until it is reached, then the goal. */
export function currentTarget(
  puzzle: { goal: string; accepted: readonly string[]; via?: { word: string; accepted: readonly string[] } },
  reachedVia: boolean,
): { word: string; accepted: readonly string[]; isVia: boolean } {
  if (puzzle.via && !reachedVia) return { word: puzzle.via.word, accepted: puzzle.via.accepted, isVia: true };
  return { word: puzzle.goal, accepted: puzzle.accepted, isVia: false };
}

/** True once the player has reached the middle word on this board. */
export function hasViaMarker(moves: readonly Move[]): boolean {
  return moves.some((move) => move.op === "via");
}

export function describeMoveError(error: string): string {
  switch (error) {
    case "Unknown word":
      return "That word isn’t in the vocabulary.";
    case "Banned operand":
      return "You can’t use the start word, the goal, the middle word, or an obvious variant.";
    case "Middle word is locked":
      return "You’ve reached the middle word. Steps before it can’t be undone.";
    case "Word already used":
      return "That word is already in the equation.";
    case "Move limit exceeded":
      return `You’ve used all ${MAX_MOVES} moves.`;
    case "Nothing to undo":
      return "Nothing to undo.";
    case "Missing word":
      return "Type a word first.";
    default:
      return error;
  }
}

function normalizeMove(move: Move): Move {
  if (move.op === "undo" || move.op === "reset" || move.op === "via") return { op: move.op };
  return { op: move.op, word: (move.word ?? "").trim().toLowerCase() };
}

/** Validate one more move with replay(), which also enforces undo and bans. */
export function commitMove(input: PlayInput, move: Move): CommitResult {
  const next = normalizeMove(move);
  if ((next.op === "+" || next.op === "-") && (next.word === undefined || next.word.length === 0)) {
    return { ok: false, error: "Missing word" };
  }
  const moves = [...input.moves, next];
  const result = replay({ ...input, moves });
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, moves, result };
}

export function playMoves(input: PlayInput) {
  return replay(input);
}
