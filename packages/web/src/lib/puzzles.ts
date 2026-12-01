import { isVariant } from "@wordelate/game-math";
import type { AppliedStep } from "./game.js";
import { daysBetween } from "./standings.js";
import morePuzzles from "./puzzles-more.json" with { type: "json" };

/** First scheduled day. Puzzle 0 is this date, then the list repeats in order. */
export const SCHEDULE_EPOCH = "2026-11-20";

export type Puzzle = {
  id: string;
  start: string;
  goal: string;
  par: number;
  solution: AppliedStep[];
  solutionSimilarity: number;
  here: string;
  accepted: readonly string[];
  /**
   * An optional middle word. The player must land on it first, then go on to the goal.
   * Puzzles without it play exactly as before, and their ids never mention it.
   */
  via?: PuzzleVia;
};

export type PuzzleVia = {
  word: string;
  /** Other words that also count as reaching it. Up to three. */
  accepted: readonly string[];
  /** How many steps of the sample solution reach it. Between 1 and par − 1. */
  at: number;
};

const WORD = /^[a-z]{1,32}$/;

function readVia(value: unknown, id: string, start: string, goal: string, solution: readonly AppliedStep[]): PuzzleVia | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) throw new Error(`Puzzle ${id} has an invalid middle word`);
  const word = typeof value.word === "string" ? value.word.trim().toLowerCase() : "";
  if (!WORD.test(word)) throw new Error(`Puzzle ${id} middle word must be lowercase a-z`);
  if (isVariant(word, start) || isVariant(word, goal)) {
    throw new Error(`Puzzle ${id} middle word must differ from the start and the goal`);
  }
  const rawAccepted = value.accepted ?? [];
  if (!Array.isArray(rawAccepted) || rawAccepted.length > 3) {
    throw new Error(`Puzzle ${id} middle word takes up to 3 accepted words`);
  }
  const accepted = rawAccepted.map((entry, index) => {
    const text = typeof entry === "string" ? entry.trim() : "";
    if (!WORD.test(text)) throw new Error(`Puzzle ${id} middle accepted word ${index + 1} must be lowercase a-z`);
    return text;
  });
  const at = value.at;
  if (typeof at !== "number" || !Number.isInteger(at) || at < 1 || at >= solution.length) {
    throw new Error(`Puzzle ${id} middle word must be reached after a step of the solution, before the last`);
  }
  if (solution.some((step) => isVariant(step.word, word))) {
    throw new Error(`Puzzle ${id} solution cannot use the middle word`);
  }
  return { word, accepted, at };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readSolution(value: unknown, id: string): AppliedStep[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`Puzzle ${id} is missing a solution`);
  }
  return value.map((step, index) => {
    if (!isRecord(step)) throw new Error(`Puzzle ${id} solution step ${index} is invalid`);
    const op = step.op;
    const word = step.word;
    if (op !== "+" && op !== "-") {
      throw new Error(`Puzzle ${id} solution step ${index} has a bad operation`);
    }
    if (typeof word !== "string" || word.trim().length === 0) {
      throw new Error(`Puzzle ${id} solution step ${index} is missing a word`);
    }
    return { op, word: word.trim().toLowerCase() };
  });
}

function readAccepted(value: unknown, id: string): string[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3) {
    throw new Error(`Puzzle ${id} needs 2 or 3 accepted words`);
  }
  return value.map((entry, index) => {
    if (typeof entry !== "string") {
      throw new Error(`Puzzle ${id} accepted word ${index + 1} must be lowercase a-z`);
    }
    const word = entry.trim();
    if (!/^[a-z]+$/.test(word)) {
      throw new Error(`Puzzle ${id} accepted word ${index + 1} must be lowercase a-z`);
    }
    return word;
  });
}

