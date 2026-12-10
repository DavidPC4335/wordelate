import { AccountButton } from "./account-popover.js";
import { ArrowIcon, BoardIcon, FlameIcon, HelpIcon, StarIcon } from "./icons.js";

/** The question. Always in the header so the player never loses track of the goal. */
function Question({
  start,
  goal,
  via,
  viaReached,
  veiled,
}: {
  start: string;
  goal: string;
  via: string | null;
  viaReached: boolean;
  /** Before Begin only the start word shows. The others are stand-ins, so nothing can be read early. */
  veiled: boolean;
}) {
  if (veiled) {
    return (
      <h2 class={via ? "question question-via question-veiled" : "question question-veiled"} aria-label={`Start from ${start}`}>
        <span class="q-word q-start">{start}</span>
        <ArrowIcon class="q-arrow" size={22} />
        {via ? (
          <>
            <span class="q-word q-via q-hidden" aria-hidden="true">?????</span>
            <ArrowIcon class="q-arrow" size={22} />
          </>
        ) : null}
        <span class="q-word q-goal q-hidden" aria-hidden="true">??????</span>
      </h2>
    );
  }
  const label = via ? `Get from ${start} to ${via}, then to ${goal}` : `Get from ${start} to ${goal}`;
  return (
    <h2 class={via ? "question question-via" : "question"} aria-label={label}>
      <span class="q-word q-start">{start}</span>
      <ArrowIcon class="q-arrow" size={22} />
      {via ? (
        <>
          <span class={viaReached ? "q-word q-via q-via-done" : "q-word q-via"}>
            {via}
            {viaReached ? <span class="q-tick" aria-hidden="true">✓</span> : null}
          </span>
          <ArrowIcon class="q-arrow" size={22} />
        </>
      ) : null}
      <span class="q-word q-goal">{goal}</span>
    </h2>
  );
}

export function TopBar({
  start,
  goal,
  via = null,
  viaReached = false,
  veiled = false,
  streak,
  points,
  onRewards,
  onBoard,
  onHelp,
  onPlayTest,
  onRandomWord,
  onAdmin,
}: {
  start: string | null;
  goal: string | null;
  /** The middle word, on puzzles that have one. */
  via?: string | null;
  viaReached?: boolean;
  /** Before Begin: only the start word shows. */
  veiled?: boolean;
  streak: number;
  points: number;
  onRewards: () => void;
  onBoard: () => void;
  onHelp: () => void;
  /** Present only for an account the server says is an admin. Starts a pair without saving a score. */
  onPlayTest?: (start: string, goal: string, threshold: number, via?: string) => string | null;
  /** Admin only, with onPlayTest. A random vocabulary word for the playtest boxes. */
  onRandomWord?: (avoid: readonly string[]) => string | null;
  /** Present only for an account the server says is an admin. Opens the admin page. */
  onAdmin?: () => void;
}) {
  return (
    <header class="topbar">
      <h1 class="brand">
        <img class="brand-logo" src="/brand/wordmark.png" alt="Wordelate" />
      </h1>
      {start && goal ? <Question start={start} goal={goal} via={via} viaReached={viaReached} veiled={veiled} /> : <span class="question-gap" />}
      <div class="tools">
        <button
          type="button"
          class={streak > 0 ? "pill pill-streak" : "pill pill-streak pill-off"}
          onClick={onRewards}
          aria-label={`Day streak ${streak}. Open rewards`}
        >
          <FlameIcon size={18} />
          <span>{streak}</span>
        </button>
        <button
          type="button"
          class="pill pill-points"
          onClick={onRewards}
          aria-label={`${points} points. Open rewards`}
        >
          <StarIcon size={18} />
          <span>{points}</span>
        </button>
        <button type="button" class="icon-btn" onClick={onBoard} aria-label="Today's board" title="Today's board">
          <BoardIcon size={20} />
        </button>
        <button type="button" class="icon-btn" onClick={onHelp} aria-label="How to play" title="How to play">
          <HelpIcon size={20} />
        </button>
        <AccountButton onPlayTest={onPlayTest} onRandomWord={onRandomWord} onAdmin={onAdmin} />
      </div>
    </header>
  );
}
