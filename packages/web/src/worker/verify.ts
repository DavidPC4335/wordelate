import { cosine, replay } from "@wordelate/game-math";
import type { Move } from "@wordelate/game-math";
import type { BoardAnswer, BoardStep } from "../lib/standings.js";
import { LABEL_NEAR_DUPLICATE_CUTOFF, LABEL_WARM_SIMILARITY, MAX_MOVES, countsAsWin, hereAtPosition } from "../lib/game.js";
import { nearestLabels, rowFor } from "../lib/pack.js";
import type { Pack } from "../lib/pack.js";
import type { Puzzle } from "../lib/puzzles.js";
import { scoreForMoves } from "../lib/storage.js";

/** Every move can be taken back once, by undo or reset, so a log is at most twice the cap. */
export const MAX_LOG = MAX_MOVES * 2;

/**
 * True when the same nearest-word rule the page uses puts this position on `target`.
 * The scan blocks, since a Worker has no page to keep responsive.
 */
async function landsOn(
  pack: Pack,
  puzzle: Puzzle,
  position: Float32Array,
  equationWords: readonly string[],
  target: { word: string; accepted: readonly string[]; vector: Float32Array },
): Promise<boolean> {
  const start = rowFor(pack, puzzle.start);
  if (!start) return false;
  const anchors = [{ word: puzzle.start, vector: start }];
  for (const word of equationWords) {
    const vector = rowFor(pack, word);
    if (!vector) return false;
    anchors.push({ word, vector });
  }
  const similarity = cosine(position, target.vector);
  const labels = await nearestLabels(
    pack,
    position,
    anchors,
    target.word,
    LABEL_NEAR_DUPLICATE_CUTOFF,
    similarity,
    LABEL_WARM_SIMILARITY,
    { blocking: true },
  );
  const here = hereAtPosition({
    startWord: puzzle.start,
    equationWords,
    nearest: labels[0] ?? null,
  });
  return countsAsWin({
    similarity,
    hereWord: here,
    goalWord: target.word,
    movesUsed: equationWords.length,
    acceptedWords: target.accepted,
  });
}

/**
 * Replay the submitted equation and accept it only when the same nearest-word
 * rule the page uses calls it a win. The score is the move count, computed here.
 *
 * `steps` is the page's full log: undo and reset appear as the inverse of each step
 * they took back. They are free, so the log can be up to twice the move cap. The
 * stored answer is the path that was left at the end, which is what the board shows.
 *
 * On a puzzle with a middle word, `viaAt` says how many steps reached it. The
 * first `viaAt` steps must land on the middle word, and the whole equation, with
 * undo locked at that point, must land on the goal. A missing or extra `viaAt`
 * never scores, so an older page cannot skip the middle word.
 */
export async function verifySolution(
  pack: Pack,
  puzzle: Puzzle,
  steps: readonly BoardStep[],
  viaAt: number | null = null,
): Promise<{ score: number; moves: number; answer: BoardAnswer } | null> {
  if (steps.length < 1 || steps.length > MAX_LOG) return null;
  const via = puzzle.via ?? null;
  if ((via === null) !== (viaAt === null)) return null;
  if (viaAt !== null && (!Number.isInteger(viaAt) || viaAt < 1 || viaAt >= steps.length)) return null;
  const start = rowFor(pack, puzzle.start);
  const goal = rowFor(pack, puzzle.goal);
  if (!start || !goal) return null;
  const viaRow = via ? rowFor(pack, via.word) : null;
  if (via && !viaRow) return null;

  const sent: Move[] = steps.map((step) => ({ op: step.op, word: step.word }));
  const base = {
    start,
    goal,
    startWord: puzzle.start,
    goalWord: puzzle.goal,
    vectorFor: (word: string) => rowFor(pack, word),
    banned: [],
    maxMoves: MAX_MOVES,
    viaWord: via?.word,
  };

  if (via && viaRow && viaAt !== null) {
    const leg = replay({ ...base, moves: sent.slice(0, viaAt) });
    if (!leg.ok || leg.equationWords.length < 1) return null;
    const reached = await landsOn(pack, puzzle, leg.position, leg.equationWords, {
      word: via.word,
      accepted: via.accepted,
      vector: viaRow,
    });
    if (!reached) return null;
  }

  const moves = viaAt === null ? sent : [...sent.slice(0, viaAt), { op: "via" as const }, ...sent.slice(viaAt)];
  const played = replay({ ...base, moves });
  if (!played.ok || played.equationWords.length < 1 || played.movesUsed < 1) return null;
  if (viaAt !== null) {
    // The goal needs at least one word of its own after the middle word.
    if (!played.checkpoint || played.checkpoint.scoredIndex !== viaAt) return null;
    if (played.equationWords.length <= played.checkpoint.floor) return null;
  }
  const won = await landsOn(pack, puzzle, played.position, played.equationWords, {
    word: puzzle.goal,
    accepted: puzzle.accepted,
    vector: goal,
  });
  if (!won) return null;
  if (steps.length !== played.scoredSteps.length) return null;
  for (let i = 0; i < steps.length; i++) {
    const scored = played.scoredSteps[i];
    const step = steps[i];
    if (!scored || !step || scored.word !== step.word || scored.op !== step.op) return null;
  }
  const answer: BoardAnswer = {
    puzzleId: puzzle.id,
    start: puzzle.start,
    goal: puzzle.goal,
    steps: played.equation,
  };
  if (via && played.checkpoint) {
    answer.via = via.word;
    // On the stored path, the middle word sits after this many of its steps.
    answer.viaAt = played.checkpoint.floor;
  }
  return { score: scoreForMoves(played.movesUsed), moves: played.movesUsed, answer };
}
