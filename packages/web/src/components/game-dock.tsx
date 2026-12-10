import type { Game } from "../hooks/use-game.js";
import { MAX_MOVES, appliedSteps, formatEquation } from "../lib/game.js";
import { closestWord } from "../lib/pack.js";
import type { Puzzle } from "../lib/puzzles.js";
import { scoreForMoves } from "../lib/score.js";
import { Equation } from "./equation.js";
import { Meter } from "./meter.js";
import { MoveForm } from "./move-form.js";
import { Result } from "./result.js";
import { StatusBar } from "./status-bar.js";
import { TimeBonus } from "./time-bonus.js";

/** The middle word's place in an equation, when there is one to show. */
function viaMark(puzzle: Puzzle, at: number | undefined): { word: string; at: number } | null {
  if (!puzzle.via || at === undefined || at < 1) return null;
  return { word: puzzle.via.word, at };
}

/** Everything under the graph: the equation, the meter, the move box and the result. */
export function GameDock({
  game,
  staff,
  hasWinReport,
  onShowWin,
  onBackToToday,
  onSeeBoard,
  onShare,
  onPlayAgain,
}: {
  game: Game;
  staff: boolean;
  hasWinReport: boolean;
  onShowWin: () => void;
  onBackToToday: () => void;
  onSeeBoard: () => void;
  onShare: () => void;
  onPlayAgain: (() => void) | undefined;
}) {
  const { pack, puzzle, played, practice, archiveDay, held, solved, won, gaveUp, checkingAccount } = game;
  if (!pack || !puzzle || !played || !played.ok) return null;

  const steps = appliedSteps(game.moves);
  const solution =
    puzzle.solution.length > 0 ? formatEquation(puzzle.start, puzzle.solution, viaMark(puzzle, puzzle.via?.at)) : null;
  const outOfMoves = played.movesUsed >= MAX_MOVES;
  const locked = won || gaveUp || outOfMoves;
  const pastVia = played.equationWords.length > (played.checkpoint?.floor ?? 0);

  return (
    <section class="dock" aria-label="Your moves" inert={game.veiled} aria-hidden={game.veiled ? "true" : undefined}>
      <div class="dock-inner" data-stage-overlay>
        {practice ? (
          <p class="practice-banner">
            Playtest. Nothing is saved.
            {game.canHint && !locked ? (
              <button type="button" class="text-button" onClick={game.findSolution} title="Fill in the word that best closes the gap to the target">
                Find solution
              </button>
            ) : null}
            {won && hasWinReport && staff ? (
              <button type="button" class="text-button" onClick={onShowWin}>
                Save as a question
              </button>
            ) : null}
            <button type="button" class="text-button" onClick={onBackToToday}>
              Back to today
            </button>
          </p>
        ) : archiveDay ? (
          <p class="practice-banner">
            Practice. This score stays off the board.
            <button type="button" class="text-button" onClick={onBackToToday}>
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
          key={`${puzzle.id}:${game.formKey}:${played.checkpoint ? "leg2" : "leg1"}`}
          progress={held ? 1 : game.progress}
          won={won || held}
          target={game.target?.word ?? puzzle.goal}
        />
        <StatusBar
          movesUsed={held && solved ? solved.moves : played.movesUsed}
          maxMoves={MAX_MOVES}
          par={puzzle.par > 0 ? puzzle.par : null}
          worth={held && solved ? solved.score : scoreForMoves(played.movesUsed + 1)}
        />
        {game.startedAt !== null && !held && !checkingAccount && (won || !locked) ? (
          <TimeBonus
            startedAt={game.startedAt}
            lastMoveAt={game.lastMoveAt}
            guesses={played.movesUsed}
            finalBonus={won ? (game.finalBonus ?? 0) : null}
            running={!locked}
          />
        ) : null}
        {held && solved ? (
          <p class="practice-banner">
            You already solved this in {solved.moves} {solved.moves === 1 ? "move" : "moves"}.
            <button type="button" class="text-button" onClick={onSeeBoard}>
              See the board
            </button>
          </p>
        ) : checkingAccount ? (
          <p class="practice-banner">Checking your account…</p>
        ) : (
          <MoveForm
            key={game.formKey}
            error={game.moveError}
            locked={locked}
            busy={game.pendingHere && !won}
            canUndo={pastVia}
            resolveWord={(word) => closestWord(pack, word) ?? word}
            onAdd={(word) => game.attempt({ op: "+", word })}
            onSubtract={(word) => game.attempt({ op: "-", word })}
            onUndo={() => {
              game.attempt({ op: "undo" });
            }}
            fill={game.hint}
          />
        )}
        {held || checkingAccount ? null : (
          <Result
            won={won}
            gaveUp={gaveUp}
            revealed={game.revealed}
            outOfMoves={outOfMoves}
            solution={solution}
            onGiveUp={game.giveUp}
            onRetry={game.resetPuzzle}
            onPlayAgain={onPlayAgain}
            onShare={onShare}
            resetLabel={
              !locked && pastVia
                ? played.checkpoint && puzzle.via
                  ? `Back to ${puzzle.via.word}`
                  : "Clear path"
                : null
            }
            onReset={() => {
              game.attempt({ op: "reset" });
            }}
          />
        )}
      </div>
    </section>
  );
}
