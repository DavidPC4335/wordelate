import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appliedSteps, formatEquation, shareText } from "../src/lib/game.js";
import type { Pack } from "../src/lib/pack.js";
import { customPuzzle, parsePuzzleFile } from "../src/lib/puzzles.js";
import type { Puzzle } from "../src/lib/puzzles.js";
import { formatBoardAnswer, formatPuzzle, parseAnswer } from "../src/lib/standings.js";
import type { BoardSnapshot } from "../src/lib/standings.js";
import { handleBoard } from "../src/worker/handle.js";
import type { BoardDeps } from "../src/worker/handle.js";
import type { Sql } from "../src/worker/sql.js";
import { verifySolution } from "../src/worker/verify.js";

const SECRET = "test-secret-test-secret-test-secret";
const SCHEMA = ["0001_board.sql", "0002_accounts.sql", "0003_profile.sql", "0004_admin.sql", "0005_time_bonus.sql"]
  .map((file) => readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"))
  .join("\n");
const NOW = Date.parse("2026-11-20T15:00:00.000Z");

/** alpha + leaf lands on tree. Then + wind lands on omega. + bridge goes straight to omega. */
function vectors(): Pack {
  const entries: { word: string; row: number[] }[] = [
    { word: "alpha", row: [1, 0, 0] },
    { word: "bridge", row: [-1, 1, 0] },
    { word: "leaf", row: [-1, 0, 1] },
    { word: "omega", row: [0, 1, 0] },
    { word: "side", row: [0.5, 1, 0.5] },
    { word: "tree", row: [0, 0, 1] },
    { word: "trees", row: [0, 0.1, 1] },
    { word: "wind", row: [0, 1, -1] },
  ];
  return {
    words: entries.map((entry) => entry.word),
    rows: entries.map((entry) => Float32Array.from(entry.row)),
    index: new Map(entries.map((entry, index) => [entry.word, index])),
    display: new Uint8Array(entries.length).fill(1),
  };
}

const plain: Puzzle = {
  id: "alpha-omega",
  start: "alpha",
  goal: "omega",
  par: 1,
  solution: [{ op: "+", word: "bridge" }],
  solutionSimilarity: 1,
  here: "omega",
  accepted: ["portal", "target"],
};

const viaPuzzle: Puzzle = {
  ...plain,
  par: 2,
  solution: [
    { op: "+", word: "leaf" },
    { op: "+", word: "wind" },
  ],
  via: { word: "tree", accepted: [], at: 1 },
};

const leafWind = [
  { op: "+" as const, word: "leaf" },
  { op: "+" as const, word: "wind" },
];

describe("verifySolution with a middle word", () => {
  it("scores a path that lands on the middle word, then the goal", async () => {
    const result = await verifySolution(vectors(), viaPuzzle, leafWind, 1);
    expect(result).not.toBeNull();
    expect(result?.moves).toBe(2);
    expect(result?.answer).toEqual({
      puzzleId: "alpha-omega",
      start: "alpha",
      goal: "omega",
      steps: leafWind,
      via: "tree",
      viaAt: 1,
    });
  });

  it("refuses the same path when the page does not say where the middle word was", async () => {
    expect(await verifySolution(vectors(), viaPuzzle, leafWind)).toBeNull();
  });

  it("refuses a path that skips the middle word", async () => {
    const skip = [
      { op: "+" as const, word: "bridge" },
      { op: "+" as const, word: "side" },
    ];
    expect(await verifySolution(vectors(), viaPuzzle, skip, 1)).toBeNull();
  });

  it("refuses a checkpoint at the wrong step, or with nothing after it", async () => {
    const three = [...leafWind, { op: "+" as const, word: "side" }];
    expect(await verifySolution(vectors(), viaPuzzle, three, 2)).toBeNull();
    expect(await verifySolution(vectors(), viaPuzzle, leafWind, 2)).toBeNull();
    expect(await verifySolution(vectors(), viaPuzzle, leafWind, 0)).toBeNull();
  });

  it("refuses an undo across the middle word", async () => {
    const back = [
      { op: "+" as const, word: "leaf" },
      { op: "-" as const, word: "leaf" },
      { op: "+" as const, word: "bridge" },
    ];
    expect(await verifySolution(vectors(), viaPuzzle, back, 1)).toBeNull();
  });

  it("refuses the middle word, or a form of it, as an operand", async () => {
    const cheat = [
      { op: "+" as const, word: "trees" },
      { op: "+" as const, word: "wind" },
    ];
    expect(await verifySolution(vectors(), viaPuzzle, cheat, 1)).toBeNull();
  });

  it("scores real moves only, and stores the path left after an undo or a reset past the middle word", async () => {
    const steps = [
      { op: "+" as const, word: "leaf" },
      { op: "+" as const, word: "side" },
      { op: "-" as const, word: "side" },
      { op: "+" as const, word: "wind" },
    ];
    const result = await verifySolution(vectors(), viaPuzzle, steps, 1);
    expect(result?.moves).toBe(3);
    expect(result?.answer.steps).toEqual(leafWind);
    expect(result?.answer.viaAt).toBe(1);
  });

  it("refuses a checkpoint on a puzzle without a middle word, and still scores it plainly", async () => {
    const bridge = [{ op: "+" as const, word: "bridge" }];
    expect(await verifySolution(vectors(), plain, leafWind, 1)).toBeNull();
    const result = await verifySolution(vectors(), plain, bridge);
    expect(result?.answer).toEqual({ puzzleId: "alpha-omega", start: "alpha", goal: "omega", steps: bridge });
  });
});

function openSql(): Sql {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  return {
    async get(statement, params) {
      const row = db.prepare(statement).get(...params);
      return (row as Record<string, unknown> | undefined) ?? null;
    },
    async all(statement, params) {
      return db.prepare(statement).all(...params) as Record<string, unknown>[];
    },
    async run(statement, params) {
      return Number(db.prepare(statement).run(...params).changes);
    },
    async batch(statements) {
      const changed: number[] = [];
      for (const item of statements) changed.push(Number(db.prepare(item.statement).run(...item.params).changes));
      return changed;
    },
  };
}

async function postScore(deps: BoardDeps, body: unknown): Promise<Response> {
  const opened = await handleBoard(
    new Request("http://127.0.0.1/api/session", { method: "POST", headers: { "cf-connecting-ip": "203.0.113.9" } }),
    deps,
  );
  const cookie = (opened.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  return handleBoard(
    new Request("http://127.0.0.1/api/score", {
      method: "POST",
      headers: { "content-type": "application/json", cookie, "cf-connecting-ip": "203.0.113.9" },
      body: JSON.stringify(body),
    }),
    deps,
  );
}

describe("score API with a middle word", () => {
  function deps(): BoardDeps {
    return {
      sql: openSql(),
      secret: SECRET,
      now: () => NOW,
      pack: vectors(),
      puzzle: (id) => (id === viaPuzzle.id ? viaPuzzle : null),
      dailyPuzzleId: viaPuzzle.id,
    };
  }

  it("asks an older page, which never sends via, to reload", async () => {
    const response = await postScore(deps(), { puzzleId: "alpha-omega", steps: leafWind });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: string }).error).toBe("Reload the page to play today's puzzle.");
  });

  it("rejects a via that is not a step count inside the equation", async () => {
    for (const via of [0, 2, 1.5, "1", -1]) {
      const response = await postScore(deps(), { puzzleId: "alpha-omega", steps: leafWind, via });
      expect(response.status).toBe(400);
    }
  });

  it("posts a full answer and shows the middle word on the board", async () => {
    const response = await postScore(deps(), { puzzleId: "alpha-omega", steps: leafWind, via: 1 });
    expect(response.status).toBe(200);
    const snapshot = (await response.json()) as BoardSnapshot;
    expect(snapshot.submitted).toEqual({ score: 140, counted: true, bonus: 0 });
    expect(snapshot.top[0]?.via).toBe("tree");
    expect(snapshot.top[0]?.viaAt).toBe(1);
    expect(snapshot.top[0]?.answer).toBe("alpha + leaf → tree + wind");
    expect(snapshot.top[0]?.puzzle).toBe("alpha → tree → omega");
  });
});

