import { afterEach, describe, expect, it, vi } from "vitest";
import { replay } from "@wordelate/game-math";
import type { Puzzle } from "../src/lib/puzzles.js";
import { SCHEDULE_EPOCH } from "../src/lib/puzzles.js";
import { movesFromAnswer, resumeDay } from "../src/lib/resume.js";
import { shiftDay } from "../src/lib/standings.js";
import { loadGame, readResume, saveGame, storageGet, storageSet, writeResume } from "../src/lib/storage.js";

function puzzle(id: string, extra: Partial<Puzzle> = {}): Puzzle {
  return {
    id,
    start: "cat",
    goal: "dog",
    par: 2,
    solution: [],
    solutionSimilarity: 0.8,
    here: "dog",
    accepted: [],
    ...extra,
  };
}

const list = [puzzle("p0"), puzzle("p1"), puzzle("p2"), puzzle("p3")];
const day = (n: number) => shiftDay(SCHEDULE_EPOCH, n);

describe("resumeDay", () => {
  const today = day(3);

  it("opens today with no record", () => {
    expect(resumeDay(list, today, null)).toBe(today);
  });

  it("goes back to a past day chosen earlier today", () => {
    expect(resumeDay(list, today, { puzzleId: "p1", day: day(1), on: today })).toBe(day(1));
  });

  it("opens the new puzzle on a new day", () => {
    expect(resumeDay(list, today, { puzzleId: "p1", day: day(1), on: day(2) })).toBe(today);
  });

  it("ignores a record whose day now has a different puzzle", () => {
    expect(resumeDay(list, today, { puzzleId: "other", day: day(1), on: today })).toBe(today);
  });

  it("never opens a future or unscheduled day", () => {
    expect(resumeDay(list, day(1), { puzzleId: "p2", day: day(2), on: day(1) })).toBe(day(1));
    expect(resumeDay(list, today, { puzzleId: "p0", day: day(-5), on: today })).toBe(today);
  });
});

describe("movesFromAnswer", () => {
  const steps = [
    { op: "+" as const, word: "puppy" },
    { op: "-" as const, word: "kitten" },
  ];

  it("rebuilds a plain answer", () => {
    expect(movesFromAnswer(puzzle("p"), { start: "cat", goal: "dog", steps })).toEqual(steps);
  });

  it("puts the middle-word marker after the steps that reached it", () => {
    const withVia = puzzle("p", { via: { word: "pet", accepted: [], at: 1 } });
    expect(movesFromAnswer(withVia, { start: "cat", goal: "dog", steps, via: "pet", viaAt: 1 })).toEqual([
      steps[0],
      { op: "via" },
      steps[1],
    ]);
  });

  it("refuses an answer for another puzzle or a bad middle word", () => {
    const withVia = puzzle("p", { via: { word: "pet", accepted: [], at: 1 } });
    expect(movesFromAnswer(puzzle("p"), { start: "cat", goal: "fox", steps })).toBeNull();
    expect(movesFromAnswer(puzzle("p"), { start: "cat", goal: "dog", steps: [] })).toBeNull();
    expect(movesFromAnswer(puzzle("p"), { start: "cat", goal: "dog", steps, via: "pet", viaAt: 1 })).toBeNull();
    expect(movesFromAnswer(withVia, { start: "cat", goal: "dog", steps })).toBeNull();
    expect(movesFromAnswer(withVia, { start: "cat", goal: "dog", steps, via: "pet", viaAt: 2 })).toBeNull();
    expect(movesFromAnswer(withVia, { start: "cat", goal: "dog", steps, via: "toy", viaAt: 1 })).toBeNull();
  });

  it("replays to the same equation the board stored", () => {
    const vectors: Record<string, Float32Array> = {
      cat: new Float32Array([1, 0, 0]),
      dog: new Float32Array([0, 1, 0]),
      puppy: new Float32Array([0, 1, 0.2]),
      kitten: new Float32Array([0.9, 0, 0.1]),
    };
    const moves = movesFromAnswer(puzzle("p"), { start: "cat", goal: "dog", steps });
    const played = replay({
      start: vectors.cat!,
      goal: vectors.dog!,
      startWord: "cat",
      goalWord: "dog",
      moves: moves!,
      vectorFor: (word) => vectors[word] ?? null,
      banned: [],
      maxMoves: 16,
    });
    expect(played.ok && played.equation).toEqual(steps);
  });
});

describe("saving on this device", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the resume point", () => {
    writeResume({ puzzleId: "p1", day: day(1), on: day(3) });
    expect(readResume()).toEqual({ puzzleId: "p1", day: day(1), on: day(3) });
  });

  it("keeps saving other keys after one write fails, and reads its own latest value", () => {
    const backing = new Map<string, string>();
    let full = true;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full && key === "big") throw new Error("QuotaExceededError");
        backing.set(key, value);
      },
      removeItem: (key: string) => backing.delete(key),
      key: (i: number) => [...backing.keys()][i] ?? null,
      get length() {
        return backing.size;
      },
    });
    backing.set("big", "old");
    storageSet("big", "new");
    expect(storageGet("big")).toBe("new");

    // A failed write no longer stops the game from being saved.
    saveGame("p1", { moves: [{ op: "+", word: "puppy" }], gaveUp: false });
    expect(backing.has("wordelate.game.p1")).toBe(true);
    expect(loadGame("p1")?.moves).toEqual([{ op: "+", word: "puppy" }]);

    full = false;
    storageSet("big", "newer");
    expect(backing.get("big")).toBe("newer");
    expect(storageGet("big")).toBe("newer");
  });
});
