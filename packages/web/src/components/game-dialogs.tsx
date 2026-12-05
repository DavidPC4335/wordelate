import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import type { AccountState } from "../lib/account-store.js";
import { appliedSteps } from "../lib/game.js";
import { puzzleAt } from "../lib/puzzles.js";
import { recentDays } from "../lib/standings.js";
import type { Game } from "../hooks/use-game.js";
import type { Progress } from "../hooks/use-progress.js";
import type { WinRecorder } from "../hooks/use-win.js";
import { BoardDialog } from "./board-dialog.js";
import type { BoardDay } from "./board-dialog.js";
import { HowToPlay } from "./how-to-play.js";
import type { GraphShot } from "./path-view.js";
import { RewardsDialog } from "./rewards-dialog.js";
import { SaveQuestion } from "./save-question.js";
import { ShareDialog } from "./share-dialog.js";
import { StandingsView } from "./standings-view.js";
import { WinDialog } from "./win-dialog.js";

/** Which of the game's dialogs are open. Only one of each can be. */
export type DialogFlags = {
  rewards: boolean;
  howTo: boolean;
  board: boolean;
};

/** A won playtest can become a real question. Only staff are ever offered this. */
function saveQuestionFor(game: Game, win: WinRecorder, staff: boolean): ComponentChildren {
  const { practice, puzzle, checkpoint } = game;
  if (!staff || !practice || !puzzle || !win.winReport || win.winReport.ranked !== false) return null;
  const used = appliedSteps(game.moves);
  const skip = new Set([puzzle.start, puzzle.goal, ...(puzzle.via ? [puzzle.via.word] : []), ...used.map((step) => step.word)]);
  const suggested = [game.hereWord ?? "", ...game.scanned]
    .map((word) => word.trim().toLowerCase())
    .filter((word, at, all) => /^[a-z]+$/.test(word) && !skip.has(word) && all.indexOf(word) === at)
    .slice(0, 3);
  return (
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

/** Every dialog the game page can open: looks, how to play, the board, the results card and sharing. */
export function GameDialogs({
  game,
  progress,
  win,
  account,
  staff,
  open,
  onClose,
  todayKey,
  streak,
  onPlayDay,
  onPlayAgain,
  onShare,
  shareDraft,
  onCloseShare,
  captureGraph,
}: {
  game: Game;
  progress: Progress;
  win: WinRecorder;
  account: AccountState;
  staff: boolean;
  open: DialogFlags;
  onClose: (which: keyof DialogFlags) => void;
  todayKey: string;
  streak: number;
  onPlayDay: (day: string) => void;
  onPlayAgain: (() => void) | undefined;
  onShare: () => void;
  shareDraft: string | null;
  onCloseShare: () => void;
  captureGraph: () => GraphShot | null;
}) {
  const { puzzles } = game;
  const { scoreLog, rewards, rewardStats } = progress;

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

  return (
    <>
      <RewardsDialog
        open={open.rewards}
        onClose={() => onClose("rewards")}
        stats={rewardStats}
        streak={streak}
        scores={scoreLog}
        unlocked={rewards.unlocked}
        equipped={rewards.look}
        onEquip={progress.equipLook}
      />
      <HowToPlay open={open.howTo} onClose={() => onClose("howTo")} />
      <BoardDialog
        open={open.board}
        onClose={() => onClose("board")}
        today={todayKey}
        days={boardDays}
        playingDay={game.archiveDay ?? todayKey}
        onPlay={onPlayDay}
        playedDays={playedDays}
      />
      <WinDialog
        open={win.winOpen}
        report={win.winReport}
        extra={saveQuestionFor(game, win, staff)}
        onPlayAgain={onPlayAgain}
        board={
          <StandingsView
            snapshot={win.board}
            state={win.boardState}
            played
            today={win.winReport?.ranked !== false}
            onRefresh={win.refreshBoard}
            onName={win.winReport?.ranked === false ? undefined : win.nameOnBoard}
          />
        }
        onShare={onShare}
        onClose={win.closeWin}
      />
      <ShareDialog open={shareDraft != null} text={shareDraft ?? ""} capture={captureGraph} onClose={onCloseShare} />
    </>
  );
}
