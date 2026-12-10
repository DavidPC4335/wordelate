import { useEffect, useRef, useState } from "preact/hooks";
import {
  TIME_BONUS_MAX,
  TIME_BONUS_SECONDS_PER_POINT,
  averageGuessMs,
  msUntilBonusDrops,
  timeBonusForPlay,
} from "../lib/score.js";
import { ClockIcon } from "./icons.js";

/** How often the live bonus is redrawn. Fast enough that the draining segment looks smooth. */
const TICK_MS = 100;

function seconds(ms: number): string {
  return (ms / 1000).toFixed(1);
}

/**
 * The time bonus between turns. While playing it shows what the very next guess would bank:
 * the time since Begin shared across every guess so far plus that one. The segment about to
 * be lost drains as the clock runs, so it is clear a quick guess keeps it. Once won it shows
 * the bonus that was banked.
 */
export function TimeBonus({
  startedAt,
  lastMoveAt,
  guesses,
  finalBonus,
  running,
}: {
  startedAt: number;
  lastMoveAt: number | null;
  /** Words added or taken away so far. */
  guesses: number;
  /** The banked bonus once the board is won, else null. */
  finalBonus: number | null;
  /** False once the board is over without a win: the clock stops and the row dims. */
  running: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const live = finalBonus === null && running;

  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [live]);

  const end = finalBonus !== null ? (lastMoveAt ?? now) : live ? now : (lastMoveAt ?? now);
  const elapsed = Math.max(0, end - startedAt);
  const next = guesses + 1;
  const bonus = finalBonus ?? (live ? timeBonusForPlay(elapsed, next) : guesses > 0 ? timeBonusForPlay(elapsed, guesses) : 0);

  // The segment that goes next drains over its own window of time.
  const stepMs = TIME_BONUS_SECONDS_PER_POINT * 1000 * next;
  const dropIn = live ? msUntilBonusDrops(elapsed, guesses) : null;
  const drain = dropIn === null ? 0 : Math.min(1, dropIn / stepMs);

  // A small "−1" pops whenever a point is lost.
  const before = useRef(bonus);
  const [lost, setLost] = useState(0);
  useEffect(() => {
    if (live && bonus < before.current) setLost((n) => n + 1);
    before.current = bonus;
  }, [bonus, live]);

  const average = guesses > 0 ? averageGuessMs(Math.max(0, (lastMoveAt ?? startedAt) - startedAt), guesses) : null;
  const caption =
    finalBonus !== null
      ? null
      : !running
        ? "The clock has stopped."
        : guesses === 0
          ? "The clock is running. Make your first guess."
          : `${average !== null ? seconds(average) : "0.0"}s a guess so far. Guess quickly to keep it.`;

  const state = finalBonus !== null ? "tb tb-banked" : running ? (bonus === 0 ? "tb tb-empty" : "tb") : "tb tb-stopped";

  return (
    <div
      class={state}
      role="group"
      aria-label={`Time bonus ${bonus} of ${TIME_BONUS_MAX}`}
      title={`One point lost for every ${TIME_BONUS_SECONDS_PER_POINT}s of average time per guess. 0 at ${seconds((TIME_BONUS_MAX + 1) * TIME_BONUS_SECONDS_PER_POINT * 1000)}s.`}
    >
      <span class="tb-label">
        <ClockIcon size={15} class={live ? "tb-clock tb-clock-live" : "tb-clock"} />
        Time bonus
      </span>
      <span class="tb-segments" aria-hidden="true">
        {Array.from({ length: TIME_BONUS_MAX }, (_, index) => {
          const filled = index < bonus;
          const draining = live && index === bonus - 1;
          return (
            <span class={filled ? "tb-seg tb-seg-on" : "tb-seg"} key={index}>
              {filled ? <span class="tb-seg-fill" style={{ transform: `scaleX(${draining ? drain : 1})` }} /> : null}
            </span>
          );
        })}
      </span>
      <span class="tb-value" aria-live="polite">
        +{bonus}
        {lost > 0 && live ? (
          <span class="tb-lost" key={lost} aria-hidden="true">
            −1
          </span>
        ) : null}
      </span>
      {caption ? <span class="tb-caption">{caption}</span> : null}
    </div>
  );
}