describe("puzzle file with a middle word", () => {
  const row = {
    id: "alpha-omega",
    start: "alpha",
    goal: "omega",
    par: 2,
    solution: leafWind,
    solutionSimilarity: 0.8,
    here: "omega",
    accepted: ["one", "two"],
  };

  it("reads an older row with no middle word exactly as before", () => {
    const [parsed] = parsePuzzleFile([row]);
    expect(parsed).not.toHaveProperty("via");
    expect(JSON.stringify(parsed)).not.toContain("via");
  });

  it("reads a middle word and lowercases it", () => {
    const [parsed] = parsePuzzleFile([{ ...row, via: { word: " Tree ", accepted: ["wood"], at: 1 } }]);
    expect(parsed?.via).toEqual({ word: "tree", accepted: ["wood"], at: 1 });
  });

  it("refuses a middle word that is the start, the goal, or used by the solution", () => {
    expect(() => parsePuzzleFile([{ ...row, via: { word: "omegas", accepted: [], at: 1 } }])).toThrow(/middle word must differ/);
    expect(() => parsePuzzleFile([{ ...row, via: { word: "alpha", accepted: [], at: 1 } }])).toThrow(/middle word must differ/);
    expect(() => parsePuzzleFile([{ ...row, via: { word: "wind", accepted: [], at: 1 } }])).toThrow(/cannot use the middle word/);
  });

  it("refuses a landing step outside the solution, and bad words", () => {
    for (const at of [0, 2, 1.5, "1"]) {
      expect(() => parsePuzzleFile([{ ...row, via: { word: "tree", accepted: [], at } }])).toThrow(/middle word must be reached/);
    }
    expect(() => parsePuzzleFile([{ ...row, via: { word: "tree house", accepted: [], at: 1 } }])).toThrow(/lowercase/);
    expect(() => parsePuzzleFile([{ ...row, via: { word: "tree", accepted: ["a", "b", "c", "d"], at: 1 } }])).toThrow(/up to 3/);
    expect(() => parsePuzzleFile([{ ...row, via: "tree" }])).toThrow(/invalid middle word/);
  });

  it("keeps playtest ids for plain pairs unchanged", () => {
    expect(customPuzzle("alpha", "omega").id).toBe("custom-alpha-omega");
    expect(customPuzzle("alpha", "omega").via).toBeUndefined();
    expect(customPuzzle("alpha", "omega", 0.7, "tree").id).toBe("custom-alpha-tree-omega");
  });
});

