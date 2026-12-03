import { describe, expect, it } from "vitest";
import type { Pack } from "../src/lib/pack.js";
import { randomWord, suggestStep } from "../src/lib/pack.js";

function pack(entries: { word: string; row: number[]; display?: boolean }[]): Pack {
  return {
    words: entries.map((entry) => entry.word),
    rows: entries.map((entry) => Float32Array.from(entry.row)),
    index: new Map(entries.map((entry, index) => [entry.word, index])),
    display: Uint8Array.from(entries.map((entry) => (entry.display === false ? 0 : 1))),
  };
}

describe("randomWord", () => {
  const words = pack([
    { word: "apple", row: [1, 0] },
    { word: "apples", row: [1, 0.1] },
    { word: "ox", row: [0, 1] },
    { word: "hidden", row: [0, 1], display: false },
    { word: "new-york", row: [1, 1] },
    { word: "beach", row: [0.5, 0.5] },
  ]);

  it("only picks everyday display words of letters", () => {
    const seen = new Set<string>();
    for (let i = 0; i < words.words.length; i++) {
      const word = randomWord(words, [], () => i / words.words.length);
      if (word) seen.add(word);
    }
    expect([...seen].sort()).toEqual(["apple", "apples", "beach"]);
  });

  it("never repeats a word already in another box, or a form of it", () => {
    for (let i = 0; i < 6; i++) {
      let n = i;
      const cycling = () => (n++ % 6) / 6;
      expect(randomWord(words, ["apple"], cycling)).toBe("beach");
    }
  });

  it("returns null when nothing is left", () => {
    expect(randomWord(words, ["apple", "beach"])).toBeNull();
  });
});

describe("suggestStep", () => {
  const words = pack([
    { word: "start", row: [1, 0, 0] },
    { word: "goal", row: [0, 1, 0] },
    { word: "bridge", row: [-1, 1, 0] },
    { word: "away", row: [1, -1, 0] },
    { word: "side", row: [0, 0, 1] },
    { word: "secret", row: [-1, 1, 0], display: false },
  ]);
  const start = Float32Array.from([1, 0, 0]);
  const goal = Float32Array.from([0, 1, 0]);

  it("adds the word that points along the gap to the target", () => {
    expect(suggestStep(words, start, goal, ["start", "goal"])).toEqual({ op: "+", word: "bridge" });
  });

  it("subtracts a word that points against the gap", () => {
    expect(suggestStep(words, start, goal, ["start", "goal", "bridge"])).toEqual({ op: "-", word: "away" });
  });

  it("skips excluded words and words outside the display list", () => {
    expect(suggestStep(words, start, goal, ["start", "goal", "bridge", "away"])?.word).not.toBe("secret");
  });
});
