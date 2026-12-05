/** Fetching what a game needs before it can start: the vocabulary pack and the puzzle list. */
import { loadPack } from "./pack.js";
import type { Pack, PackProgress } from "./pack.js";
import { mergePuzzles, parsePuzzleFile } from "./puzzles.js";
import type { Puzzle } from "./puzzles.js";

export type PackState =
  | { status: "loading"; progress: PackProgress }
  | { status: "ready"; pack: Pack }
  | { status: "error"; message: string };

const PACK_URL = "/vocab/nearest.i8";

let packPromise: Promise<Pack> | null = null;

/** One download per page. A failed download can be tried again. */
export function loadPackOnce(onProgress: (progress: PackProgress) => void): Promise<Pack> {
  if (!packPromise) {
    packPromise = loadPack(PACK_URL, onProgress).catch((error: unknown) => {
      packPromise = null;
      throw error;
    });
  }
  return packPromise;
}

/**
 * What this page knows how to play. The schedule names the lowest level it serves to.
 * 2 added middle words.
 */
const CLIENT_LEVEL = 2;
const RELOAD_KEY = "wordelate:reloaded-for";

/** A page older than the schedule reloads itself once, so it never plays a puzzle it cannot score. */
function reloadIfStale(needed: unknown): boolean {
  if (typeof needed !== "number" || !(needed > CLIENT_LEVEL)) return false;
  try {
    if (sessionStorage.getItem(RELOAD_KEY) === String(needed)) return false;
    sessionStorage.setItem(RELOAD_KEY, String(needed));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** The published schedule, then the built-in list if the schedule cannot be reached. */
export async function loadPublishedPuzzles(): Promise<Puzzle[]> {
  try {
    const response = await fetch("/api/schedule", { credentials: "same-origin" });
    if (response.ok) {
      const body = (await response.json()) as { puzzles?: unknown; minClient?: unknown };
      if (reloadIfStale(body.minClient)) return new Promise<Puzzle[]>(() => {});
      if (Array.isArray(body.puzzles) && body.puzzles.length > 0) return parsePuzzleFile(body.puzzles);
    }
  } catch {
    // The built-in list below keeps the game playable.
  }
  const response = await fetch("/puzzles.json");
  if (!response.ok) throw new Error(`Puzzle list failed (${response.status})`);
  return mergePuzzles(await response.json());
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}