describe("answers and text with a middle word", () => {
  it("reads stored answers from before middle words unchanged", () => {
    const old = JSON.stringify({ puzzleId: "a-b", start: "a", goal: "b", steps: [{ op: "+", word: "x" }] });
    expect(parseAnswer(old)).toEqual({ puzzleId: "a-b", start: "a", goal: "b", steps: [{ op: "+", word: "x" }] });
  });

  it("drops a malformed middle word instead of the whole answer", () => {
    const base = { puzzleId: "a-b", start: "a", goal: "b", steps: [{ op: "+", word: "x" }, { op: "+", word: "y" }] };
    expect(parseAnswer(JSON.stringify({ ...base, via: "m", viaAt: 1 }))?.via).toBe("m");
    expect(parseAnswer(JSON.stringify({ ...base, via: "m", viaAt: 2 }))).toEqual(base);
    expect(parseAnswer(JSON.stringify({ ...base, via: "<b>", viaAt: 1 }))).toEqual(base);
  });

  it("formats the route, the answer and the equation", () => {
    expect(formatPuzzle({ start: "apple", goal: "beach", via: "tree" })).toBe("apple → tree → beach");
    expect(formatPuzzle({ start: "apple", goal: "beach" })).toBe("apple → beach");
    expect(
      formatBoardAnswer({ puzzleId: "x", start: "apple", goal: "beach", steps: leafWind, via: "tree", viaAt: 1 }),
    ).toBe("apple + leaf → tree + wind");
    expect(formatEquation("apple", leafWind, { word: "tree", at: 1 })).toBe("apple + leaf → tree + wind");
    expect(formatEquation("apple", leafWind)).toBe("apple + leaf + wind");
  });

  it("names the middle word in the share text", () => {
    const base = {
      day: "2026-11-20",
      start: "apple",
      goal: "beach",
      movesUsed: 3,
      similarity: 1,
      points: 140,
      par: 3,
      streak: 0,
      practice: false,
    };
    expect(shareText({ ...base, won: true, via: "tree" })).toContain("I got from apple via tree to beach in 3 moves");
    expect(shareText({ ...base, won: false, via: "tree" })).toContain("apple→tree→beach");
    expect(shareText({ ...base, won: true })).toContain("I got from apple to beach in 3 moves");
  });
});

describe("the equation shown after undo and reset", () => {
  it("clears to the start, or to the middle word once reached", () => {
    expect(appliedSteps([{ op: "+", word: "a" }, { op: "-", word: "b" }, { op: "reset" }])).toEqual([]);
    expect(
      appliedSteps([{ op: "+", word: "a" }, { op: "via" }, { op: "+", word: "b" }, { op: "+", word: "c" }, { op: "reset" }]),
    ).toEqual([{ op: "+", word: "a" }]);
    expect(appliedSteps([{ op: "+", word: "a" }, { op: "via" }, { op: "undo" }])).toEqual([{ op: "+", word: "a" }]);
  });

  it("treats typing the opposite of the last word as taking it back", () => {
    expect(appliedSteps([{ op: "+", word: "a" }, { op: "-", word: "a" }])).toEqual([]);
  });
});
