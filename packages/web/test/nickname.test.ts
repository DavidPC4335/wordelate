import { describe, expect, it } from "vitest";
import { NICKNAME_ADJECTIVES, NICKNAME_NOUNS, nicknameFor } from "../src/lib/nickname.js";
import { cleanName } from "../src/lib/standings.js";

describe("generated nicknames", () => {
  const id = "3f2a9c1e-8b7d-4e6f-a5c4-1d2e3f4a5b6c";

  it("gives the same name for the same player every time", () => {
    expect(nicknameFor(id)).toBe(nicknameFor(id));
  });

  it("is an adjective then a noun from the lists", () => {
    const [adjective, noun] = nicknameFor(id).split(" ");
    expect(NICKNAME_ADJECTIVES).toContain(adjective);
    expect(NICKNAME_NOUNS).toContain(noun);
  });

  it("spreads players across many names", () => {
    const names = new Set<string>();
    for (let i = 0; i < 2000; i++) names.add(nicknameFor(`00000000-0000-4000-8000-${String(i).padStart(12, "0")}`));
    expect(names.size).toBeGreaterThan(1200);
  });

  it("has enough words, no repeats, and every pairing fits the name rules", () => {
    expect(NICKNAME_ADJECTIVES.length).toBeGreaterThanOrEqual(25);
    expect(NICKNAME_ADJECTIVES.length).toBeLessThanOrEqual(50);
    expect(NICKNAME_NOUNS.length).toBeGreaterThanOrEqual(50);
    expect(NICKNAME_NOUNS.length).toBeLessThanOrEqual(75);
    expect(new Set(NICKNAME_ADJECTIVES).size).toBe(NICKNAME_ADJECTIVES.length);
    expect(new Set(NICKNAME_NOUNS).size).toBe(NICKNAME_NOUNS.length);
    for (const adjective of NICKNAME_ADJECTIVES) {
      for (const noun of NICKNAME_NOUNS) expect(cleanName(`${adjective} ${noun}`)).toBe(`${adjective} ${noun}`);
    }
  });
});
