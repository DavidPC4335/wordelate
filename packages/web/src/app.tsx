import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Move } from "@wordelate/game-math";
import { cosine, isVariant, replay } from "@wordelate/game-math";
import { BoardDialog } from "./components/board-dialog.js";
import type { BoardDay } from "./components/board-dialog.js";
import { Equation } from "./components/equation.js";
import { HowToPlay } from "./components/how-to-play.js";
import { Meter } from "./components/meter.js";
import { MoveForm } from "./components/move-form.js";
import { PathView } from "./components/path-view.js";
import type { GraphShot } from "./components/path-view.js";
import { Result } from "./components/result.js";
import { ShareDialog } from "./components/share-dialog.js";
import { RewardsDialog } from "./components/rewards-dialog.js";
import { StatusBar } from "./components/status-bar.js";
import { TopBar } from "./components/top-bar.js";
import { StandingsView } from "./components/standings-view.js";
import { SaveQuestion } from "./components/save-question.js";
import { WinDialog } from "./components/win-dialog.js";
import type { WinReport } from "./components/win-dialog.js";
import { pushWin, useAccount } from "./lib/account-store.js";
import { joinBoard, loadBoard, submitName, submitScore } from "./lib/board-api.js";
import { navigate } from "./lib/route.js";
import { recentDays } from "./lib/standings.js";
import type { BoardSnapshot } from "./lib/standings.js";
import {
  MAX_MOVES,
  appliedSteps,
  commitMove,
  countsAsWin,
  currentTarget,
  describeMoveError,
  formatEquation,
  hereAtPosition,
  progressTowardGoal,
  LABEL_NEAR_DUPLICATE_CUTOFF,
  LABEL_WARM_SIMILARITY,
  shareText,
} from "./lib/game.js";
import { closestWord, loadPack, nearestLabels, randomWord, rowFor, suggestStep } from "./lib/pack.js";
import type { Pack, PackProgress } from "./lib/pack.js";
import { customPuzzle, mergePuzzles, parsePuzzleFile, puzzleAt } from "./lib/puzzles.js";
import type { Puzzle } from "./lib/puzzles.js";
import { nextReward } from "./lib/rewards.js";
import type { CosmeticId } from "./lib/rewards.js";
import {
  calendarDay,
  currentRewardStats,
  getPlayerId,
  hasGameHistory,
  loadGame,
  readHowToSeen,
  readLook,
  readScores,
  readStreak,
  recordWin,
  saveGame,
  scoreForMoves,
  streakAsOf,
  syncUnlocked,
  writeHowToSeen,
  writeLook,
} from "./lib/storage.js";
import type { SavedGame, ScoreEntry, StreakState } from "./lib/storage.js";

type PackState =
  | { status: "loading"; progress: PackProgress }
  | { status: "ready"; pack: Pack }
  | { status: "error"; message: string };

type NearestHit = { key: string; words: string[] };

const PACK_URL = "/vocab/nearest.i8";

let packPromise: Promise<Pack> | null = null;

