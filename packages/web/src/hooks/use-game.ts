import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Move } from "@wordelate/game-math";
import { cosine, isVariant, replay } from "@wordelate/game-math";
import type { AccountState } from "../lib/account-store.js";
import { beginPuzzle, joinBoard, loadBoard } from "../lib/board-api.js";
import {
  MAX_MOVES,
  commitMove,
  countsAsWin,
  currentTarget,
  describeMoveError,
  hereAtPosition,
  progressTowardGoal,
  LABEL_NEAR_DUPLICATE_CUTOFF,
  LABEL_WARM_SIMILARITY,
} from "../lib/game.js";
import { errorMessage, loadPackOnce, loadPublishedPuzzles } from "../lib/game-loader.js";
import type { PackState } from "../lib/game-loader.js";
import { closestWord, nearestLabels, rowFor, suggestStep } from "../lib/pack.js";
import { customPuzzle, puzzleAt } from "../lib/puzzles.js";
import type { Puzzle } from "../lib/puzzles.js";
import { movesFromAnswer, resumeDay } from "../lib/resume.js";
import { calendarDay, timeBonusForPlay } from "../lib/score.js";
import type { ScoreEntry } from "../lib/score.js";
import { getPlayerId, loadGame, readResume, saveGame, writeResume } from "../lib/storage.js";
import type { SavedGame } from "../lib/storage.js";

type NearestHit = { key: string; words: string[] };

function positionKey(puzzleId: string, moves: readonly Move[]): string {
  let key = puzzleId;
  for (const move of moves) {
    key += move.op === "undo" ? "\nundo" : `\n${move.op}\t${move.word ?? ""}`;
  }
  return key;
}

function isStaff(account: AccountState): boolean {
  return account.account?.role === "admin" || account.account?.role === "super";
}

/**
 * The board being played: which puzzle, the moves on it, where they land, and whether
 * that is a win. Recording a win lives in useWinRecorder.
 */
