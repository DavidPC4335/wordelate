import { useEffect, useRef, useState } from "preact/hooks";
import type { WinReport } from "../components/win-dialog.js";
import { pushWin } from "../lib/account-store.js";
import type { AccountState } from "../lib/account-store.js";
import { loadBoard, submitName, submitScore } from "../lib/board-api.js";
import { puzzleAt } from "../lib/puzzles.js";
import { nextReward } from "../lib/rewards.js";
import { calendarDay, streakAsOf } from "../lib/score.js";
import type { BoardSnapshot } from "../lib/standings.js";
import { currentRewardStats, recordWin, syncUnlocked, writeLook } from "../lib/storage.js";
import type { Game } from "./use-game.js";
import type { Progress } from "./use-progress.js";

export type BoardState = "loading" | "ready" | "off" | "error";

/**
 * Turns a fresh win into a score: saves it on this device and the account, posts it to the
 * board, and builds the results card. Each win is recorded once.
 */
export function useWinRecorder({ game, account, progress }: { game: Game; account: AccountState; progress: Progress }) {
  const [winReport, setWinReport] = useState<WinReport | null>(null);
  const [winOpen, setWinOpen] = useState(false);
  const [board, setBoard] = useState<BoardSnapshot | null>(null);
  const [boardState, setBoardState] = useState<BoardState>("off");
  const boardGeneration = useRef(0);

  const { archiveDay, gaveUp, hydrated, moves, played, practice, puzzle, puzzles, won, armedPuzzle, finalBonus, elapsedMs } = game;
  const { scoreLog, streakState, setScoreLog, setStreakState, setRewards } = progress;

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
        timeBonus: finalBonus,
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
    // The time bonus is held to 0–9 inside recordWin. An untimed board (saved before the bonus) earns 0.
    const bonus = finalBonus ?? 0;
    const recorded = ranked
      ? recordWin({ puzzleId: puzzle.id, moves: movesUsed, day: todayKey, bonus })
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
      timeBonus: finalBonus,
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
      const timing = elapsedMs !== null ? { elapsedMs } : {};
      void submitScore({ puzzleId: puzzle.id, steps: played.scoredSteps, ...via, ...timing }).then((snapshot) => {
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
  }, [account.account, archiveDay, gaveUp, hydrated, moves, played, practice, puzzle, puzzles, scoreLog, streakState, won, finalBonus, elapsedMs]);

  // Let the graph's own sparkle play for a moment before the results card opens.
  useEffect(() => {
    if (!winReport) {
      setWinOpen(false);
      return;
    }
    const timer = window.setTimeout(() => setWinOpen(true), 1250);
    return () => window.clearTimeout(timer);
  }, [winReport]);

  return {
    winReport,
    winOpen,
    openWin: () => setWinOpen(true),
    closeWin: () => setWinOpen(false),
    /** Forget the last result. Called whenever a new board starts. */
    clear: () => {
      setWinReport(null);
      setWinOpen(false);
    },
    board,
    boardState,
    refreshBoard: () => {
      void loadBoard().then((fresh) => {
        if (fresh) setBoard(fresh);
      });
    },
    nameOnBoard: async (name: string) => {
      const result = await submitName(name);
      if (result.snapshot) {
        setBoard(result.snapshot);
        setBoardState("ready");
      }
      return result.error;
    },
  };
}

export type WinRecorder = ReturnType<typeof useWinRecorder>;