function loadPackOnce(onProgress: (progress: PackProgress) => void): Promise<Pack> {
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
async function loadPublishedPuzzles(): Promise<Puzzle[]> {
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

/** The middle word's place in an equation, when there is one to show. */
function viaMark(puzzle: Puzzle, at: number | undefined): { word: string; at: number } | null {
  if (!puzzle.via || at === undefined || at < 1) return null;
  return { word: puzzle.via.word, at };
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

function positionKey(puzzleId: string, moves: readonly Move[]): string {
  let key = puzzleId;
  for (const move of moves) {
    key += move.op === "undo" ? "\nundo" : `\n${move.op}\t${move.word ?? ""}`;
  }
  return key;
}

/** Looks already earned, including ones earned before looks existed. */
function initialRewards(): { unlocked: CosmeticId[]; look: CosmeticId } {
  const { unlocked } = syncUnlocked(currentRewardStats(readScores(), readStreak()));
  return { unlocked, look: readLook(unlocked) };
}

export function App() {
  const [packState, setPackState] = useState<PackState>({
    status: "loading",
    progress: { ratio: 0, label: "Fetching vocabulary" },
  });
  const [puzzleError, setPuzzleError] = useState<string | null>(null);
  const [puzzles, setPuzzles] = useState<Puzzle[] | null>(null);
  const [puzzleId, setPuzzleId] = useState<string | null>(null);
  const [custom, setCustom] = useState<Puzzle | null>(null);
  const [moves, setMoves] = useState<Move[]>([]);
  const [gaveUp, setGaveUp] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [practice, setPractice] = useState(false);
  const [archiveDay, setArchiveDay] = useState<string | null>(null);
  // The tutorial greets a brand-new player once. Closing it, or playing, ends the greeting.
  const [howToOpen, setHowToOpen] = useState(() => !hasGameHistory() && !readHowToSeen());
  const [rewardsOpen, setRewardsOpen] = useState(false);
  const [rewards, setRewards] = useState(initialRewards);
  const [winReport, setWinReport] = useState<WinReport | null>(null);
  const [winOpen, setWinOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [board, setBoard] = useState<BoardSnapshot | null>(null);
  const [boardState, setBoardState] = useState<"loading" | "ready" | "off" | "error">("off");
  const [moveError, setMoveError] = useState<string | null>(null);
  const [nearestHit, setNearestHit] = useState<NearestHit | null>(null);
  const [shareDraft, setShareDraft] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [formKey, setFormKey] = useState(0);
  const [hint, setHint] = useState<{ id: number; text: string } | null>(null);
  const [scoreLog, setScoreLog] = useState<ScoreEntry[]>(() => readScores());
  const [streakState, setStreakState] = useState<StreakState>(() => readStreak());
  const account = useAccount();
  const scanGeneration = useRef(0);
  const shownProgress = useRef(0);
  const graphShot = useRef<(() => GraphShot | null) | null>(null);
  // A win only scores when the player made a move on this puzzle in this session.
  // A board that was already won when it was opened never scores again.
  const armedPuzzle = useRef<string | null>(null);
  const boardGeneration = useRef(0);

  // A sync can add scores this device did not have. Read them back so the points and streak match.
  useEffect(() => {
    if (account.localVersion === 0) return;
    setScoreLog(readScores());
    setStreakState(readStreak());
    setRewards(initialRewards());
  }, [account.localVersion]);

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
        const pick = puzzleAt(list, calendarDay(new Date())) ?? first;
        const saved = loadGame(pick.id);
        setPuzzles(list);
        setPuzzleId(pick.id);
        setMoves(saved?.moves ?? []);
        setGaveUp(saved?.gaveUp ?? false);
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
    if (!hydrated || !puzzle || practice) return;
    saveGame(puzzle.id, { moves, gaveUp });
  }, [hydrated, puzzle, moves, gaveUp, practice]);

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
  const held = Boolean(solved) && !won;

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

  useEffect(() => {
    if (!hydrated || !puzzle || !played || !played.ok || !won || gaveUp) return;
    if (armedPuzzle.current !== puzzle.id) return;
    // Undo and reset are free, so only words added or taken away count.
    const movesUsed = played.movesUsed;
    if (movesUsed < 1 || played.equationWords.length < 1) return;
    armedPuzzle.current = null;
    const todayKey = calendarDay(new Date());
    if (practice) {
      const stats = currentRewardStats(scoreLog, streakState);
      setWinReport({
        start: puzzle.start,
        goal: puzzle.goal,
        via: puzzle.via?.word ?? null,
        moves: movesUsed,
        par: puzzle.par > 0 ? puzzle.par : null,
        earned: 0,
        totalPoints: stats.totalPoints,
        streak: streakAsOf(streakState, todayKey),
        fresh: [],
        next: nextReward(stats),
        ranked: false,
      });
      setBoard(null);
      setBoardState("off");
      return;
    }
    // This account already finished today on another device. Do not score it again.
    if (account.account?.today?.puzzleId === puzzle.id) {
      const scheduled = puzzles ? puzzleAt(puzzles, todayKey) : null;
      if (scheduled?.id === puzzle.id) return;
    }
    const todayPuzzle = puzzles ? puzzleAt(puzzles, todayKey) : null;
    const ranked = todayPuzzle != null && puzzle.id === todayPuzzle.id;
    const recorded = ranked
      ? recordWin({ puzzleId: puzzle.id, moves: movesUsed, day: todayKey })
      : null;
    if (recorded) {
      setScoreLog(recorded.scores);
      setStreakState(recorded.streak);
      // Save the new win to the account right away. This does nothing when signed out.
      void pushWin({ puzzleId: puzzle.id, moves: movesUsed, score: recorded.earned, day: todayKey });
    }
    const scores = recorded?.scores ?? scoreLog;
    const streak = recorded?.streak ?? streakState;
    const stats = currentRewardStats(scores, streak);
    const synced = ranked ? syncUnlocked(stats) : null;
    const newest = synced?.fresh[synced.fresh.length - 1];
    if (newest) writeLook(newest);
    if (synced) setRewards((before) => ({ unlocked: synced.unlocked, look: newest ?? before.look }));
    setWinReport({
      start: puzzle.start,
      goal: puzzle.goal,
      via: puzzle.via?.word ?? null,
      moves: movesUsed,
      par: puzzle.par > 0 ? puzzle.par : null,
      earned: recorded?.earned ?? 0,
      totalPoints: stats.totalPoints,
      streak: streakAsOf(streak, todayKey),
      fresh: synced?.fresh ?? [],
      next: nextReward(stats),
      ranked,
    });
    if (ranked) {
      const generation = boardGeneration.current + 1;
      boardGeneration.current = generation;
      setBoard(null);
      setBoardState("loading");
      const via = played.checkpoint ? { via: played.checkpoint.scoredIndex } : {};
      void submitScore({ puzzleId: puzzle.id, steps: played.scoredSteps, ...via }).then((snapshot) => {
        if (boardGeneration.current !== generation) return;
        setBoard(snapshot);
        setBoardState(snapshot ? "ready" : "error");
      });
    } else if (archiveDay) {
      const generation = boardGeneration.current + 1;
      boardGeneration.current = generation;
      setBoard(null);
      setBoardState("loading");
      void loadBoard(archiveDay).then((snapshot) => {
        if (boardGeneration.current !== generation) return;
        setBoard(snapshot);
        setBoardState(snapshot ? "ready" : "error");
      });
    } else {
      setBoard(null);
      setBoardState("off");
    }
    try {
      navigator.vibrate?.([30, 50, 30]);
    } catch {
      // Vibration is a nicety. Some browsers refuse it.
    }
  }, [account.account, archiveDay, gaveUp, hydrated, moves, played, practice, puzzle, puzzles, scoreLog, streakState, won]);

  // A score from another device closes this one. Drop a half-played line so it cannot finish.
  // Wait until the position is settled: right after a reload the vocabulary and the nearest-word
  // scan are still loading, and a saved winning path would look unfinished and be thrown away.
  const settled = Boolean(played && played.ok && !pendingHere);
  useEffect(() => {
    if (!held || !settled) return;
    if (moves.length === 0 && !gaveUp) return;
    setMoves([]);
    setGaveUp(false);
    setRevealed(false);
  }, [held, settled, moves.length, gaveUp]);

  // Let the graph's own sparkle play for a moment before the results card opens.
  useEffect(() => {
    if (!winReport) {
      setWinOpen(false);
      return;
    }
    const timer = window.setTimeout(() => setWinOpen(true), 1250);
    return () => window.clearTimeout(timer);
  }, [winReport]);

  /** One place that puts the board into a known state, so no stale result leaks across puzzles. */
  function startBoard(id: string, saved: SavedGame | null) {
    armedPuzzle.current = null;
    setPuzzleId(id);
    setMoves(saved?.moves ?? []);
    setGaveUp(saved?.gaveUp ?? false);
    setRevealed(false);
    setMoveError(null);
    setShareDraft(null);
    setNearestHit(null);
    setWinReport(null);
    setWinOpen(false);
    setFormKey((key) => key + 1);
  }

  function resetPuzzle() {
    if (!puzzle) return;
    if (!practice) saveGame(puzzle.id, { moves: [], gaveUp: false });
    startBoard(puzzle.id, null);
  }

  /**
   * An admin playtest of a free pair, never a daily or past-day puzzle. Only this offers
   * Play again, which keeps the same words and threshold and clears the board.
   */
  const playtest = Boolean(practice && custom && puzzle && custom.id === puzzle.id);
  const playAgain = playtest ? resetPuzzle : undefined;

  function playDay(day: string) {
    if (!puzzles) return;
    const todayKey = calendarDay(new Date());
    const scheduled = puzzleAt(puzzles, day);
    if (!scheduled) return;
    setPractice(false);
    setCustom(null);
    setArchiveDay(day === todayKey ? null : day);
    startBoard(scheduled.id, loadGame(scheduled.id));
    setBoardOpen(false);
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
    if (held || checkingAccount) return false;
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
    setMoveError(null);
    return true;
  }

  /**
   * Admin playtest only: put the word that best closes the gap to the current target in the box,
   * signed + or −. Never on a scheduled day, today's or an older one, and never for other players.
   */
  const staffAccount = account.account?.role === "admin" || account.account?.role === "super";
  const canHint = Boolean(staffAccount && practice && custom && puzzle && custom.id === puzzle.id);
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

  /** Build the default message and open the share menu. */
  function openShare() {
    if (!puzzle || !played || !played.ok) return;
    const today = calendarDay(new Date());
    const todayPuzzle = puzzles ? puzzleAt(puzzles, today) : null;
    const practice = !todayPuzzle || todayPuzzle.id !== puzzle.id;
    const scored = played.movesUsed;
    setShareDraft(
      shareText({
        day: archiveDay ?? today,
        start: puzzle.start,
        goal: puzzle.goal,
        via: puzzle.via?.word ?? null,
        movesUsed: won ? scored : played.movesUsed,
        similarity: shownProgress.current,
        won,
        points: scoreForMoves(scored),
        par: puzzle.par > 0 ? puzzle.par : null,
        streak: streakAsOf(streakState, today),
        practice,
      }),
    );
  }

  const todayKey = calendarDay(new Date());
  const streakCount = streakAsOf(streakState, todayKey);
  const rewardStats = useMemo(() => currentRewardStats(scoreLog, streakState), [scoreLog, streakState]);
  const boardDays = useMemo<BoardDay[]>(() => {
    if (!puzzles) return [];
    const days: BoardDay[] = [];
    for (const day of recentDays(todayKey)) {
      const scheduled = puzzleAt(puzzles, day);
      if (scheduled) days.push({ day, puzzle: scheduled });
    }
    return days;
  }, [puzzles, todayKey]);

  // Days this player finished, from this device or the account. Board answers stay visible on those days.
  const playedDays = useMemo(() => {
    const days = new Set(scoreLog.map((entry) => entry.day));
    const remote = account.account?.today;
    if (remote) days.add(todayKey);
    return days;
  }, [scoreLog, account.account, todayKey]);

  function closeHowTo() {
    setHowToOpen(false);
    writeHowToSeen();
  }

  function layout(body: ComponentChildren) {
    const staff = account.account?.role === "admin" || account.account?.role === "super";
    // A won playtest can become a real question. Only staff are ever offered this.
    let saveQuestion: ComponentChildren = null;
    if (staff && practice && puzzle && winReport && winReport.ranked === false) {
      const used = appliedSteps(moves);
      const skip = new Set([puzzle.start, puzzle.goal, ...(puzzle.via ? [puzzle.via.word] : []), ...used.map((step) => step.word)]);
      const suggested = [hereWord ?? "", ...scanned]
        .map((word) => word.trim().toLowerCase())
        .filter((word, at, all) => /^[a-z]+$/.test(word) && !skip.has(word) && all.indexOf(word) === at)
        .slice(0, 3);
      saveQuestion = (
        <SaveQuestion
          key={`${puzzle.id}:${used.length}`}
          start={puzzle.start}
          goal={puzzle.goal}
          steps={used}
          via={puzzle.via && checkpoint ? { word: puzzle.via.word, at: checkpoint.floor } : null}
          threshold={puzzle.solutionSimilarity}
          suggested={suggested}
        />
      );
    }
    return (
      <div class="app">
        <TopBar
          start={puzzle?.start ?? null}
          goal={puzzle?.goal ?? null}
          via={puzzle?.via?.word ?? null}
          viaReached={checkpoint !== null || won || Boolean(solved)}
          streak={streakCount}
          points={rewardStats.totalPoints}
          onRewards={() => setRewardsOpen(true)}
          onBoard={() => setBoardOpen(true)}
          onHelp={() => setHowToOpen(true)}
          onPlayTest={staff ? playTest : undefined}
          onRandomWord={staff && pack ? (avoid) => randomWord(pack, avoid) : undefined}
          onAdmin={staff ? () => navigate("/admin") : undefined}
        />
        {body}
        <RewardsDialog
          open={rewardsOpen}
          onClose={() => setRewardsOpen(false)}
          stats={rewardStats}
          streak={streakCount}
          scores={scoreLog}
          unlocked={rewards.unlocked}
          equipped={rewards.look}
          onEquip={(id) => {
            writeLook(id);
            setRewards((before) => ({ ...before, look: id }));
          }}
        />
        <HowToPlay open={howToOpen} onClose={closeHowTo} />
        <BoardDialog
          open={boardOpen}
          onClose={() => setBoardOpen(false)}
          today={todayKey}
          days={boardDays}
          playingDay={archiveDay ?? todayKey}
          onPlay={playDay}
          playedDays={playedDays}
        />
        <WinDialog
          open={winOpen}
          report={winReport}
          extra={saveQuestion}
          onPlayAgain={playAgain}
          board={
            <StandingsView
              snapshot={board}
              state={boardState}
              played
              today={winReport?.ranked !== false}
              onRefresh={() => {
                void loadBoard().then((fresh) => {
                  if (fresh) setBoard(fresh);
                });
              }}
              onName={
                winReport?.ranked === false
                  ? undefined
                  : async (name) => {
                      const result = await submitName(name);
                      if (result.snapshot) {
                        setBoard(result.snapshot);
                        setBoardState("ready");
                      }
                      return result.error;
                    }
              }
            />
          }
          onShare={() => {
            openShare();
          }}
          onClose={() => setWinOpen(false)}
        />
        <ShareDialog
          open={shareDraft != null}
          text={shareDraft ?? ""}
          capture={() => graphShot.current?.() ?? null}
          onClose={() => setShareDraft(null)}
        />
      </div>
    );
  }

  if (packState.status === "error" || puzzleError) {
    return layout(
      <main class="notice-wrap">
        <section class="notice" role="alert">
          <h2>Couldn’t open the game</h2>
          {puzzleError ? <p>{puzzleError}</p> : null}
          {packState.status === "error" ? <p>{packState.message}</p> : null}
          <button type="button" class="btn btn-go" onClick={() => setLoadAttempt((n) => n + 1)}>
            Try again
          </button>
        </section>
      </main>,
    );
  }

  if (packState.status !== "ready" || !puzzles || !puzzle || !played) {
    const progress = packState.status === "loading" ? packState.progress : null;
    const ratio = progress?.ratio;
    const percent = ratio == null ? null : Math.round(ratio * 100);
    return layout(
      <main class="notice-wrap">
        <section class="notice" aria-busy="true">
          <h2>{progress?.label ?? "Opening the vocabulary"}</h2>
          <div class="meter-track load-track">
            <div
              class={ratio == null ? "meter-fill indeterminate" : "meter-fill"}
              style={{ width: ratio == null ? "40%" : `${Math.round(ratio * 100)}%` }}
            />
          </div>
          <p>{percent == null ? "Warming up the words…" : `${percent}%`}</p>
        </section>
      </main>,
    );
  }

  if (!played.ok) {
    return layout(
      <main class="notice-wrap">
        <section class="notice" role="alert">
          <h2>This saved game can’t be replayed</h2>
          <p>{describeMoveError(played.error)}</p>
          <button type="button" class="btn btn-go" onClick={resetPuzzle}>
            Reset puzzle
          </button>
        </section>
      </main>,
    );
  }

  const steps = appliedSteps(moves);
  const startRow = rowFor(packState.pack, puzzle.start);
  const goalRow = rowFor(packState.pack, puzzle.goal);
  const viaRow = puzzle.via ? rowFor(packState.pack, puzzle.via.word) : null;
  // Each leg fills the meter on its own: from the start to the middle word, then from there to the goal.
  const legStart = played.checkpoint ? played.checkpoint.position : startRow;
  const progress = progressTowardGoal({
    similarity: targetSimilarity,
    startSimilarity: legStart && targetRow ? cosine(legStart, targetRow) : 0,
    won,
  });
  shownProgress.current = progress;
  const solution =
    puzzle.solution.length > 0 ? formatEquation(puzzle.start, puzzle.solution, viaMark(puzzle, puzzle.via?.at)) : null;
  const outOfMoves = played.movesUsed >= MAX_MOVES;
  const locked = won || gaveUp || outOfMoves;

  return layout(
    <>
      <main class="stage">
        {startRow && goalRow ? (
          <PathView
            pack={packState.pack}
            start={startRow}
            goal={goalRow}
            startWord={puzzle.start}
            goalWord={puzzle.goal}
            steps={steps}
            position={played.position}
            similarity={targetSimilarity}
            won={won}
            via={
              puzzle.via && viaRow
                ? {
                    word: puzzle.via.word,
                    vector: viaRow,
                    reached: played.checkpoint !== null,
                    at: played.checkpoint?.floor ?? 0,
                  }
                : null
            }
            lookId={rewards.look}
            captureRef={graphShot}
          />
        ) : null}
        <p class="stage-hint">Drag the graph to look around</p>
      </main>
      <section class="dock" aria-label="Your moves">
        <div class="dock-inner" data-stage-overlay>
          {practice ? (
            <p class="practice-banner">
              Playtest. Nothing is saved.
              {canHint && !locked ? (
                <button type="button" class="text-button" onClick={findSolution} title="Fill in the word that best closes the gap to the target">
                  Find solution
                </button>
              ) : null}
              {won && winReport && (account.account?.role === "admin" || account.account?.role === "super") ? (
                <button type="button" class="text-button" onClick={() => setWinOpen(true)}>
                  Save as a question
                </button>
              ) : null}
              <button type="button" class="text-button" onClick={() => playDay(todayKey)}>
                Back to today
              </button>
            </p>
          ) : archiveDay ? (
            <p class="practice-banner">
              Practice. This score stays off the board.
              <button type="button" class="text-button" onClick={() => playDay(todayKey)}>
                Back to today
              </button>
            </p>
          ) : null}
          <Equation
            start={puzzle.start}
            steps={steps}
            hint={held ? null : puzzle.via ? `Head for ${puzzle.via.word} first` : undefined}
            via={puzzle.via && played.checkpoint ? { word: puzzle.via.word, at: played.checkpoint.floor } : null}
          />
          {puzzle.via && played.checkpoint && !won && !held ? (
            <p class="via-note" role="status">
              Reached <strong>{puzzle.via.word}</strong>. Now on to <strong>{puzzle.goal}</strong>.
            </p>
          ) : null}
          <Meter
            key={`${puzzle.id}:${formKey}:${played.checkpoint ? "leg2" : "leg1"}`}
            progress={held ? 1 : progress}
            won={won || held}
            target={target?.word ?? puzzle.goal}
          />
          <StatusBar
            movesUsed={held && solved ? solved.moves : played.movesUsed}
            maxMoves={MAX_MOVES}
            par={puzzle.par > 0 ? puzzle.par : null}
            worth={held && solved ? solved.score : scoreForMoves(played.movesUsed + 1)}
          />
          {held && solved ? (
            <p class="practice-banner">
              You already solved this in {solved.moves} {solved.moves === 1 ? "move" : "moves"}.
              <button type="button" class="text-button" onClick={() => setBoardOpen(true)}>
                See the board
              </button>
            </p>
          ) : checkingAccount ? (
            <p class="practice-banner">Checking your account…</p>
          ) : (
            <MoveForm
              key={formKey}
              error={moveError}
              locked={locked}
              busy={pendingHere && !won}
              canUndo={played.equationWords.length > (played.checkpoint?.floor ?? 0)}
              resolveWord={(word) => closestWord(packState.pack, word) ?? word}
              onAdd={(word) => attempt({ op: "+", word })}
              onSubtract={(word) => attempt({ op: "-", word })}
              onUndo={() => {
                attempt({ op: "undo" });
              }}
              fill={hint}
            />
          )}
          {held || checkingAccount ? null : (
          <Result
            won={won}
            gaveUp={gaveUp}
            revealed={revealed}
            outOfMoves={outOfMoves}
            solution={solution}
            onGiveUp={() => {
              setGaveUp(true);
              setRevealed(true);
            }}
            onRetry={resetPuzzle}
            onPlayAgain={playAgain}
            onShare={() => {
              openShare();
            }}
            resetLabel={
              !locked && played.equationWords.length > (played.checkpoint?.floor ?? 0)
                ? played.checkpoint && puzzle.via
                  ? `Back to ${puzzle.via.word}`
                  : "Clear path"
                : null
            }
            onReset={() => {
              attempt({ op: "reset" });
            }}
          />
          )}
        </div>
      </section>
    </>,
  );
}