export function parsePuzzleFile(data: unknown): Puzzle[] {
  if (!Array.isArray(data)) throw new Error("Puzzle file must be a list");
  const ids = new Set<string>();
  const puzzles = data.map((row, index) => {
    if (!isRecord(row)) throw new Error(`Puzzle ${index + 1} is not an object`);
    const id = row.id;
    const start = row.start;
    const goal = row.goal;
    const par = row.par;
    const solutionSimilarity = row.solutionSimilarity;
    const here = row.here;
    if (typeof id !== "string" || id.length === 0) {
      throw new Error(`Puzzle ${index + 1} is missing an id`);
    }
    if (ids.has(id)) throw new Error(`Duplicate puzzle id ${id}`);
    ids.add(id);
    if (typeof start !== "string" || typeof goal !== "string") {
      throw new Error(`Puzzle ${id} needs a start and a goal`);
    }
    const solution = readSolution(row.solution, id);
    if (typeof par !== "number" || par !== solution.length) {
      throw new Error(`Puzzle ${id} par does not match the solution length`);
    }
    if (typeof solutionSimilarity !== "number" || !Number.isFinite(solutionSimilarity)) {
      throw new Error(`Puzzle ${id} is missing solutionSimilarity`);
    }
    if (typeof here !== "string" || here.length === 0) {
      throw new Error(`Puzzle ${id} is missing here`);
    }
    const accepted = readAccepted(row.accepted, id);
    const startWord = start.trim().toLowerCase();
    const goalWord = goal.trim().toLowerCase();
    const via = readVia(row.via, id, startWord, goalWord, solution);
    const puzzle: Puzzle = {
      id,
      start: startWord,
      goal: goalWord,
      par,
      solution,
      solutionSimilarity,
      here: here.trim().toLowerCase(),
      accepted,
    };
    // Left off entirely when absent, so stored rows without one stay byte-for-byte the same.
    if (via) puzzle.via = via;
    return puzzle;
  });
  if (puzzles.length === 0) throw new Error("Puzzle file is empty");
  return puzzles;
}

/**
 * A free pair from Admin. There is no authored solution to reveal. `similarity` is 0 to 1.
 * A middle word, when given, is part of the id so two playtests never share saved state.
 */
export function customPuzzle(start: string, goal: string, similarity = 0.75, via?: string | null): Puzzle {
  const startWord = start.trim().toLowerCase();
  const goalWord = goal.trim().toLowerCase();
  const viaWord = via?.trim().toLowerCase() ?? "";
  const made: Puzzle = {
    id: viaWord ? `custom-${startWord}-${viaWord}-${goalWord}` : `custom-${startWord}-${goalWord}`,
    start: startWord,
    goal: goalWord,
    par: 0,
    solution: [],
    solutionSimilarity: similarity,
    here: goalWord,
    accepted: [],
  };
  // A playtest has no sample solution, so `at` is not meaningful here.
  if (viaWord) made.via = { word: viaWord, accepted: [], at: 0 };
  return made;
}

/** The puzzle scheduled for an Eastern calendar day. The list order is the schedule. */
export function puzzleForDay(puzzles: readonly Puzzle[], day: string): Puzzle | null {
  if (puzzles.length === 0) return null;
  const delta = daysBetween(SCHEDULE_EPOCH, day);
  if (delta == null) return null;
  const index = ((delta % puzzles.length) + puzzles.length) % puzzles.length;
  return puzzles[index] ?? null;
}

/**
 * The puzzle at that calendar day, with no wrap. A day before the schedule, or past
 * the end of the list, has no puzzle. This is the schedule the admin stack uses.
 */
export function puzzleAt(puzzles: readonly Puzzle[], day: string): Puzzle | null {
  const delta = daysBetween(SCHEDULE_EPOCH, day);
  if (delta == null || delta < 0 || delta >= puzzles.length) return null;
  return puzzles[delta] ?? null;
}

/** Daily puzzles plus the extra complex set. Accepted words stay on each row. */
export function mergePuzzles(main: unknown): Puzzle[] {
  if (!Array.isArray(main) || !Array.isArray(morePuzzles)) {
    throw new Error("Puzzle file must be a list");
  }
  return parsePuzzleFile([...main, ...morePuzzles]);
}
