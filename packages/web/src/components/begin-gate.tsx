import { ArrowIcon, ClockIcon, PlayIcon } from "./icons.js";

/**
 * The card over a blurred board before the clock starts. Only the start word shows, so the
 * goal is first seen with the clock already running and the time bonus is fair for everyone.
 */
export function BeginGate({
  start,
  hasVia,
  today,
  busy,
  onBegin,
}: {
  start: string;
  /** The puzzle has a middle word, also hidden until Begin. */
  hasVia: boolean;
  /** Today's puzzle, which posts to the board. A past day is practice. */
  today: boolean;
  /** Still checking whether this account already finished today. */
  busy: boolean;
  onBegin: () => void;
}) {
  return (
    <div class="gate" role="dialog" aria-modal="false" aria-labelledby="gate-title" aria-describedby="gate-about">
      <div class="gate-card">
        <p class="gate-kicker">{today ? "Today's puzzle" : "Practice puzzle"}</p>
        <h2 id="gate-title" class="gate-title">
          Ready when you are
        </h2>
        <div class="gate-route" aria-label={`Start from ${start}. The ${hasVia ? "middle word and goal are" : "goal is"} hidden until you begin.`}>
          <span class="gate-word gate-start">{start}</span>
          <ArrowIcon size={20} class="gate-arrow" />
          {hasVia ? (
            <>
              <span class="gate-word gate-hidden" aria-hidden="true">
                ?????
              </span>
              <ArrowIcon size={20} class="gate-arrow" />
            </>
          ) : null}
          <span class="gate-word gate-hidden gate-hidden-goal" aria-hidden="true">
            ??????
          </span>
        </div>
        <div id="gate-about" class="gate-about">
          <ClockIcon size={22} class="gate-clock" />
          <p>
            Press play to begin the timer. <strong>Quick guesses earn a time bonus.</strong>
          </p>
        </div>
        <button type="button" class="btn btn-go gate-go" onClick={onBegin} disabled={busy} autofocus>
          <PlayIcon size={20} />
          {busy ? "Checking your account…" : today ? "Begin today's puzzle" : "Begin puzzle"}
        </button>
      </div>
    </div>
  );
}
