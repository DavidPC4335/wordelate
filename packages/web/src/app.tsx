import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";
import { BeginGate } from "./components/begin-gate.js";
import { GameDialogs } from "./components/game-dialogs.js";
import type { DialogFlags } from "./components/game-dialogs.js";
import { GameDock } from "./components/game-dock.js";
import { LoadFailedNotice, LoadingNotice, ReplayFailedNotice } from "./components/game-notice.js";
import { PathView } from "./components/path-view.js";
import type { GraphShot } from "./components/path-view.js";
import { TopBar } from "./components/top-bar.js";
import { useGame } from "./hooks/use-game.js";
import { useProgress } from "./hooks/use-progress.js";
import { useWinRecorder } from "./hooks/use-win.js";
import { useAccount } from "./lib/account-store.js";
import { appliedSteps, describeMoveError, shareText } from "./lib/game.js";
import { randomWord, rowFor } from "./lib/pack.js";
import { puzzleAt } from "./lib/puzzles.js";
import { navigate } from "./lib/route.js";
import { calendarDay, scoreForWin, streakAsOf } from "./lib/score.js";
import { hasGameHistory, readHowToSeen, writeHowToSeen } from "./lib/storage.js";

/**
 * The game page. The rules of play live in useGame, scoring a win in useWinRecorder, and
 * this device's points and looks in useProgress. This component only wires them to the screen.
 */
export function App() {
  const account = useAccount();
  const progress = useProgress(account.localVersion);
  const game = useGame({ account, scoreLog: progress.scoreLog, onNewBoard: clearBoardUi });
  const win = useWinRecorder({ game, account, progress });
  const [dialogs, setDialogs] = useState<DialogFlags>(() => ({
    rewards: false,
    // The tutorial greets a brand-new player once. Closing it, or playing, ends the greeting.
    howTo: !hasGameHistory() && !readHowToSeen(),
    board: false,
  }));
  const [shareDraft, setShareDraft] = useState<string | null>(null);
  const graphShot = useRef<(() => GraphShot | null) | null>(null);

  /** Anything tied to the board that was just left. Only called from event handlers, after render. */
  function clearBoardUi() {
    setShareDraft(null);
    win.clear();
  }

  function openDialog(which: keyof DialogFlags) {
    setDialogs((before) => ({ ...before, [which]: true }));
  }

  function closeDialog(which: keyof DialogFlags) {
    setDialogs((before) => ({ ...before, [which]: false }));
    if (which === "howTo") writeHowToSeen();
  }

  function playDay(day: string) {
    if (game.playDay(day)) closeDialog("board");
  }

  const { packState, pack, puzzle, played, puzzles, won, archiveDay } = game;
  const staff = account.account?.role === "admin" || account.account?.role === "super";
  const todayKey = calendarDay(new Date());
  const streakCount = streakAsOf(progress.streakState, todayKey);
  const playAgain = game.playtest ? game.resetPuzzle : undefined;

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
        similarity: game.progress,
        won,
        points: scoreForWin(scored, game.finalBonus ?? 0),
        timeBonus: won ? game.finalBonus : null,
        par: puzzle.par > 0 ? puzzle.par : null,
        streak: streakAsOf(progress.streakState, today),
        practice,
      }),
    );
  }

  function layout(body: ComponentChildren) {
    return (
      <div class={game.veiled ? "app app-veiled" : "app"}>
        <TopBar
          start={puzzle?.start ?? null}
          goal={puzzle?.goal ?? null}
          via={puzzle?.via?.word ?? null}
          veiled={game.veiled}
          viaReached={game.checkpoint !== null || won || Boolean(game.solved)}
          streak={streakCount}
          points={progress.rewardStats.totalPoints}
          onRewards={() => openDialog("rewards")}
          onBoard={() => openDialog("board")}
          onHelp={() => openDialog("howTo")}
          onPlayTest={staff ? game.playTest : undefined}
          onRandomWord={staff && pack ? (avoid) => randomWord(pack, avoid) : undefined}
          onAdmin={staff ? () => navigate("/admin") : undefined}
        />
        {body}
        <GameDialogs
          game={game}
          progress={progress}
          win={win}
          account={account}
          staff={staff}
          open={dialogs}
          onClose={closeDialog}
          todayKey={todayKey}
          streak={streakCount}
          onPlayDay={playDay}
          onPlayAgain={playAgain}
          onShare={openShare}
          shareDraft={shareDraft}
          onCloseShare={() => setShareDraft(null)}
          captureGraph={() => graphShot.current?.() ?? null}
        />
      </div>
    );
  }

  if (packState.status === "error" || game.puzzleError) {
    return layout(<LoadFailedNotice puzzleError={game.puzzleError} packState={packState} onRetry={game.retryLoad} />);
  }

  if (!pack || !puzzles || !puzzle || !played) {
    return layout(<LoadingNotice packState={packState} />);
  }

  if (!played.ok) {
    return layout(<ReplayFailedNotice message={describeMoveError(played.error)} onReset={game.resetPuzzle} />);
  }

  const startRow = rowFor(pack, puzzle.start);
  const goalRow = rowFor(pack, puzzle.goal);
  const viaRow = puzzle.via ? rowFor(pack, puzzle.via.word) : null;

  return layout(
    <>
      <main class="stage">
        {startRow && goalRow ? (
          <PathView
            pack={pack}
            start={startRow}
            goal={goalRow}
            startWord={puzzle.start}
            goalWord={puzzle.goal}
            steps={appliedSteps(game.moves)}
            position={played.position}
            nearest={game.pendingHere ? null : (game.scanned[0] ?? "")}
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
            lookId={progress.rewards.look}
            captureRef={graphShot}
          />
        ) : null}
        {game.veiled ? null : <p class="stage-hint">Drag the graph to look around</p>}
        {game.veiled ? (
          <BeginGate
            start={puzzle.start}
            hasVia={Boolean(puzzle.via)}
            today={!archiveDay && !game.practice}
            busy={game.checkingAccount}
            onBegin={game.begin}
          />
        ) : null}
      </main>
      <GameDock
        game={game}
        staff={staff}
        hasWinReport={win.winReport !== null}
        onShowWin={win.openWin}
        onBackToToday={() => playDay(todayKey)}
        onSeeBoard={() => openDialog("board")}
        onShare={openShare}
        onPlayAgain={playAgain}
      />
    </>,
  );
}