export function useGame({
  account,
  scoreLog,
  onNewBoard,
}: {
  account: AccountState;
  scoreLog: readonly ScoreEntry[];
  /** Called whenever a board starts fresh, so anything tied to the old board can be cleared. */
  onNewBoard: () => void;
}) {
  const [packState, setPackState] = useState<PackState>({
    status: "loading",
    progress: { ratio: 0, label: "Fetching vocabulary" },
  });
  const [puzzleError, setPuzzleError] = useState<string | null>(null);
  const [puzzles, setPuzzles] = useState<Puzzle[] | null>(null);
  const [puzzleId, setPuzzleId] = useState<string | null>(null);
  const [custom, setCustom] = useState<Puzzle | null>(null);
  const [moves, setMoves] = useState<Move[]>([]);
  /** When Begin was pressed on this board. Null before it, on a playtest, and on games saved before the time bonus. */
  const [startedAt, setStartedAt] = useState<number | null>(null);
  /** When the latest move on this board was made. The time bonus runs from Begin to the winning move. */
  const [lastMoveAt, setLastMoveAt] = useState<number | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [practice, setPractice] = useState(false);
  const [archiveDay, setArchiveDay] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [nearestHit, setNearestHit] = useState<NearestHit | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [formKey, setFormKey] = useState(0);
  const [hint, setHint] = useState<{ id: number; text: string } | null>(null);
  /**
   * The puzzle whose moves were rebuilt from the player's own board answer, because this
   * device never played them. That line is shown, never saved here, and never scores.
   */
  const [restoredFor, setRestoredFor] = useState<string | null>(null);
  const restoreTried = useRef(new Set<string>());
  const boardEpoch = useRef(0);
  const scanGeneration = useRef(0);
  // A win only scores when the player made a move on this puzzle in this session.
  // A board that was already won when it was opened never scores again.
  const armedPuzzle = useRef<string | null>(null);
  const newBoardRef = useRef(onNewBoard);
  newBoardRef.current = onNewBoard;

  useEffect(() => {
    getPlayerId();
    void joinBoard();
  }, []);

  useEffect(() => {
    let cancel = false;
    setPackState({
      status: "loading",
      progress: { ratio: 0, label: "Fetching vocabulary" },
    });
    loadPackOnce((progress) => {
      if (!cancel) setPackState({ status: "loading", progress });
    })
      .then((pack) => {
        if (!cancel) setPackState({ status: "ready", pack });
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setPackState({
            status: "error",
            message: errorMessage(error, "Could not load the vocabulary."),
          });
        }
      });

    loadPublishedPuzzles()
      .then((list) => {
        if (cancel) return;
        const first = list[0];
        if (!first) throw new Error("Puzzle list is empty");
        const today = calendarDay(new Date());
        // A reload goes back to the past day the player was on earlier today, with its saved moves.
        const day = resumeDay(list, today, readResume());
        const pick = puzzleAt(list, day) ?? first;
        const saved = loadGame(pick.id);
        setPuzzles(list);
        setPuzzleId(pick.id);
        setArchiveDay(day === today ? null : day);
        setMoves(saved?.moves ?? []);
        setGaveUp(saved?.gaveUp ?? false);
        setStartedAt(saved?.startedAt ?? null);
        setLastMoveAt(saved?.lastMoveAt ?? null);
        setHydrated(true);
        setPuzzleError(null);
      })
      .catch((error: unknown) => {
        if (!cancel) setPuzzleError(errorMessage(error, "Could not load the puzzles."));
      });

    return () => {
      cancel = true;
    };
  }, [loadAttempt]);

  const listed = puzzles?.find((item) => item.id === puzzleId) ?? null;
  const puzzle = custom && custom.id === puzzleId ? custom : listed;
  const pack = packState.status === "ready" ? packState.pack : null;
  const restored = Boolean(puzzle && restoredFor === puzzle.id);

  const played = useMemo(() => {
    if (!pack || !puzzle) return null;
    const start = rowFor(pack, puzzle.start);
    const goal = rowFor(pack, puzzle.goal);
    if (!start || !goal) {
      return { ok: false as const, error: "This puzzle uses a word that is not in the vocabulary." };
    }
    if (puzzle.via && !rowFor(pack, puzzle.via.word)) {
      return { ok: false as const, error: "This puzzle uses a word that is not in the vocabulary." };
    }
    return replay({
      start,
      goal,
      startWord: puzzle.start,
      goalWord: puzzle.goal,
      moves,
      vectorFor: (word) => rowFor(pack, word),
      banned: [],
      maxMoves: MAX_MOVES,
      viaWord: puzzle.via?.word,
    });
  }, [pack, puzzle, moves]);

  // Until the middle word is reached it is the target: the meter, the labels and the win check all aim at it.
  const checkpoint = played && played.ok ? played.checkpoint : null;
  const target = puzzle ? currentTarget(puzzle, checkpoint !== null) : null;
  const targetWord = target?.word ?? "";
  const targetRow = pack && target ? rowFor(pack, target.word) : null;
  const targetSimilarity =
    played && played.ok && targetRow ? (target?.isVia ? cosine(played.position, targetRow) : played.similarity) : 0;
  /** Words added since the middle word. The goal needs at least one. */
  const legWords = played && played.ok ? played.equationWords.length - (checkpoint?.floor ?? 0) : 0;

  useEffect(() => {
    if (!hydrated || !puzzle || practice || restored) return;
    const game: SavedGame = { moves, gaveUp };
    if (startedAt !== null) game.startedAt = startedAt;
    if (startedAt !== null && lastMoveAt !== null) game.lastMoveAt = lastMoveAt;
    saveGame(puzzle.id, game);
  }, [hydrated, puzzle, moves, gaveUp, practice, restored, startedAt, lastMoveAt]);

  // One scan of the vocabulary per position. The graph's label reads the same result.
  useEffect(() => {
    if (!pack || !puzzle || !played || !played.ok || targetWord.length === 0) {
      setNearestHit(null);
      return;
    }
    if (played.equationWords.length === 0) return;
    const start = rowFor(pack, puzzle.start);
    if (!start) return;
    const anchors = [{ word: puzzle.start, vector: start }];
    for (const word of played.equationWords) {
      const vector = rowFor(pack, word);
      if (vector) anchors.push({ word, vector });
    }
    const key = positionKey(puzzle.id, moves);
    const generation = scanGeneration.current + 1;
    scanGeneration.current = generation;
    nearestLabels(
      pack,
      played.position,
      anchors,
      targetWord,
      LABEL_NEAR_DUPLICATE_CUTOFF,
      targetSimilarity,
      LABEL_WARM_SIMILARITY,
    )
      .then((words) => {
        if (scanGeneration.current !== generation) return;
        setNearestHit({ key, words });
      })
      .catch(() => {
        if (scanGeneration.current !== generation) return;
        setNearestHit({ key, words: [] });
      });
  }, [pack, puzzle, played, moves, targetWord, targetSimilarity]);

  const hereKey = puzzle ? positionKey(puzzle.id, moves) : "";
  const atStart = !played || !played.ok || played.equationWords.length === 0;
  const pendingHere = Boolean(played && played.ok && !atStart && nearestHit?.key !== hereKey);
  /** The nearest words to this position, best first. Empty while the scan is still running. */
  const scanned = !pendingHere && nearestHit?.key === hereKey ? nearestHit.words : [];
  const hereWord =
    played && played.ok && puzzle
      ? hereAtPosition({
          startWord: puzzle.start,
          equationWords: played.equationWords,
          nearest: scanned[0] ?? null,
        })
      : null;
  const settledWord = pendingHere ? null : hereWord;
  const onTarget = Boolean(
    played &&
      played.ok &&
      puzzle &&
      target &&
      legWords >= 1 &&
      (countsAsWin({
        similarity: targetSimilarity,
        hereWord: settledWord,
        goalWord: target.word,
        movesUsed: played.equationWords.length,
        acceptedWords: target.accepted,
      }) ||
        (practice && !pendingHere && targetSimilarity >= puzzle.solutionSimilarity)),
  );
  const won = onTarget && target?.isVia === false;
  const atVia = onTarget && target?.isVia === true;

  /**
   * Today's puzzle is finished once this account has a score for it, even on a device
   * that never played the moves. A local win still uses its own path.
   */
  function solvedToday(): { moves: number; score: number } | null {
    if (practice || archiveDay || !puzzle || !puzzles) return null;
    const todayKey = calendarDay(new Date());
    const scheduled = puzzleAt(puzzles, todayKey);
    if (!scheduled || scheduled.id !== puzzle.id) return null;
    const remote = account.account?.today;
    if (remote && remote.puzzleId === puzzle.id) return { moves: remote.moves, score: remote.score };
    let best: ScoreEntry | null = null;
    for (const entry of scoreLog) {
      if (entry.puzzleId !== puzzle.id || entry.day !== todayKey) continue;
      if (!best || entry.score > best.score) best = entry;
    }
    return best ? { moves: best.moves, score: best.score } : null;
  }

  const solved = solvedToday();
  // Hold today's puzzle until we know whether the account already finished it.
  const checkingAccount = Boolean(puzzle && puzzles && !practice && !archiveDay && !solved && account.status === "loading" && puzzleAt(puzzles, calendarDay(new Date()))?.id === puzzle.id);
  // A restored line is always held, even when it wins: it is shown, never played or scored.
  const held = restored || (Boolean(solved) && !won);

  // Landing on the middle word locks it in. The marker costs no move, and the goal becomes the target.
  useEffect(() => {
    if (!atVia || held || checkingAccount || gaveUp) return;
    if (moves[moves.length - 1]?.op === "via") return;
    setMoves([...moves, { op: "via" }]);
    try {
      navigator.vibrate?.(30);
    } catch {
      // Vibration is a nicety. Some browsers refuse it.
    }
  }, [atVia, held, checkingAccount, gaveUp, moves]);

  // A score from another device closes this one. Drop a half-played line so it cannot finish.
  // Wait until the position is settled: right after a reload the vocabulary and the nearest-word
  // scan are still loading, and a saved winning path would look unfinished and be thrown away.
  const settled = Boolean(played && played.ok && !pendingHere);
  useEffect(() => {
    if (!held || !settled || restored) return;
    if (moves.length === 0 && !gaveUp) return;
    setMoves([]);
    setGaveUp(false);
    setRevealed(false);
  }, [held, settled, restored, moves.length, gaveUp]);

  // Then show the line that did solve it, from the player's own board answer, so the graph and
  // the equation match "already solved" instead of sitting empty. One try per puzzle per visit.
  useEffect(() => {
    if (!held || !settled || restored || !pack || !puzzle) return;
    if (moves.length > 0 || gaveUp || restoreTried.current.has(puzzle.id)) return;
    restoreTried.current.add(puzzle.id);
    const epoch = boardEpoch.current;
    const day = calendarDay(new Date());
    void loadBoard(day).then((snapshot) => {
      if (boardEpoch.current !== epoch || !snapshot || snapshot.day !== day || !snapshot.you) return;
      const line = movesFromAnswer(puzzle, snapshot.you);
      const start = rowFor(pack, puzzle.start);
      const goal = rowFor(pack, puzzle.goal);
      if (!line || !start || !goal) return;
      const check = replay({
        start,
        goal,
        startWord: puzzle.start,
        goalWord: puzzle.goal,
        moves: line,
        vectorFor: (word) => rowFor(pack, word),
        banned: [],
        maxMoves: MAX_MOVES,
        viaWord: puzzle.via?.word,
      });
      if (!check.ok) return;
      setRestoredFor(puzzle.id);
      setMoves(line);
    });
  }, [held, settled, restored, pack, puzzle, moves.length, gaveUp]);

  // Each leg fills the meter on its own: from the start to the middle word, then from there to the goal.
  const startRow = pack && puzzle ? rowFor(pack, puzzle.start) : null;
  const legStart = played && played.ok && played.checkpoint ? played.checkpoint.position : startRow;
  const progress =
    played && played.ok
      ? progressTowardGoal({
          similarity: targetSimilarity,
          startSimilarity: legStart && targetRow ? cosine(legStart, targetRow) : 0,
          won,
          // The same threshold measures both legs, as it does for a playtest win.
          threshold: puzzle?.solutionSimilarity,
        })
      : 0;

  /** One place that puts the board into a known state, so no stale result leaks across puzzles. */
  function startBoard(id: string, saved: SavedGame | null) {
    armedPuzzle.current = null;
    boardEpoch.current += 1;
    setRestoredFor(null);
    setPuzzleId(id);
    setMoves(saved?.moves ?? []);
    setGaveUp(saved?.gaveUp ?? false);
    setStartedAt(saved?.startedAt ?? null);
    setLastMoveAt(saved?.lastMoveAt ?? null);
    setRevealed(false);
    setMoveError(null);
    setNearestHit(null);
    setFormKey((key) => key + 1);
    newBoardRef.current();
  }

  function resetPuzzle() {
    if (!puzzle) return;
    // Starting over keeps the clock: the time bonus always runs from the first Begin.
    const kept: SavedGame = startedAt !== null && !practice ? { moves: [], gaveUp: false, startedAt } : { moves: [], gaveUp: false };
    if (!practice) saveGame(puzzle.id, kept);
    startBoard(puzzle.id, practice ? null : kept);
  }

  /**
   * An admin playtest of a free pair, never a daily or past-day puzzle. Only this offers
   * Play again, which keeps the same words and threshold and clears the board.
   */
  const playtest = Boolean(practice && custom && puzzle && custom.id === puzzle.id);

  /** Switch to a scheduled day. False when that day has no puzzle. */
  function playDay(day: string): boolean {
    if (!puzzles) return false;
    const todayKey = calendarDay(new Date());
    const scheduled = puzzleAt(puzzles, day);
    if (!scheduled) return false;
    setPractice(false);
    setCustom(null);
    setArchiveDay(day === todayKey ? null : day);
    startBoard(scheduled.id, loadGame(scheduled.id));
    writeResume({ puzzleId: scheduled.id, day, on: todayKey });
    return true;
  }

  /** A free pair for an admin. It never writes a score, a streak, or saved progress. */
  function playTest(startRaw: string, goalRaw: string, threshold: number, viaRaw = ""): string | null {
    if (!pack) return "Vocabulary is still loading.";
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) return "Threshold must be from 0 to 100.";
    const start = closestWord(pack, startRaw);
    const goal = closestWord(pack, goalRaw);
    if (!start || !goal) return "Type a start word and a goal word from the vocabulary.";
    if (start === goal) return "Pick two different words.";
    let via: string | null = null;
    if (viaRaw.trim().length > 0) {
      via = closestWord(pack, viaRaw);
      if (!via) return "Type a middle word from the vocabulary, or leave it blank.";
      if (isVariant(via, start) || isVariant(via, goal)) return "The middle word must differ from the start and the goal.";
    }
    const made = customPuzzle(start, goal, Math.round(threshold * 100) / 10000, via);
    setPractice(true);
    setCustom(made);
    setArchiveDay(null);
    startBoard(made.id, null);
    return null;
  }

  function attempt(move: Move): boolean {
    // Nothing is played until Begin starts the clock.
    if (held || checkingAccount || veiled) return false;
    if (!pack || !puzzle || !played || !played.ok) return false;
    const start = rowFor(pack, puzzle.start);
    const goal = rowFor(pack, puzzle.goal);
    if (!start || !goal) return false;
    const outcome = commitMove(
      {
        start,
        goal,
        startWord: puzzle.start,
        goalWord: puzzle.goal,
        moves,
        vectorFor: (word) => rowFor(pack, word),
        banned: [],
        maxMoves: MAX_MOVES,
        viaWord: puzzle.via?.word,
      },
      move,
    );
    if (!outcome.ok) {
      setMoveError(describeMoveError(outcome.error));
      return false;
    }
    armedPuzzle.current = puzzle.id;
    setMoves(outcome.moves);
    setLastMoveAt(Date.now());
    setMoveError(null);
    return true;
  }

  /**
   * Scheduled puzzles are timed. A playtest is not: it has no Begin and no time bonus.
   * Today's puzzle and past days both wait behind Begin, so the clock starts with the first look.
   */
  const timed = !playtest;
  const veiled = Boolean(
    hydrated && puzzle && timed && startedAt === null && moves.length === 0 && !gaveUp && !solved && !restored,
  );

  /** Start the clock and show the puzzle. Today's puzzle also tells the board, so the bonus can be checked. */
  function begin() {
    if (!puzzle || !veiled || checkingAccount) return;
    const now = Date.now();
    setStartedAt(now);
    setLastMoveAt(null);
    if (!practice && !archiveDay) {
      const id = puzzle.id;
      void beginPuzzle(id).then((ok) => {
        // One more try a moment later. The board keeps the first press it hears about.
        if (!ok) window.setTimeout(() => void beginPuzzle(id), 2000);
      });
    }
  }

  /**
   * The time bonus this board has earned, once it is won. Null when the board is untimed:
   * a playtest, or a game saved before the time bonus existed.
   */
  const finalBonus =
    won && startedAt !== null && lastMoveAt !== null && played && played.ok
      ? timeBonusForPlay(lastMoveAt - startedAt, played.movesUsed)
      : null;
  /** Time from Begin to the winning move, for the board to check against its own clock. */
  const elapsedMs = startedAt !== null && lastMoveAt !== null ? Math.max(0, lastMoveAt - startedAt) : null;

  function giveUp() {
    setGaveUp(true);
    setRevealed(true);
  }

  /**
   * Admin playtest only: put the word that best closes the gap to the current target in the box,
   * signed + or −. Never on a scheduled day, today's or an older one, and never for other players.
   */
  const canHint = Boolean(isStaff(account) && practice && custom && puzzle && custom.id === puzzle.id);
  function findSolution() {
    if (!canHint || !pack || !puzzle || !played || !played.ok || !targetRow) return;
    const exclude = [puzzle.start, puzzle.goal, ...(puzzle.via ? [puzzle.via.word] : []), ...played.equationWords];
    const step = suggestStep(pack, played.position, targetRow, exclude);
    if (!step) {
      setMoveError("No word closes the gap from here.");
      return;
    }
    setMoveError(null);
    setHint((before) => ({ id: (before?.id ?? 0) + 1, text: `${step.op === "+" ? "+" : "-"}${step.word}` }));
  }

  return {
    packState,
    pack,
    puzzleError,
    retryLoad: () => setLoadAttempt((n) => n + 1),
    puzzles,
    puzzle,
    practice,
    archiveDay,
    playtest,
    hydrated,
    moves,
    gaveUp,
    revealed,
    startedAt,
    lastMoveAt,
    timed,
    veiled,
    begin,
    finalBonus,
    elapsedMs,
    played,
    checkpoint,
    target,
    targetSimilarity,
    pendingHere,
    scanned,
    hereWord,
    won,
    solved,
    checkingAccount,
    held,
    progress,
    moveError,
    formKey,
    hint,
    canHint,
    armedPuzzle,
    attempt,
    giveUp,
    resetPuzzle,
    playDay,
    playTest,
    findSolution,
  };
}

export type Game = ReturnType<typeof useGame>;
