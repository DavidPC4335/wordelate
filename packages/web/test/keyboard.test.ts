import { describe, expect, it } from "vitest";
import { keyboardOpen } from "../src/hooks/use-keyboard.js";

describe("keyboardOpen", () => {
  it("is closed whenever the word box is not focused", () => {
    expect(keyboardOpen({ focused: false, viewHeight: 300, tallest: 800 })).toBe(false);
  });

  it("is open once the visible area shrinks under a focused box", () => {
    expect(keyboardOpen({ focused: true, viewHeight: 420, tallest: 800 })).toBe(true);
  });

  it("is closed when the box keeps focus but the keyboard was put away", () => {
    expect(keyboardOpen({ focused: true, viewHeight: 790, tallest: 800 })).toBe(false);
  });

  it("falls back to focus alone without visualViewport", () => {
    expect(keyboardOpen({ focused: true, viewHeight: null, tallest: 800 })).toBe(true);
  });
});
