/**
 * Picking a game back up after a reload: which day to reopen, and rebuilding a solved
 * line from the board when this device never played it. No browser APIs.
 */
import type { Move } from "@wordelate/game-math";
import { puzzleAt } from "./puzzles.js";
import type { Puzzle } from "./puzzles.js";
import type { BoardStep } from "./standings.js";

/** Where the player was. Only honoured on the calendar day it was written. */
export type ResumePoint = { puzzleId: string; day: string; on: string };

/**
 * The scheduled day to open on load. Today, unless earlier today the player moved to a past
 * day that still has the same puzzle. A new day always opens on the new puzzle.
 */
export function resumeDay(puzzles: readonly Puzzle[], today: string, resume: ResumePoint | null): string {
  if (!resume || resume.on !== today || !(resume.day < today)) return today;
  const scheduled = puzzleAt(puzzles, resume.day);
  return scheduled && scheduled.id === resume.puzzleId ? resume.day : today;
}

/** A posted answer as the board returns it. `viaAt` is how many steps reached the middle word. */
export type PostedAnswer = {
  start: string;
  goal: string;
  steps: readonly BoardStep[];
  via?: string;
  viaAt?: number;
};

/**
 * The moves that replay a posted answer on this puzzle, or null when the answer belongs to a
 * different puzzle or is malformed. Replay still has the final say on whether they are legal.
 */
export function movesFromAnswer(puzzle: Puzzle, answer: PostedAnswer): Move[] | null {
  if (answer.start !== puzzle.start || answer.goal !== puzzle.goal) return null;
  const steps = answer.steps;
  if (!Array.isArray(steps) || steps.length < 1) return null;
  for (const step of steps) {
    if (!step || (step.op !== "+" && step.op !== "-") || typeof step.word !== "string" || step.word.length === 0) return null;
  }
  const moves: Move[] = steps.map((step) => ({ op: step.op, word: step.word }));
  if (!puzzle.via) return answer.via === undefined ? moves : null;
  const at = answer.viaAt;
  if (answer.via !== puzzle.via.word || at === undefined || !Number.isInteger(at) || at < 1 || at >= steps.length) return null;
  return [...moves.slice(0, at), { op: "via" }, ...moves.slice(at)];
}
