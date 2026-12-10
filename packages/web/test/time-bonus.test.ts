import { describe, expect, it } from "vitest";
import { shareText } from "../src/lib/game.js";
import {
  TIME_BONUS_MAX,
  TIME_BONUS_SECONDS_PER_POINT,
  averageGuessMs,
  bonusInScore,
  clampBonus,
  msUntilBonusDrops,
  scoreForMoves,
  scoreForWin,
  timeBonusFor,
  timeBonusForPlay,
} from "../src/lib/score.js";
import { loadGame, recordWin, saveGame, storageRemove } from "../src/lib/storage.js";
import { grantedBonus } from "../src/worker/handle.js";

const S = 1000;

describe("time bonus config", () => {
  it("is 0 to 9, one point per 2 s, reaching 0 at an average of 20 s", () => {
    expect(TIME_BONUS_MAX).toBe(9);
    expect(TIME_BONUS_SECONDS_PER_POINT).toBe(2);
    expect((TIME_BONUS_MAX + 1) * TIME_BONUS_SECONDS_PER_POINT).toBe(20);
  });
});

describe("timeBonusFor", () => {
  it("loses one point per 2 s of average and is 0 from 20 s", () => {
    const table: [number, number][] = [
      [0, 9],
      [1.9 * S, 9],
      [3.999 * S, 9],
      [4 * S, 8],
      [5.999 * S, 8],
      [6 * S, 7],
      [10 * S, 5],
      [16 * S, 2],
      [18 * S, 1],
      [19.999 * S, 1],
      [20 * S, 0],
      [60 * S, 0],
      [86_400 * S, 0],
    ];
    for (const [average, bonus] of table) expect([average, timeBonusFor(average)]).toEqual([average, bonus]);
  });

  it("never goes below 0 or above the max, and treats broken input as 0", () => {
    for (const bad of [Number.NaN, -1, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]) {
      expect(timeBonusFor(bad)).toBe(0);
    }
    for (let ms = 0; ms <= 20 * S; ms += 37) {
      const bonus = timeBonusFor(ms);
      expect(Number.isInteger(bonus)).toBe(true);
      expect(bonus).toBeGreaterThanOrEqual(0);
      expect(bonus).toBeLessThanOrEqual(9);
    }
  });

  it("only ever goes down as the average grows", () => {
    let last = 9;
    for (let ms = 0; ms <= 21 * S; ms += 50) {
      const bonus = timeBonusFor(ms);
      expect(bonus).toBeLessThanOrEqual(last);
      last = bonus;
    }
  });

  it("follows a different step when configured", () => {
    expect(timeBonusFor(3.9 * S, { secondsPerPoint: 2 })).toBe(9);
    expect(timeBonusFor(4 * S, { secondsPerPoint: 2 })).toBe(8);
    expect(timeBonusFor(20 * S, { secondsPerPoint: 2 })).toBe(0);
    expect(timeBonusFor(0, { max: 5, secondsPerPoint: 1 })).toBe(5);
    expect(timeBonusFor(1000, { secondsPerPoint: 0 })).toBe(0);
  });
});

describe("timeBonusForPlay", () => {
  it("uses the average time per guess, so more guesses are not punished", () => {
    // 3 guesses in 12 s and 12 guesses in 48 s are both 4 s a guess.
    expect(timeBonusForPlay(12 * S, 3)).toBe(8);
    expect(timeBonusForPlay(48 * S, 12)).toBe(8);
    expect(averageGuessMs(48 * S, 12)).toBe(4 * S);
  });

  it("earns nothing without a guess", () => {
    expect(timeBonusForPlay(1 * S, 0)).toBe(0);
    expect(averageGuessMs(1 * S, 0)).toBe(Number.POSITIVE_INFINITY);
  });

  it("treats a clock that ran backwards as no time", () => {
    expect(timeBonusForPlay(-5 * S, 2)).toBe(9);
  });
});

describe("adding the bonus to a score", () => {
  it("holds the bonus to whole points from 0 to 9", () => {
    expect(clampBonus(-3)).toBe(0);
    expect(clampBonus(4.8)).toBe(4);
    expect(clampBonus(10)).toBe(9);
    expect(clampBonus(1e9)).toBe(9);
    expect(clampBonus(Number.NaN)).toBe(0);
  });

  it("never adds less than 0 or more than 9 to the move points", () => {
    for (let moves = 1; moves <= 16; moves++) {
      for (const bonus of [-100, -1, 0, 3, 9, 10, 500, Number.NaN]) {
        const added = scoreForWin(moves, bonus) - scoreForMoves(moves);
        expect(added).toBeGreaterThanOrEqual(0);
        expect(added).toBeLessThanOrEqual(9);
      }
    }
    expect(scoreForWin(3, 7)).toBe(137);
  });

  it("reads the bonus back out of a stored score, and refuses one that cannot be", () => {
    expect(bonusInScore(137, 3)).toBe(7);
    expect(bonusInScore(130, 3)).toBe(0);
    expect(bonusInScore(140, 3)).toBeNull();
    expect(bonusInScore(129, 3)).toBeNull();
    expect(bonusInScore(9, 16)).toBe(9);
    expect(bonusInScore(10, 16)).toBeNull();
    expect(bonusInScore(130.5, 3)).toBeNull();
  });
});

describe("msUntilBonusDrops", () => {
  it("points at the exact moment the next guess would bank one point less", () => {
    for (const guesses of [0, 1, 2, 5, 15]) {
      for (let elapsed = 0; elapsed < 200 * S; elapsed += 777) {
        const next = guesses + 1;
        const now = timeBonusForPlay(elapsed, next);
        const wait = msUntilBonusDrops(elapsed, guesses);
        if (now === 0) {
          expect(wait).toBeNull();
          continue;
        }
        expect(wait).not.toBeNull();
        const at = elapsed + (wait ?? 0);
        expect(timeBonusForPlay(at - 1, next)).toBe(now);
        expect(timeBonusForPlay(at, next)).toBe(now - 1);
      }
    }
  });
});

describe("grantedBonus on the Worker", () => {
  const start = 1_000_000;

  it("gives nothing without a Begin on record", () => {
    expect(grantedBonus({ startedAt: null, now: start + 1000, claimedMs: 500, guesses: 1 })).toBe(0);
  });

  it("trusts the page's time when it is within the slack of the Worker's clock", () => {
    // The Worker saw 4 s, the page says 2.9 s: inside the 3 s slack, so 2.9 s a guess earns 9.
    expect(grantedBonus({ startedAt: start, now: start + 4000, claimedMs: 2900, guesses: 1 })).toBe(9);
  });

  it("never lets a page claim more than the slack quicker than the Worker saw", () => {
    // The Worker saw 30 s for one guess. A claim of 0 s is raised to 27 s, which earns 0.
    expect(grantedBonus({ startedAt: start, now: start + 30_000, claimedMs: 0, guesses: 1 })).toBe(0);
    // Spread over 4 guesses the floor is 27 s / 4 = 6.75 s a guess, which earns 7.
    expect(grantedBonus({ startedAt: start, now: start + 30_000, claimedMs: 0, guesses: 4 })).toBe(7);
  });

  it("never uses a claim longer than the Worker's own clock", () => {
    expect(grantedBonus({ startedAt: start, now: start + 2000, claimedMs: 999_999, guesses: 1 })).toBe(9);
  });

  it("uses the Worker's clock when the page sends no time", () => {
    expect(grantedBonus({ startedAt: start, now: start + 9000, claimedMs: null, guesses: 2 })).toBe(8);
  });

  it("stays inside 0 to 9 for any input", () => {
    for (const now of [start - 5000, start, start + 1, start + 1e9]) {
      for (const claimedMs of [null, 0, 1e12]) {
        for (const guesses of [0, 1, 16]) {
          const bonus = grantedBonus({ startedAt: start, now, claimedMs, guesses });
          expect(bonus).toBeGreaterThanOrEqual(0);
          expect(bonus).toBeLessThanOrEqual(9);
        }
      }
    }
  });
});

describe("saving the clock on this device", () => {
  it("keeps the Begin and last move times with the saved game", () => {
    saveGame("tb-1", { moves: [{ op: "+", word: "cat" }], gaveUp: false, startedAt: 1000, lastMoveAt: 4000 });
    expect(loadGame("tb-1")).toEqual({ moves: [{ op: "+", word: "cat" }], gaveUp: false, startedAt: 1000, lastMoveAt: 4000 });
    storageRemove("wordelate.game.tb-1");
  });

  it("drops times that make no sense, and reads games saved before the bonus", () => {
    saveGame("tb-2", { moves: [], gaveUp: false, startedAt: 5000, lastMoveAt: 4000 });
    expect(loadGame("tb-2")).toEqual({ moves: [], gaveUp: false, startedAt: 5000 });
    saveGame("tb-2", { moves: [], gaveUp: false });
    expect(loadGame("tb-2")).toEqual({ moves: [], gaveUp: false });
    storageRemove("wordelate.game.tb-2");
  });

  it("adds a held bonus to the points a win records", () => {
    storageRemove("wordelate.scores");
    expect(recordWin({ puzzleId: "tb-a", moves: 3, day: "2026-11-18", bonus: 7 }).earned).toBe(137);
    expect(recordWin({ puzzleId: "tb-b", moves: 3, day: "2026-11-19", bonus: 42 }).earned).toBe(139);
    expect(recordWin({ puzzleId: "tb-c", moves: 3, day: "2026-11-20", bonus: -4 }).earned).toBe(130);
    expect(recordWin({ puzzleId: "tb-d", moves: 3, day: "2026-11-21" }).earned).toBe(130);
    storageRemove("wordelate.scores");
    storageRemove("wordelate.streak");
    storageRemove("wordelate.bestStreak");
  });
});

describe("share text", () => {
  const base = {
    day: "2026-11-20",
    start: "alpha",
    goal: "omega",
    movesUsed: 3,
    similarity: 1,
    won: true,
    points: 137,
    par: 2,
    streak: 1,
    practice: false,
  };

  it("mentions a time bonus on a win", () => {
    expect(shareText({ ...base, timeBonus: 7 })).toContain("in 3 moves (par 2). +7 time bonus.");
  });

  it("says nothing about a bonus of 0 or an untimed game", () => {
    expect(shareText({ ...base, timeBonus: 0 })).not.toContain("time bonus");
    expect(shareText({ ...base, timeBonus: null })).not.toContain("time bonus");
  });
});
